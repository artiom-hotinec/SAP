import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { DbService } from './../src/db/db.service.js';
import { MailService } from './../src/mail/mail.service.js';
import { FakeMailService } from './helpers/fake-mail.js';

/**
 * E2E contract for email confirmation (written first, TDD).
 *
 * POST /auth/register            creates the user, sends ONE confirmation mail,
 *                                signs nobody in (no cookie, no accessToken)
 * POST /auth/login               correct password but unconfirmed email -> 403
 *                                { type: 'email-not-verified' }; a wrong password
 *                                is still 401
 * POST /auth/confirm-email       { token } -> 200, single use; unknown, expired and
 *                                used tokens -> 400 { type: 'invalid-token' }
 * POST /auth/resend-confirmation { email } -> the same 200 for unknown,
 *                                unconfirmed and confirmed emails; sends a mail
 *                                only for an unconfirmed user, and not again
 *                                within 60 seconds of the previous token
 *
 * Mail goes to FakeMailService, so no SMTP server is needed. Every user this
 * spec creates is removed afterwards (tokens go with them by cascade).
 */

const PASSWORD = 'Str0ngPassw0rd!';
const COOLDOWN_MS = 60 * 1000;

let counter = 0;
const uniqueEmail = (prefix = 'confirm') =>
  `${prefix}.${Date.now()}.${counter++}@example.com`;

const hasAccessCookie = (res: { headers: Record<string, unknown> }) => {
  const cookies = ([] as string[]).concat(
    (res.headers['set-cookie'] as string[] | string | undefined) ?? [],
  );
  return cookies.some((c) => c.startsWith('access-token='));
};

describe('Email confirmation (e2e)', () => {
  let app: INestApplication<App>;
  let db: DbService;
  const fakeMail = new FakeMailService();
  const createdEmails: string[] = [];
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MailService)
      .useValue(fakeMail)
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    await app.init();
    db = app.get(DbService);
  });

  beforeEach(() => {
    fakeMail.clear();
  });

  afterAll(async () => {
    await db.user.deleteMany({ where: { email: { in: createdEmails } } });
    await app.close();
  });

  /** Registers a new, unconfirmed user and returns its email. */
  const register = async (prefix?: string) => {
    const email = uniqueEmail(prefix);
    createdEmails.push(email);
    await http()
      .post('/auth/register')
      .send({ email, password: PASSWORD })
      .expect(201);
    return email;
  };

  /** The raw token from the link in the newest mail sent to the address. */
  const tokenFromMail = (email: string) => {
    const mail = fakeMail.lastTo(email);
    const match = mail?.text?.match(/token=([A-Za-z0-9_-]+)/);
    if (!match) throw new Error(`no confirmation link was sent to ${email}`);
    return match[1];
  };

  const confirm = (token: string) =>
    http().post('/auth/confirm-email').send({ token });

  const resend = (email: string) =>
    http().post('/auth/resend-confirmation').send({ email });

  const login = (email: string, password = PASSWORD) =>
    http().post('/auth/login').send({ email, password });

  /** Moves the user's tokens into the past, as if they were issued earlier. */
  const ageTokens = (email: string, ms: number) =>
    db.emailVerificationToken.updateMany({
      where: { user: { email } },
      data: { createdAt: new Date(Date.now() - ms) },
    });

  const expireTokens = (email: string) =>
    db.emailVerificationToken.updateMany({
      where: { user: { email } },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

  describe('POST /auth/register', () => {
    it('sends exactly one mail, to the registered address', async () => {
      const email = await register();

      expect(fakeMail.sent).toHaveLength(1);
      expect(fakeMail.sent[0].to).toBe(email);
      expect(tokenFromMail(email)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    });

    it('does not sign the user in: no cookie and no accessToken', async () => {
      const res = await http()
        .post('/auth/register')
        .send({ email: uniqueEmail(), password: PASSWORD })
        .expect(201);
      createdEmails.push(fakeMail.sent[0].to);

      expect(hasAccessCookie(res)).toBe(false);
      expect(res.body.accessToken).toBeUndefined();
    });

    it('does not leak the token, the password or the hash in the response', async () => {
      const email = uniqueEmail();
      createdEmails.push(email);
      const res = await http()
        .post('/auth/register')
        .send({ email, password: PASSWORD })
        .expect(201);

      const body = JSON.stringify(res.body);
      expect(body).not.toContain(tokenFromMail(email));
      expect(body).not.toContain(PASSWORD);
      expect(body.toLowerCase()).not.toContain('hash');
    });

    it('sends no mail when the email is already registered', async () => {
      const email = await register();
      fakeMail.clear();

      await http()
        .post('/auth/register')
        .send({ email, password: PASSWORD })
        .expect(409);

      expect(fakeMail.sent).toHaveLength(0);
    });

    it('sends no mail when validation fails', async () => {
      await http()
        .post('/auth/register')
        .send({ email: uniqueEmail(), password: 'short' })
        .expect(400);

      expect(fakeMail.sent).toHaveLength(0);
    });
  });

  describe('POST /auth/login before confirmation', () => {
    it('returns 403 email-not-verified for the correct password, with no cookie', async () => {
      const email = await register();

      const res = await login(email).expect(403);

      expect(res.body).toMatchObject({ type: 'email-not-verified' });
      expect(hasAccessCookie(res)).toBe(false);
    });

    it('returns 401 for a wrong password, not 403', async () => {
      const email = await register();

      await login(email, 'WrongPassw0rd!').expect(401);
    });

    it('returns 401 for an unknown email', async () => {
      await login(uniqueEmail('ghost')).expect(401);
    });
  });

  describe('POST /auth/confirm-email', () => {
    it('confirms the email with the token from the mail, and then login works', async () => {
      const email = await register();

      await confirm(tokenFromMail(email)).expect(200);

      const res = await login(email).expect(200);
      expect(hasAccessCookie(res)).toBe(true);
    });

    it('does not sign the user in by itself', async () => {
      const email = await register();

      const res = await confirm(tokenFromMail(email)).expect(200);

      expect(hasAccessCookie(res)).toBe(false);
    });

    it('rejects a reused token with 400 invalid-token', async () => {
      const email = await register();
      const token = tokenFromMail(email);
      await confirm(token).expect(200);

      const res = await confirm(token).expect(400);

      expect(res.body).toMatchObject({ type: 'invalid-token' });
    });

    it('rejects an expired token with 400 invalid-token', async () => {
      const email = await register();
      const token = tokenFromMail(email);
      await expireTokens(email);

      const res = await confirm(token).expect(400);

      expect(res.body).toMatchObject({ type: 'invalid-token' });
      await login(email).expect(403);
    });

    it('rejects an unknown token with the same 400 as an expired one', async () => {
      const email = await register();
      const token = tokenFromMail(email);
      await expireTokens(email);

      const expired = await confirm(token).expect(400);
      const unknown = await confirm('x'.repeat(43)).expect(400);

      expect(unknown.body).toEqual(expired.body);
    });

    it.each([
      ['token is missing', {}],
      ['token is not a string', { token: 123 }],
      ['token is empty', { token: '' }],
    ])('returns 400 when %s', async (_name, body) => {
      await http().post('/auth/confirm-email').send(body).expect(400);
    });
  });

  describe('POST /auth/resend-confirmation', () => {
    it('sends a new mail to an unconfirmed user and the new token works', async () => {
      const email = await register();
      const first = tokenFromMail(email);
      await ageTokens(email, COOLDOWN_MS + 1000);
      fakeMail.clear();

      await resend(email).expect(200);

      expect(fakeMail.sent).toHaveLength(1);
      expect(fakeMail.sent[0].to).toBe(email);
      const second = tokenFromMail(email);
      expect(second).not.toBe(first);
      await confirm(first).expect(400);
      await confirm(second).expect(200);
    });

    it('returns the same 200 for unknown, unconfirmed and confirmed emails', async () => {
      const unconfirmed = await register();
      await ageTokens(unconfirmed, COOLDOWN_MS + 1000);
      const confirmed = await register();
      await confirm(tokenFromMail(confirmed)).expect(200);

      const unknownRes = await resend(uniqueEmail('ghost')).expect(200);
      const unconfirmedRes = await resend(unconfirmed).expect(200);
      const confirmedRes = await resend(confirmed).expect(200);

      expect(unconfirmedRes.body).toEqual(unknownRes.body);
      expect(confirmedRes.body).toEqual(unknownRes.body);
    });

    it('sends a mail only for the unconfirmed user', async () => {
      const unconfirmed = await register();
      await ageTokens(unconfirmed, COOLDOWN_MS + 1000);
      const confirmed = await register();
      await confirm(tokenFromMail(confirmed)).expect(200);
      fakeMail.clear();

      await resend(uniqueEmail('ghost')).expect(200);
      await resend(confirmed).expect(200);
      expect(fakeMail.sent).toHaveLength(0);

      await resend(unconfirmed).expect(200);
      expect(fakeMail.sent.map((m) => m.to)).toEqual([unconfirmed]);
    });

    it('sends nothing within 60 seconds of the previous token', async () => {
      const email = await register();
      const token = tokenFromMail(email);
      fakeMail.clear();

      await resend(email).expect(200);

      expect(fakeMail.sent).toHaveLength(0);
      await confirm(token).expect(200);
    });

    it('does not put the token or the address in the response', async () => {
      const email = await register();
      await ageTokens(email, COOLDOWN_MS + 1000);
      fakeMail.clear();

      const res = await resend(email).expect(200);

      const body = JSON.stringify(res.body);
      expect(body).not.toContain(tokenFromMail(email));
      expect(body).not.toContain(email);
    });

    it.each([
      ['email is missing', {}],
      ['email is not a valid email', { email: 'not-an-email' }],
      ['email is not a string', { email: 123 }],
    ])('returns 400 when %s', async (_name, body) => {
      await http().post('/auth/resend-confirmation').send(body).expect(400);
    });
  });
});
