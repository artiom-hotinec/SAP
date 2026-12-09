import { inspect } from 'node:util';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { DbService } from './../src/db/db.service.js';
import { MailService } from './../src/mail/mail.service.js';
import { FakeMailService } from './helpers/fake-mail.js';
import { createVerifiedUser } from './helpers/verified-user.js';

/**
 * E2E contract for password recovery (written first, TDD).
 *
 * POST /auth/forgot-password { email } -> the same empty 200 for known and
 *                                unknown addresses; sends ONE mail with a
 *                                reset link only for an existing user, and
 *                                not again within 60 seconds of the previous
 *                                token. The send is not awaited, so specs
 *                                wait for the mail with `mailTo`.
 * POST /auth/reset-password { token, password } -> 200, single use, sets the
 *                                new password, confirms the email if it was
 *                                not, sends a "password changed" notice and
 *                                does NOT sign anybody in. Unknown, expired
 *                                and used tokens -> the same 400
 *                                { type: 'invalid-token' }; a short password
 *                                -> 400 { type: 'password-too-short' } and
 *                                the token stays usable.
 *
 * Mail goes to FakeMailService, so no SMTP server is needed. Every user this
 * spec creates is removed afterwards (tokens go with them by cascade).
 */

const PASSWORD = 'Str0ngPassw0rd!';
const NEW_PASSWORD = 'An0therPassw0rd!';
const COOLDOWN_MS = 60 * 1000;
/** Time given to a fire-and-forget send before a spec says "nothing was sent". */
const SETTLE_MS = 100;

let counter = 0;
const uniqueEmail = (prefix = 'recover') =>
  `${prefix}.${Date.now()}.${counter++}@example.com`;

const hasAccessCookie = (res: { headers: Record<string, unknown> }) => {
  const cookies = ([] as string[]).concat(
    (res.headers['set-cookie'] as string[] | string | undefined) ?? [],
  );
  return cookies.some((c) => c.startsWith('access-token='));
};

const settle = () => new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

describe('Password recovery (e2e)', () => {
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

  /** Creates a user with a confirmed email and returns its address. */
  const verifiedUser = async (prefix?: string) => {
    const email = uniqueEmail(prefix);
    createdEmails.push(email);
    await createVerifiedUser(db, email, PASSWORD);
    return email;
  };

  /** Registers a user whose email is NOT confirmed and returns its address. */
  const unconfirmedUser = async () => {
    const email = uniqueEmail('unconfirmed');
    createdEmails.push(email);
    await http()
      .post('/auth/register')
      .send({ email, password: PASSWORD })
      .expect(201);
    fakeMail.clear();
    return email;
  };

  const forgot = (email: string) =>
    http().post('/auth/forgot-password').send({ email });

  const reset = (token: string, password = NEW_PASSWORD) =>
    http().post('/auth/reset-password').send({ token, password });

  const login = (email: string, password = PASSWORD) =>
    http().post('/auth/login').send({ email, password });

  /** Waits for a mail to the address with the given subject and returns it. */
  const mailTo = (email: string, subject: RegExp) =>
    vi.waitFor(
      () => {
        const mail = fakeMail.sent.findLast(
          (m) => m.to === email && subject.test(m.subject),
        );
        if (!mail) throw new Error(`no mail matching ${subject} to ${email}`);
        return mail;
      },
      { timeout: 2000, interval: 10 },
    );

  const RESET_SUBJECT = /reset your password/i;
  const CHANGED_SUBJECT = /password has been changed/i;

  /** Asks for a link and returns the raw token from the mail. */
  const requestToken = async (email: string) => {
    const mail = await mailTo(email, RESET_SUBJECT);
    const match = (mail.text ?? '').match(
      /reset-password\?token=([A-Za-z0-9_-]+)/,
    );
    if (!match) throw new Error(`no reset link was sent to ${email}`);
    return match[1];
  };

  /** Moves the user's reset tokens into the past, as if issued earlier. */
  const ageTokens = (email: string, ms: number) =>
    db.passwordResetToken.updateMany({
      where: { user: { email } },
      data: { createdAt: new Date(Date.now() - ms) },
    });

  const expireTokens = (email: string) =>
    db.passwordResetToken.updateMany({
      where: { user: { email } },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

  describe('POST /auth/forgot-password', () => {
    it('sends exactly one mail to a known user, with a working link', async () => {
      const email = await verifiedUser();

      await forgot(email).expect(200);
      const token = await requestToken(email);
      await settle();

      expect(fakeMail.sent).toHaveLength(1);
      expect(fakeMail.sent[0].to).toBe(email);
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      await reset(token).expect(200);
    });

    it('returns the same empty 200 for a known and an unknown address', async () => {
      const known = await verifiedUser();

      const knownRes = await forgot(known).expect(200);
      const unknownRes = await forgot(uniqueEmail('ghost')).expect(200);

      expect(unknownRes.body).toEqual(knownRes.body);
      expect(unknownRes.text).toBe(knownRes.text);
      expect(knownRes.body).toEqual({});
    });

    it('sends nothing for an unknown address', async () => {
      await forgot(uniqueEmail('ghost')).expect(200);
      await settle();

      expect(fakeMail.sent).toHaveLength(0);
    });

    it('sends nothing within 60 seconds of the previous token', async () => {
      const email = await verifiedUser();
      await forgot(email).expect(200);
      const token = await requestToken(email);
      fakeMail.clear();

      await forgot(email).expect(200);
      await settle();

      expect(fakeMail.sent).toHaveLength(0);
      await reset(token).expect(200);
    });

    it('sends a new mail once the cooldown has passed', async () => {
      const email = await verifiedUser();
      await forgot(email).expect(200);
      const first = await requestToken(email);
      await ageTokens(email, COOLDOWN_MS + 1000);
      fakeMail.clear();

      await forgot(email).expect(200);

      const second = await requestToken(email);
      expect(second).not.toBe(first);
    });

    it('sends the link to an unconfirmed user too', async () => {
      const email = await unconfirmedUser();

      await forgot(email).expect(200);

      expect(await requestToken(email)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    });

    it('does not put the token or the address in the response', async () => {
      const email = await verifiedUser();

      const res = await forgot(email).expect(200);

      const token = await requestToken(email);
      const body = res.text + JSON.stringify(res.body);
      expect(body).not.toContain(token);
      expect(body).not.toContain(email);
      expect(hasAccessCookie(res)).toBe(false);
    });

    it('stores only the hash of the token', async () => {
      const email = await verifiedUser();
      await forgot(email).expect(200);
      const token = await requestToken(email);

      const rows = await db.passwordResetToken.findMany({
        where: { user: { email } },
      });

      expect(rows).toHaveLength(1);
      expect(rows[0].tokenHash).not.toBe(token);
      expect(JSON.stringify(rows)).not.toContain(token);
    });

    it.each([
      ['email is missing', {}],
      ['email is not a valid email', { email: 'not-an-email' }],
      ['email is not a string', { email: 123 }],
    ])('returns 400 when %s', async (_name, body) => {
      await http().post('/auth/forgot-password').send(body).expect(400);
    });
  });

  describe('POST /auth/reset-password', () => {
    it('sets the new password: the old one stops working, the new one signs in', async () => {
      const email = await verifiedUser();
      await forgot(email).expect(200);
      const token = await requestToken(email);

      await reset(token).expect(200);

      await login(email, PASSWORD).expect(401);
      const res = await login(email, NEW_PASSWORD).expect(200);
      expect(hasAccessCookie(res)).toBe(true);
    });

    it('does not sign the user in by itself', async () => {
      const email = await verifiedUser();
      await forgot(email).expect(200);

      const res = await reset(await requestToken(email)).expect(200);

      expect(hasAccessCookie(res)).toBe(false);
      expect(res.body.accessToken).toBeUndefined();
    });

    it('rejects a reused token with 400 invalid-token and keeps the new password', async () => {
      const email = await verifiedUser();
      await forgot(email).expect(200);
      const token = await requestToken(email);
      await reset(token).expect(200);

      const res = await reset(token, 'Y3t-Anoth3r-Passw0rd').expect(400);

      expect(res.body).toMatchObject({ type: 'invalid-token' });
      await login(email, NEW_PASSWORD).expect(200);
    });

    it('rejects an expired token with 400 invalid-token and keeps the old password', async () => {
      const email = await verifiedUser();
      await forgot(email).expect(200);
      const token = await requestToken(email);
      await expireTokens(email);

      const res = await reset(token).expect(400);

      expect(res.body).toMatchObject({ type: 'invalid-token' });
      await login(email, PASSWORD).expect(200);
    });

    it('rejects a garbage token with the same 400 as an expired and a used one', async () => {
      const email = await verifiedUser();
      await forgot(email).expect(200);
      const token = await requestToken(email);
      await reset(token).expect(200);
      const used = await reset(token).expect(400);

      await ageTokens(email, COOLDOWN_MS + 1000);
      await forgot(email).expect(200);
      const second = await requestToken(email);
      await expireTokens(email);
      const expired = await reset(second).expect(400);
      const garbage = await reset('x'.repeat(43)).expect(400);

      expect(garbage.body).toMatchObject({ type: 'invalid-token' });
      expect(expired.body).toEqual(garbage.body);
      expect(used.body).toEqual(garbage.body);
    });

    it('returns 400 password-too-short and does not burn the token', async () => {
      const email = await verifiedUser();
      await forgot(email).expect(200);
      const token = await requestToken(email);

      const res = await reset(token, 'short').expect(400);

      expect(res.body).toMatchObject({ type: 'password-too-short' });
      await login(email, PASSWORD).expect(200);
      await reset(token).expect(200);
      await login(email, NEW_PASSWORD).expect(200);
    });

    it('checks the password before the token: a short password with a garbage token is a password error', async () => {
      const res = await reset('x'.repeat(43), 'short').expect(400);

      expect(res.body).toMatchObject({ type: 'password-too-short' });
    });

    it('lets a newer token invalidate the older one', async () => {
      const email = await verifiedUser();
      await forgot(email).expect(200);
      const first = await requestToken(email);
      await ageTokens(email, COOLDOWN_MS + 1000);
      fakeMail.clear();
      await forgot(email).expect(200);
      const second = await requestToken(email);

      const old = await reset(first).expect(400);
      expect(old.body).toMatchObject({ type: 'invalid-token' });
      await reset(second).expect(200);
    });

    it('confirms the email of an unconfirmed user, and then login works', async () => {
      const email = await unconfirmedUser();
      await login(email).expect(403);
      await forgot(email).expect(200);

      await reset(await requestToken(email)).expect(200);

      const user = await db.user.findUniqueOrThrow({ where: { email } });
      expect(user.emailVerifiedAt).toBeInstanceOf(Date);
      await login(email, NEW_PASSWORD).expect(200);
    });

    it('keeps the original confirmation date of a confirmed user', async () => {
      const email = await verifiedUser();
      const before = await db.user.findUniqueOrThrow({ where: { email } });
      await forgot(email).expect(200);

      await reset(await requestToken(email)).expect(200);

      const after = await db.user.findUniqueOrThrow({ where: { email } });
      expect(after.emailVerifiedAt).toEqual(before.emailVerifiedAt);
    });

    it('sends a "password changed" mail to the user after the reset', async () => {
      const email = await verifiedUser();
      await forgot(email).expect(200);
      const token = await requestToken(email);
      fakeMail.clear();

      await reset(token).expect(200);

      const mail = await mailTo(email, CHANGED_SUBJECT);
      expect(mail.to).toBe(email);
      await settle();
      expect(fakeMail.sent).toHaveLength(1);
    });

    it('sends no "password changed" mail when the reset fails', async () => {
      const email = await verifiedUser();
      await forgot(email).expect(200);
      const token = await requestToken(email);
      fakeMail.clear();

      await reset(token, 'short').expect(400);
      await reset('x'.repeat(43)).expect(400);
      await settle();

      expect(fakeMail.sent).toHaveLength(0);
    });

    it('still resets the password when the notice mail fails to send', async () => {
      const email = await verifiedUser();
      await forgot(email).expect(200);
      const token = await requestToken(email);
      fakeMail.failNext();

      await reset(token).expect(200);

      await login(email, NEW_PASSWORD).expect(200);
    });

    it('does not leak the token, the password or the hash in the response', async () => {
      const email = await verifiedUser();
      await forgot(email).expect(200);
      const token = await requestToken(email);

      const res = await reset(token).expect(200);

      const body = res.text + JSON.stringify(res.body);
      expect(body).not.toContain(token);
      expect(body).not.toContain(NEW_PASSWORD);
      expect(body.toLowerCase()).not.toContain('hash');
    });

    it.each([
      ['token is missing', { password: NEW_PASSWORD }],
      ['token is not a string', { token: 123, password: NEW_PASSWORD }],
      ['token is empty', { token: '', password: NEW_PASSWORD }],
      ['password is missing', { token: 'x'.repeat(43) }],
      [
        'password is not a string',
        { token: 'x'.repeat(43), password: 12345678 },
      ],
    ])('returns 400 when %s', async (_name, body) => {
      await http().post('/auth/reset-password').send(body).expect(400);
    });
  });

  describe('what the mails and the logs contain', () => {
    it('puts only the link in the reset mail: no password, hash or other token', async () => {
      const email = await verifiedUser();
      await forgot(email).expect(200);
      const token = await requestToken(email);

      const mail = await mailTo(email, RESET_SUBJECT);
      const user = await db.user.findUniqueOrThrow({ where: { email } });
      const row = await db.passwordResetToken.findFirstOrThrow({
        where: { userId: user.id },
      });

      const everything = [mail.subject, mail.text, mail.html].join('\n');
      expect(mail.text).toContain(`/reset-password?token=${token}`);
      expect(mail.html).toContain(`/reset-password?token=${token}`);
      expect(everything).not.toContain(PASSWORD);
      expect(everything).not.toContain(user.passwordHash);
      expect(everything).not.toContain(user.salt);
      expect(everything).not.toContain(row.tokenHash);
      expect((mail.text ?? '').match(/token=/g)).toHaveLength(1);
    });

    it('puts no link, token or password in the "password changed" mail', async () => {
      const email = await verifiedUser();
      await forgot(email).expect(200);
      const token = await requestToken(email);

      await reset(token).expect(200);

      const mail = await mailTo(email, CHANGED_SUBJECT);
      const user = await db.user.findUniqueOrThrow({ where: { email } });
      const everything = [mail.subject, mail.text, mail.html].join('\n');
      expect(everything).not.toContain(token);
      expect(everything).not.toContain('token=');
      expect(everything).not.toContain(NEW_PASSWORD);
      expect(everything).not.toContain(user.passwordHash);
      expect(everything).not.toMatch(/https?:\/\//);
    });

    describe('logs', () => {
      const spies = () =>
        (['log', 'warn', 'error', 'debug', 'verbose'] as const).map((level) =>
          vi.spyOn(Logger.prototype, level).mockImplementation(() => {}),
        );

      afterEach(() => {
        vi.restoreAllMocks();
      });

      it('never contain the token, the passwords or the address, even when the send fails', async () => {
        const email = await verifiedUser();
        const logged = spies();
        await forgot(email).expect(200);
        const token = await requestToken(email);

        await reset(token).expect(200);
        await reset(token).expect(400);
        await reset(token, 'short').expect(400);
        await ageTokens(email, COOLDOWN_MS + 1000);
        fakeMail.failNext();
        await forgot(email).expect(200);
        await settle();
        await forgot(uniqueEmail('ghost')).expect(200);
        await settle();

        const output = inspect(
          logged.flatMap((spy) => spy.mock.calls),
          { depth: 6, maxStringLength: Infinity },
        );
        expect(output).not.toContain(token);
        expect(output).not.toContain(PASSWORD);
        expect(output).not.toContain(NEW_PASSWORD);
        expect(output).not.toContain(email);
        expect(output).not.toContain('token=');
      });
    });
  });
});
