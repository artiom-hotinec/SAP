import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { generateSync } from 'otplib';
import { AppModule } from '../src/app.module.js';
import { DbService } from '../src/db/db.service.js';
import { MailService } from '../src/mail/mail.service.js';
import { PasswordResetService } from '../src/auth/tokens/password-reset.service.js';
import { TwoFactorService } from '../src/two-factor/two-factor.service.js';
import { FakeMailService } from './helpers/fake-mail.js';
import { createVerifiedUser } from './helpers/verified-user.js';

/**
 * E2E contract for the two-step login (written first, TDD; plan Phase C).
 *
 * POST /auth/login { email, password }
 *   - 2FA off: 200 `{ twoFactorRequired: false }` and both session cookies.
 *   - 2FA on:  200 `{ twoFactorRequired: true }`. The only cookie is
 *     `mfa-challenge` (httpOnly, SameSite=Lax, path /api/auth, 5 min); no
 *     `access-token` / `refresh-token`, so `GET /auth/session` is 401.
 *   - wrong password (401) and unverified email (403) are unchanged and never
 *     create a challenge. A set-up that was never confirmed counts as 2FA off.
 *   - a new login for the user deletes their older open challenges.
 *
 * POST /auth/2fa/login { code }   (public, reads the `mfa-challenge` cookie)
 *   - a valid TOTP code, or a recovery code: 200, sets both session cookies
 *     and clears the challenge cookie. A recovery code works once and mails
 *     the user a "recovery code used, N left" notice (the plan's wording; the
 *     subject mentions "recovery code", the text the number left).
 *   - a wrong code: 401 `{ type: 'invalid-2fa-code' }`, no session, the
 *     attempt is counted. 5 wrong codes burn the challenge.
 *   - a missing, expired, used, burnt, unknown or foreign challenge: 401
 *     WITHOUT `invalid-2fa-code` (the web form uses the type to tell "wrong
 *     code" from "sign in again").
 *   - a TOTP code works for one login only (replay protection).
 *
 * POST /auth/reset-password changes only the password: 2FA stays on, so the
 * next login with the new password still asks for the code.
 *
 * Users get 2FA through `TwoFactorService` (beginSetup + confirm), not over
 * HTTP, so this spec is only about the login. A TOTP code is valid for a
 * single use and `confirm` uses one up, so `validCode` first clears
 * `lastUsedStep`. Throttling is off in e2e (see `vitest.config.e2e.ts`).
 * Every user the spec creates is removed afterwards (2FA rows cascade).
 */

const PASSWORD = 'Str0ngPassw0rd!';
const WRONG_PASSWORD = 'Wr0ngPassw0rd!';
const NEW_PASSWORD = 'An0therPassw0rd!';
const CHALLENGE = 'mfa-challenge';
const FIVE_MINUTES_S = 5 * 60;

let counter = 0;
const uniqueEmail = (prefix = 'mfa') =>
  `${prefix}.${Date.now()}.${counter++}@example.com`;

const codeAt = (secret: string, steps = 0) =>
  generateSync({ secret, epoch: Date.now() / 1000 + steps * 30 });

/** A 6-digit code that is not valid in the accepted window (±1 step). */
const wrongCode = (secret: string) => {
  const valid = [-1, 0, 1].map((steps) => codeAt(secret, steps));
  return ['000000', '111111', '222222'].find((c) => !valid.includes(c))!;
};

const setCookies = (res: { headers: Record<string, unknown> }) =>
  ([] as string[]).concat(
    (res.headers['set-cookie'] as string[] | string | undefined) ?? [],
  );
const cookieNamed = (res: { headers: Record<string, unknown> }, name: string) =>
  setCookies(res).find((c) => c.startsWith(`${name}=`));
/** `name=value` of a cookie the response set, ready for `.set('Cookie', ...)`. */
const pair = (res: { headers: Record<string, unknown> }, name: string) =>
  cookieNamed(res, name)!.split(';')[0];
/** True for a cookie the server cleared (empty value, expired in 1970). */
const isCleared = (cookie: string | undefined) =>
  Boolean(cookie) &&
  new RegExp(`^${CHALLENGE}=;`).test(cookie!) &&
  /Expires=Thu, 01 Jan 1970/i.test(cookie!);

describe('Two-step login (e2e)', () => {
  let app: INestApplication<App>;
  let db: DbService;
  let twoFactor: TwoFactorService;
  let resetTokens: PasswordResetService;
  let mail: FakeMailService;
  const createdIds: string[] = [];
  const http = () => request(app.getHttpServer());

  type TwoFactorUser = {
    id: string;
    email: string;
    secret: string;
    recoveryCodes: string[];
  };

  /** A confirmed user with 2FA on (or only set up, when `confirmed` is false). */
  const newUser = async (
    opts: { confirmed?: boolean } = {},
  ): Promise<TwoFactorUser> => {
    const email = uniqueEmail();
    const user = await createVerifiedUser(db, email, PASSWORD);
    createdIds.push(user.id);
    const { secret } = await twoFactor.beginSetup(user.id);
    let recoveryCodes: string[] = [];
    if (opts.confirmed !== false) {
      recoveryCodes = (await twoFactor.confirm(user.id, codeAt(secret)))!;
    }
    return { id: user.id, email, secret, recoveryCodes };
  };

  /** A code that is valid now: clears the replay mark that `confirm` or an earlier login left. */
  const validCode = async (user: TwoFactorUser) => {
    await db.userTotp.update({
      where: { userId: user.id },
      data: { lastUsedStep: null },
    });
    return codeAt(user.secret);
  };

  const login = (user: { email: string }, password = PASSWORD) =>
    http().post('/auth/login').send({ email: user.email, password });

  /** Password step; returns the `mfa-challenge` cookie as `name=value`. */
  const startChallenge = async (user: TwoFactorUser) => {
    const res = await login(user).expect(200);
    return pair(res, CHALLENGE);
  };

  const secondStep = (challenge: string | null, code: unknown) => {
    const req = http().post('/auth/2fa/login');
    if (challenge) req.set('Cookie', challenge);
    return req.send({ code });
  };

  const challengeRows = (userId: string) =>
    db.twoFactorChallenge.findMany({ where: { userId } });

  /** Not signed in: neither session cookie was set. */
  const expectNoSession = (res: { headers: Record<string, unknown> }) => {
    expect(cookieNamed(res, 'access-token')).toBeUndefined();
    expect(cookieNamed(res, 'refresh-token')).toBeUndefined();
  };

  /** A refused second step that is NOT a wrong code (the form must start over). */
  const expectChallengeRefused = (res: {
    status: number;
    body: { type?: string };
    headers: Record<string, unknown>;
  }) => {
    expect(res.status).toBe(401);
    expect(res.body.type).not.toBe('invalid-2fa-code');
    expectNoSession(res);
  };

  beforeAll(async () => {
    mail = new FakeMailService();
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MailService)
      .useValue(mail)
      .compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    await app.init();
    db = app.get(DbService);
    twoFactor = app.get(TwoFactorService);
    resetTokens = app.get(PasswordResetService);
  });

  afterAll(async () => {
    await db.user.deleteMany({ where: { id: { in: createdIds } } });
    await app.close();
  });

  beforeEach(() => mail.clear());

  describe('POST /auth/login with 2FA on', () => {
    it('answers 200 { twoFactorRequired: true }', async () => {
      const user = await newUser();

      const res = await login(user).expect(200);

      expect(res.body).toEqual({ twoFactorRequired: true });
    });

    it('sets only the mfa-challenge cookie, no session cookie', async () => {
      const user = await newUser();

      const res = await login(user).expect(200);

      expect(setCookies(res)).toHaveLength(1);
      expect(cookieNamed(res, CHALLENGE)).toBeDefined();
      expectNoSession(res);
    });

    it('makes the challenge cookie httpOnly, SameSite=Lax, path /api/auth, 5 minutes', async () => {
      const user = await newUser();

      const res = await login(user).expect(200);

      const cookie = cookieNamed(res, CHALLENGE)!;
      expect(cookie).toMatch(/;\s*HttpOnly/i);
      expect(cookie).toMatch(/;\s*SameSite=Lax/i);
      expect(cookie).toMatch(/;\s*Path=\/api\/auth(;|$)/);
      expect(cookie).toMatch(new RegExp(`;\\s*Max-Age=${FIVE_MINUTES_S}(;|$)`));
      expect(pair(res, CHALLENGE).split('=')[1].length).toBeGreaterThan(20);
    });

    it('stores one open challenge for the user and only its hash', async () => {
      const user = await newUser();

      const res = await login(user).expect(200);

      const raw = pair(res, CHALLENGE).split('=')[1];
      const rows = await challengeRows(user.id);
      expect(rows).toHaveLength(1);
      expect(rows[0].tokenHash).not.toBe(raw);
      expect(JSON.stringify(rows)).not.toContain(raw);
      expect(rows[0].attempts).toBe(0);
      expect(rows[0].usedAt).toBeNull();
      const ttlMs = rows[0].expiresAt.getTime() - Date.now();
      expect(ttlMs).toBeGreaterThan((FIVE_MINUTES_S - 30) * 1000);
      expect(ttlMs).toBeLessThanOrEqual(FIVE_MINUTES_S * 1000);
    });

    it('is not a session: GET /auth/session and GET /user are 401', async () => {
      const user = await newUser();
      const challenge = await startChallenge(user);

      await http().get('/auth/session').set('Cookie', challenge).expect(401);
      await http().get('/user').set('Cookie', challenge).expect(401);
    });

    it('does not leak the secret, a code or a hash in the response', async () => {
      const user = await newUser();

      const res = await login(user).expect(200);

      const text = JSON.stringify(res.body).toLowerCase();
      expect(text).not.toContain(user.secret.toLowerCase());
      expect(text).not.toContain('hash');
      expect(text).not.toContain('recovery');
    });

    it('treats a set-up that was never confirmed as 2FA off', async () => {
      const user = await newUser({ confirmed: false });

      const res = await login(user).expect(200);

      expect(res.body).toEqual({ twoFactorRequired: false });
      expect(cookieNamed(res, 'access-token')).toBeDefined();
      expect(cookieNamed(res, 'refresh-token')).toBeDefined();
      expect(cookieNamed(res, CHALLENGE)).toBeUndefined();
      expect(await challengeRows(user.id)).toHaveLength(0);
    });

    it('a second login invalidates the first challenge', async () => {
      const user = await newUser();
      const first = await startChallenge(user);
      const second = await startChallenge(user);

      expect(await challengeRows(user.id)).toHaveLength(1);
      const stale = await secondStep(first, await validCode(user));
      expectChallengeRefused(stale);
      await secondStep(second, await validCode(user)).expect(200);
    });

    it('wrong password behaves as before and creates no challenge', async () => {
      const user = await newUser();

      const res = await login(user, WRONG_PASSWORD).expect(401);

      expect(res.body).toEqual(
        (await login({ email: uniqueEmail('ghost') }, WRONG_PASSWORD)).body,
      );
      expect(setCookies(res)).toHaveLength(0);
      expect(await challengeRows(user.id)).toHaveLength(0);
    });

    it('a wrong password does not drop the open challenge of the user', async () => {
      const user = await newUser();
      const challenge = await startChallenge(user);

      await login(user, WRONG_PASSWORD).expect(401);

      await secondStep(challenge, await validCode(user)).expect(200);
    });

    it('unverified email behaves as before and creates no challenge', async () => {
      const user = await newUser();
      await db.user.update({
        where: { id: user.id },
        data: { emailVerifiedAt: null },
      });

      const res = await login(user).expect(403);

      expect(res.body).toMatchObject({ type: 'email-not-verified' });
      expect(setCookies(res)).toHaveLength(0);
      expect(await challengeRows(user.id)).toHaveLength(0);
    });
  });

  describe('the challenge cookie on the other auth routes', () => {
    const STALE = `${CHALLENGE}=left-over`;

    /** A signed-in user without 2FA: both session cookies as `name=value` pairs. */
    const signedIn = async () => {
      const email = uniqueEmail('plain');
      const user = await createVerifiedUser(db, email, PASSWORD);
      createdIds.push(user.id);
      const res = await login({ email }).expect(200);
      return [pair(res, 'access-token'), pair(res, 'refresh-token')];
    };

    it.each([['logout'], ['logout-all']])(
      'POST /auth/%s also clears a left-over mfa-challenge cookie',
      async (route) => {
        const cookies = await signedIn();

        const res = await http()
          .post(`/auth/${route}`)
          .set('Cookie', [...cookies, STALE])
          .expect(200);

        const cleared = cookieNamed(res, CHALLENGE);
        expect(isCleared(cleared)).toBe(true);
        expect(cleared).toMatch(/;\s*Path=\/api\/auth(;|$)/);
      },
    );

    it('a failed POST /auth/refresh clears the session cookies but not the challenge', async () => {
      const res = await http()
        .post('/auth/refresh')
        .set('Cookie', STALE)
        .expect(401);

      expect(cookieNamed(res, 'access-token')).toBeDefined();
      expect(cookieNamed(res, 'refresh-token')).toBeDefined();
      expect(cookieNamed(res, CHALLENGE)).toBeUndefined();
    });

    it('a failed refresh in the middle of the 2FA step does not end the step', async () => {
      const user = await newUser();
      const challenge = await startChallenge(user);

      await http().post('/auth/refresh').set('Cookie', challenge).expect(401);

      await secondStep(challenge, await validCode(user)).expect(200);
    });
  });

  describe('POST /auth/2fa/login', () => {
    it('signs in with a valid TOTP code: both session cookies', async () => {
      const user = await newUser();
      const challenge = await startChallenge(user);

      const res = await secondStep(challenge, await validCode(user)).expect(
        200,
      );

      expect(cookieNamed(res, 'access-token')).toMatch(/;\s*HttpOnly/i);
      expect(cookieNamed(res, 'refresh-token')).toMatch(
        /;\s*Path=\/api\/auth(;|$)/,
      );
      expect(cookieNamed(res, 'refresh-token')).toMatch(/;\s*HttpOnly/i);
    });

    it('clears the challenge cookie', async () => {
      const user = await newUser();
      const challenge = await startChallenge(user);

      const res = await secondStep(challenge, await validCode(user)).expect(
        200,
      );

      const cleared = cookieNamed(res, CHALLENGE);
      expect(isCleared(cleared)).toBe(true);
      expect(cleared).toMatch(/;\s*Path=\/api\/auth(;|$)/);
    });

    it('gives a real session of that user, and the refresh cookie works', async () => {
      const user = await newUser();
      const challenge = await startChallenge(user);

      const res = await secondStep(challenge, await validCode(user)).expect(
        200,
      );

      const session = await http()
        .get('/auth/session')
        .set('Cookie', pair(res, 'access-token'))
        .expect(200);
      expect(session.body).toMatchObject({ id: user.id, email: user.email });
      await http()
        .post('/auth/refresh')
        .set('Cookie', pair(res, 'refresh-token'))
        .expect(200);
    });

    it('sends no mail for a TOTP login', async () => {
      const user = await newUser();
      const challenge = await startChallenge(user);

      await secondStep(challenge, await validCode(user)).expect(200);

      expect(mail.sent.filter((m) => m.to === user.email)).toHaveLength(0);
    });

    it('does not leak the secret or a code in the response', async () => {
      const user = await newUser();
      const challenge = await startChallenge(user);
      const code = await validCode(user);

      const res = await secondStep(challenge, code).expect(200);

      const text = JSON.stringify(res.body);
      expect(text).not.toContain(user.secret);
      expect(text).not.toContain(code);
    });

    it('uses the challenge once: the same cookie cannot sign in again', async () => {
      const user = await newUser();
      const challenge = await startChallenge(user);
      await secondStep(challenge, await validCode(user)).expect(200);

      const again = await secondStep(challenge, await validCode(user));

      expectChallengeRefused(again);
    });

    describe('recovery codes', () => {
      it('signs in with a recovery code', async () => {
        const user = await newUser();
        const challenge = await startChallenge(user);

        const res = await secondStep(challenge, user.recoveryCodes[0]).expect(
          200,
        );

        expect(cookieNamed(res, 'access-token')).toBeDefined();
        expect(cookieNamed(res, 'refresh-token')).toBeDefined();
        expect(isCleared(cookieNamed(res, CHALLENGE))).toBe(true);
      });

      it('works once: the same code fails on the next login', async () => {
        const user = await newUser();
        await secondStep(
          await startChallenge(user),
          user.recoveryCodes[0],
        ).expect(200);

        const res = await secondStep(
          await startChallenge(user),
          user.recoveryCodes[0],
        ).expect(401);

        expect(res.body).toMatchObject({ type: 'invalid-2fa-code' });
        expectNoSession(res);
      });

      it('marks the code used and leaves the others', async () => {
        const user = await newUser();

        await secondStep(
          await startChallenge(user),
          user.recoveryCodes[0],
        ).expect(200);

        expect(await twoFactor.status(user.id)).toEqual({
          enabled: true,
          recoveryCodesLeft: 9,
        });
        await secondStep(
          await startChallenge(user),
          user.recoveryCodes[1],
        ).expect(200);
      });

      it('mails the user a notice with the number of codes left', async () => {
        const user = await newUser();

        await secondStep(
          await startChallenge(user),
          user.recoveryCodes[0],
        ).expect(200);

        const sent = mail.sent.filter((m) => m.to === user.email);
        expect(sent).toHaveLength(1);
        expect(sent[0].subject).toMatch(/recovery code/i);
        expect(sent[0].text).toContain('9');
        expect(JSON.stringify(sent[0]).toLowerCase()).not.toContain(
          user.recoveryCodes[0],
        );
      });

      it('still signs in when the notice mail fails', async () => {
        const user = await newUser();
        const challenge = await startChallenge(user);
        mail.failNext();

        const res = await secondStep(challenge, user.recoveryCodes[0]);

        expect(res.status).toBe(200);
        expect(cookieNamed(res, 'access-token')).toBeDefined();
      });

      it('accepts the code in capitals and without the dash', async () => {
        const user = await newUser();
        const typed = user.recoveryCodes[0].replace('-', '').toUpperCase();

        await secondStep(await startChallenge(user), typed).expect(200);
      });
    });

    describe('a wrong code', () => {
      it('is 401 invalid-2fa-code and signs nobody in', async () => {
        const user = await newUser();
        const challenge = await startChallenge(user);

        const res = await secondStep(challenge, wrongCode(user.secret));

        expect(res.status).toBe(401);
        expect(res.body).toMatchObject({ type: 'invalid-2fa-code' });
        expectNoSession(res);
        expect(cookieNamed(res, CHALLENGE)).toBeUndefined();
      });

      it('is the same answer for a malformed code and a used recovery code', async () => {
        const user = await newUser();
        const challenge = await startChallenge(user);

        const bad = await secondStep(challenge, 'not-a-code');
        const wrong = await secondStep(challenge, wrongCode(user.secret));

        expect(bad.status).toBe(401);
        expect(bad.body).toEqual(wrong.body);
      });

      it('counts the attempt and keeps the challenge usable', async () => {
        const user = await newUser();
        const challenge = await startChallenge(user);

        await secondStep(challenge, wrongCode(user.secret)).expect(401);

        expect((await challengeRows(user.id))[0].attempts).toBe(1);
        await secondStep(challenge, await validCode(user)).expect(200);
      });

      it('sends no mail', async () => {
        const user = await newUser();
        const challenge = await startChallenge(user);

        await secondStep(challenge, wrongCode(user.secret)).expect(401);

        expect(mail.sent).toHaveLength(0);
      });

      it('does not use up a TOTP code or a recovery code of the user', async () => {
        const user = await newUser();
        const other = await newUser();
        const challenge = await startChallenge(user);

        // the challenge belongs to `user`; the codes are `other`'s
        await secondStep(challenge, await validCode(other)).expect(401);
        await secondStep(challenge, other.recoveryCodes[0]).expect(401);

        expect(await twoFactor.status(other.id)).toMatchObject({
          recoveryCodesLeft: 10,
        });
        await secondStep(
          await startChallenge(other),
          await validCode(other),
        ).expect(200);
      });

      it('burns the challenge after 5 wrong codes, even for a correct one', async () => {
        const user = await newUser();
        const challenge = await startChallenge(user);

        for (let i = 0; i < 5; i++) {
          const res = await secondStep(challenge, wrongCode(user.secret));
          expect(res.status).toBe(401);
          expect(res.body).toMatchObject({ type: 'invalid-2fa-code' });
        }

        const late = await secondStep(challenge, await validCode(user));
        expectChallengeRefused(late);
        const lateRecovery = await secondStep(challenge, user.recoveryCodes[0]);
        expectChallengeRefused(lateRecovery);
        expect((await twoFactor.status(user.id)).recoveryCodesLeft).toBe(10);
      });

      it('still allows a correct code after 4 wrong ones', async () => {
        const user = await newUser();
        const challenge = await startChallenge(user);
        for (let i = 0; i < 4; i++) {
          await secondStep(challenge, wrongCode(user.secret)).expect(401);
        }

        await secondStep(challenge, await validCode(user)).expect(200);
      });

      it('lets the user start over with the password after a burnt challenge', async () => {
        const user = await newUser();
        const burnt = await startChallenge(user);
        for (let i = 0; i < 5; i++) {
          await secondStep(burnt, wrongCode(user.secret)).expect(401);
        }

        const fresh = await startChallenge(user);

        await secondStep(fresh, await validCode(user)).expect(200);
      });
    });

    describe('a bad challenge', () => {
      it('is refused when the cookie is missing', async () => {
        const user = await newUser();

        const res = await secondStep(null, await validCode(user));

        expectChallengeRefused(res);
      });

      it('is refused when the cookie is garbage or unknown', async () => {
        const user = await newUser();
        const code = await validCode(user);

        expectChallengeRefused(await secondStep(`${CHALLENGE}=garbage`, code));
        expectChallengeRefused(
          await secondStep(`${CHALLENGE}=${'A'.repeat(43)}`, code),
        );
        expectChallengeRefused(await secondStep(`${CHALLENGE}=`, code));
      });

      it('is refused when it has expired', async () => {
        const user = await newUser();
        const challenge = await startChallenge(user);
        await db.twoFactorChallenge.updateMany({
          where: { userId: user.id },
          data: { expiresAt: new Date(Date.now() - 1000) },
        });

        const res = await secondStep(challenge, await validCode(user));

        expectChallengeRefused(res);
      });

      it('is refused when it belongs to another user than the code', async () => {
        const alice = await newUser();
        const bob = await newUser();
        const aliceChallenge = await startChallenge(alice);

        const res = await secondStep(aliceChallenge, await validCode(bob));

        expect(res.status).toBe(401);
        expect(res.body).toMatchObject({ type: 'invalid-2fa-code' });
        expectNoSession(res);
      });

      it('does not let a challenge of another user be replaced by guessing its hash', async () => {
        const alice = await newUser();
        const bob = await newUser();
        await startChallenge(alice);
        const [row] = await challengeRows(alice.id);

        // the stored hash is not a usable cookie value
        const res = await secondStep(
          `${CHALLENGE}=${row.tokenHash}`,
          await validCode(bob),
        );

        expectChallengeRefused(res);
      });

      it('does not work as a session cookie or on the refresh route', async () => {
        const user = await newUser();
        const challenge = await startChallenge(user);

        await http()
          .post('/auth/refresh')
          .set('Cookie', challenge.replace(CHALLENGE, 'refresh-token'))
          .expect(401);
        await http().get('/auth/session').set('Cookie', challenge).expect(401);
      });
    });

    describe('replay', () => {
      it('the same TOTP code cannot be used for two logins', async () => {
        const user = await newUser();
        const code = await validCode(user);
        await secondStep(await startChallenge(user), code).expect(200);

        const res = await secondStep(await startChallenge(user), code);

        expect(res.status).toBe(401);
        expect(res.body).toMatchObject({ type: 'invalid-2fa-code' });
        expectNoSession(res);
      });

      it('two parallel requests with one code: exactly one signs in', async () => {
        const user = await newUser();
        const code = await validCode(user);
        const a = await startChallenge(user);
        // a second login would replace the first challenge, so use one cookie twice
        const results = await Promise.all([
          secondStep(a, code),
          secondStep(a, code),
        ]);

        const ok = results.filter((r) => r.status === 200);
        expect(ok).toHaveLength(1);
        expect(results.filter((r) => r.status === 401)).toHaveLength(1);
      });
    });

    describe('invalid bodies', () => {
      it.each([
        ['code is missing', {}],
        ['code is a number', { code: 123456 }],
        ['code is empty', { code: '' }],
        ['code is an object', { code: { $ne: '' } }],
      ])('returns 400 when %s', async (_name, body) => {
        const user = await newUser();
        const challenge = await startChallenge(user);

        await http()
          .post('/auth/2fa/login')
          .set('Cookie', challenge)
          .send(body)
          .expect(400);
      });

      it('does not count a rejected body as an attempt', async () => {
        const user = await newUser();
        const challenge = await startChallenge(user);

        await http()
          .post('/auth/2fa/login')
          .set('Cookie', challenge)
          .send({})
          .expect(400);

        expect((await challengeRows(user.id))[0].attempts).toBe(0);
      });
    });
  });

  describe('after a password reset', () => {
    /** Resets the password over HTTP with a token issued straight from the service. */
    const resetPassword = async (user: TwoFactorUser) => {
      const token = await resetTokens.issue(user.id);
      await http()
        .post('/auth/reset-password')
        .send({ token, password: NEW_PASSWORD })
        .expect(200);
    };

    const storedTotp = (user: TwoFactorUser) =>
      db.userTotp.findUniqueOrThrow({ where: { userId: user.id } });

    it('keeps 2FA on and leaves the stored secret and recovery codes alone', async () => {
      const user = await newUser();
      const before = await storedTotp(user);
      const codesBefore = await db.recoveryCode.findMany({
        where: { userId: user.id },
        orderBy: { id: 'asc' },
      });

      await resetPassword(user);

      expect(await storedTotp(user)).toEqual(before);
      expect(
        await db.recoveryCode.findMany({
          where: { userId: user.id },
          orderBy: { id: 'asc' },
        }),
      ).toEqual(codesBefore);
      expect(await twoFactor.status(user.id)).toEqual({
        enabled: true,
        recoveryCodesLeft: user.recoveryCodes.length,
      });
    });

    it('still asks for the code on the next login', async () => {
      const user = await newUser();
      await resetPassword(user);

      const res = await login(user, NEW_PASSWORD).expect(200);

      expect(res.body).toEqual({ twoFactorRequired: true });
      expect(pair(res, CHALLENGE)).toBeTruthy();
      expectNoSession(res);
    });

    it('signs in with the same authenticator after the second step', async () => {
      const user = await newUser();
      await resetPassword(user);
      const challenge = pair(
        await login(user, NEW_PASSWORD).expect(200),
        CHALLENGE,
      );

      const res = await secondStep(challenge, await validCode(user)).expect(
        200,
      );

      expect(cookieNamed(res, 'access-token')).toBeDefined();
      expect(cookieNamed(res, 'refresh-token')).toBeDefined();
    });

    it('still accepts a recovery code issued before the reset', async () => {
      const user = await newUser();
      await resetPassword(user);
      const challenge = pair(
        await login(user, NEW_PASSWORD).expect(200),
        CHALLENGE,
      );

      const res = await secondStep(challenge, user.recoveryCodes[0]).expect(
        200,
      );

      expect(cookieNamed(res, 'access-token')).toBeDefined();
    });

    it('refuses the old password and creates no challenge', async () => {
      const user = await newUser();
      await resetPassword(user);

      await login(user, PASSWORD).expect(401);

      expect(await challengeRows(user.id)).toHaveLength(0);
    });
  });
});
