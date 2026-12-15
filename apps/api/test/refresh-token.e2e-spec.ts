import { createHash } from 'node:crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { DbService } from './../src/db/db.service.js';
import { MailService } from './../src/mail/mail.service.js';
import { FakeMailService } from './helpers/fake-mail.js';
import { createVerifiedUser } from './helpers/verified-user.js';

/**
 * E2E contract for refresh tokens (written first, TDD).
 *
 * POST /auth/login    -> 200 and TWO httpOnly cookies:
 *                        `access-token`  (JWT, 15 min inside; the cookie lives
 *                                         as long as the refresh token so that
 *                                         `proxy.ts`, which only checks that it
 *                                         exists, does not bounce the user)
 *                        `refresh-token` (opaque, Path=/api/auth)
 * POST /auth/refresh  -> 200, empty body, a NEW pair of cookies; the presented
 *                        refresh token is single use. A replayed token revokes
 *                        its whole family (the 401 must not roll that back).
 *                        Missing, unknown, expired, revoked: the same 401 and
 *                        both cookies cleared.
 * POST /auth/logout   -> revokes the family of the refresh cookie.
 * POST /auth/logout-all -> 200, revokes every family of the signed-in user
 *                        (all devices) and clears both cookies; 401 without a
 *                        valid access-token.
 * reset-password and PATCH /user (change password) revoke every family of the
 * user.
 *
 * The rate limit of /auth/refresh is in rate-limiting.e2e-spec.ts (throttling
 * is off here). Unit behaviour of the service: refresh-token.service.spec.ts.
 *
 * Every user this spec creates is removed afterwards (tokens go with them by
 * cascade).
 */

const PASSWORD = 'Str0ngPassw0rd!';
const NEW_PASSWORD = 'An0therPassw0rd!';

const ACCESS_TTL_SECONDS = 15 * 60; // ACCESS_TOKEN_TTL_MINUTES default
const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60; // REFRESH_TOKEN_TTL_DAYS default
const REFRESH_PATH = '/api/auth';

let counter = 0;
const uniqueEmail = (prefix = 'refresh') =>
  `${prefix}.${Date.now()}.${counter++}@example.com`;

const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

type SetCookie = { value: string; attrs: string[] };

/** The `Set-Cookie` headers of a response by cookie name. */
function setCookies(res: { headers: Record<string, unknown> }) {
  const list = ([] as string[]).concat(
    (res.headers['set-cookie'] as string[] | string | undefined) ?? [],
  );
  const cookies: Record<string, SetCookie> = {};
  for (const raw of list) {
    const [pair, ...attrs] = raw.split('; ');
    const eq = pair.indexOf('=');
    cookies[pair.slice(0, eq)] = { value: pair.slice(eq + 1), attrs };
  }
  return cookies;
}

const attr = (cookie: SetCookie, name: string) =>
  cookie.attrs
    .find((a) => a.toLowerCase().startsWith(`${name.toLowerCase()}=`))
    ?.slice(name.length + 1);

const hasFlag = (cookie: SetCookie, name: string) =>
  cookie.attrs.some((a) => a.toLowerCase() === name.toLowerCase());

/** A cookie the server asked the browser to delete. */
function expectCleared(cookie: SetCookie | undefined, path?: string) {
  expect(cookie).toBeDefined();
  expect(cookie!.value).toBe('');
  expect(new Date(attr(cookie!, 'Expires')!).getTime()).toBeLessThan(
    Date.now(),
  );
  if (path) expect(attr(cookie!, 'Path')).toBe(path);
}

function decodeJwt(token: string) {
  const payload = token.split('.')[1];
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
    id: string;
    email: string;
    role: string;
    iat: number;
    exp: number;
  };
}

describe('Refresh tokens (e2e)', () => {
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
    app.use(cookieParser());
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

  const verifiedUser = async () => {
    const email = uniqueEmail();
    createdEmails.push(email);
    const user = await createVerifiedUser(db, email, PASSWORD);
    return { email, id: user.id };
  };

  /** Signs in and returns the raw cookie values. */
  const signIn = async (email: string, password = PASSWORD) => {
    const res = await http()
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    const cookies = setCookies(res);
    return {
      res,
      cookies,
      accessToken: cookies['access-token'].value,
      refreshToken: cookies['refresh-token'].value,
    };
  };

  const cookieHeader = (tokens: {
    accessToken?: string;
    refreshToken?: string;
  }) => {
    const header: string[] = [];
    if (tokens.accessToken) header.push(`access-token=${tokens.accessToken}`);
    if (tokens.refreshToken)
      header.push(`refresh-token=${tokens.refreshToken}`);
    return header;
  };

  const refresh = (refreshToken?: string) =>
    http().post('/auth/refresh').set('Cookie', cookieHeader({ refreshToken }));

  const rowsOf = (email: string) =>
    db.refreshToken.findMany({
      where: { user: { email } },
      orderBy: { createdAt: 'asc' },
    });

  const expectBothCookiesCleared = (res: {
    headers: Record<string, unknown>;
  }) => {
    const cookies = setCookies(res);
    expectCleared(cookies['access-token']);
    expectCleared(cookies['refresh-token'], REFRESH_PATH);
  };

  describe('POST /auth/login', () => {
    it('sets the access-token cookie: httpOnly, lax, path /, as long as the refresh token', async () => {
      const { email } = await verifiedUser();

      const { cookies } = await signIn(email);

      const cookie = cookies['access-token'];
      expect(hasFlag(cookie, 'HttpOnly')).toBe(true);
      expect(attr(cookie, 'SameSite')?.toLowerCase()).toBe('lax');
      expect(attr(cookie, 'Path')).toBe('/');
      expect(Number(attr(cookie, 'Max-Age'))).toBe(REFRESH_TTL_SECONDS);
    });

    it('sets the refresh-token cookie: httpOnly, lax, only for /api/auth', async () => {
      const { email } = await verifiedUser();

      const { cookies } = await signIn(email);

      const cookie = cookies['refresh-token'];
      expect(cookie.value).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(hasFlag(cookie, 'HttpOnly')).toBe(true);
      expect(attr(cookie, 'SameSite')?.toLowerCase()).toBe('lax');
      expect(attr(cookie, 'Path')).toBe(REFRESH_PATH);
      expect(Number(attr(cookie, 'Max-Age'))).toBe(REFRESH_TTL_SECONDS);
    });

    it('does not mark the cookies Secure outside production', async () => {
      const { email } = await verifiedUser();

      const { cookies } = await signIn(email);

      expect(hasFlag(cookies['access-token'], 'Secure')).toBe(false);
      expect(hasFlag(cookies['refresh-token'], 'Secure')).toBe(false);
    });

    it('signs an access JWT that lives 15 minutes and carries the role', async () => {
      const { email, id } = await verifiedUser();

      const { accessToken } = await signIn(email);

      const payload = decodeJwt(accessToken);
      expect(payload.exp - payload.iat).toBe(ACCESS_TTL_SECONDS);
      expect(payload.id).toBe(id);
      expect(payload.role).toBe('PATIENT');
    });

    it('stores only the hash of the refresh token, one family per sign-in', async () => {
      const { email } = await verifiedUser();

      const first = await signIn(email);
      const second = await signIn(email);

      const rows = await rowsOf(email);
      expect(rows).toHaveLength(2);
      expect(rows.map((r) => r.tokenHash)).toEqual([
        sha256(first.refreshToken),
        sha256(second.refreshToken),
      ]);
      expect(rows[0].familyId).not.toBe(rows[1].familyId);
      expect(JSON.stringify(rows)).not.toContain(first.refreshToken);
    });

    it('does not set a refresh token when the sign-in fails', async () => {
      const { email } = await verifiedUser();

      const res = await http()
        .post('/auth/login')
        .send({ email, password: 'wrong-password' })
        .expect(401);

      expect(setCookies(res)['refresh-token']).toBeUndefined();
      expect(await rowsOf(email)).toHaveLength(0);
    });
  });

  describe('POST /auth/refresh', () => {
    it('answers 200 with an empty body and a new pair of cookies', async () => {
      const { email } = await verifiedUser();
      const first = await signIn(email);

      const res = await refresh(first.refreshToken).expect(200);

      expect(res.text).toBe('');
      const cookies = setCookies(res);
      expect(cookies['refresh-token'].value).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(cookies['refresh-token'].value).not.toBe(first.refreshToken);
      expect(attr(cookies['refresh-token'], 'Path')).toBe(REFRESH_PATH);
      expect(hasFlag(cookies['refresh-token'], 'HttpOnly')).toBe(true);
      expect(Number(attr(cookies['access-token'], 'Max-Age'))).toBe(
        REFRESH_TTL_SECONDS,
      );
      expect(hasFlag(cookies['access-token'], 'HttpOnly')).toBe(true);
    });

    it('works without an access-token cookie (it is the one that expired)', async () => {
      const { email } = await verifiedUser();
      const { refreshToken } = await signIn(email);

      await http()
        .post('/auth/refresh')
        .set('Cookie', [`refresh-token=${refreshToken}`])
        .expect(200);
    });

    it('issues an access token that works, for the same user', async () => {
      const { email, id } = await verifiedUser();
      const { refreshToken } = await signIn(email);

      const res = await refresh(refreshToken).expect(200);
      const { value: accessToken } = setCookies(res)['access-token'];

      const session = await http()
        .get('/auth/session')
        .set('Cookie', cookieHeader({ accessToken }))
        .expect(200);
      expect(session.body.id).toBe(id);
      const payload = decodeJwt(accessToken);
      expect(payload.exp - payload.iat).toBe(ACCESS_TTL_SECONDS);
    });

    it('keeps one family: the old row is used, the new one is in the same family', async () => {
      const { email } = await verifiedUser();
      const { refreshToken } = await signIn(email);

      const res = await refresh(refreshToken).expect(200);

      const rows = await rowsOf(email);
      expect(rows).toHaveLength(2);
      expect(rows[1].familyId).toBe(rows[0].familyId);
      expect(rows[0].usedAt).not.toBeNull();
      expect(rows[1].usedAt).toBeNull();
      expect(rows[1].tokenHash).toBe(
        sha256(setCookies(res)['refresh-token'].value),
      );
    });

    it('can be chained with each new token', async () => {
      const { email } = await verifiedUser();
      let { refreshToken } = await signIn(email);

      for (let i = 0; i < 3; i++) {
        const res = await refresh(refreshToken).expect(200);
        refreshToken = setCookies(res)['refresh-token'].value;
      }

      expect(await rowsOf(email)).toHaveLength(4);
    });

    it('does not accept the old refresh token once it was used', async () => {
      const { email } = await verifiedUser();
      const { refreshToken } = await signIn(email);
      await refresh(refreshToken).expect(200);

      await refresh(refreshToken).expect(401);
    });

    describe('replay of a used token', () => {
      it('answers 401 and stops the newest token of that family', async () => {
        const { email } = await verifiedUser();
        const { refreshToken: stolen } = await signIn(email);
        const rotated = await refresh(stolen).expect(200);
        const newest = setCookies(rotated)['refresh-token'].value;

        await refresh(stolen).expect(401);

        await refresh(newest).expect(401);
      });

      it('leaves the revocation in the database (the 401 does not roll it back)', async () => {
        const { email } = await verifiedUser();
        const { refreshToken: stolen } = await signIn(email);
        await refresh(stolen).expect(200);

        await refresh(stolen).expect(401);

        const rows = await rowsOf(email);
        expect(rows).toHaveLength(2);
        expect(rows.every((r) => r.revokedAt !== null)).toBe(true);
      });

      it('clears both cookies', async () => {
        const { email } = await verifiedUser();
        const { refreshToken: stolen } = await signIn(email);
        await refresh(stolen).expect(200);

        const res = await refresh(stolen).expect(401);

        expectBothCookiesCleared(res);
      });

      it('does not sign out the same user on another device', async () => {
        const { email } = await verifiedUser();
        const phone = await signIn(email);
        const laptop = await signIn(email);
        await refresh(laptop.refreshToken).expect(200);

        await refresh(laptop.refreshToken).expect(401);

        await refresh(phone.refreshToken).expect(200);
      });
    });

    describe('invalid tokens answer 401 and clear both cookies', () => {
      it('without a refresh-token cookie', async () => {
        const res = await http().post('/auth/refresh').expect(401);

        expectBothCookiesCleared(res);
      });

      it('with a garbage token', async () => {
        const res = await refresh('not-a-real-token').expect(401);

        expectBothCookiesCleared(res);
      });

      it('with an expired token', async () => {
        const { email } = await verifiedUser();
        const { refreshToken } = await signIn(email);
        await db.refreshToken.updateMany({
          where: { user: { email } },
          data: { expiresAt: new Date(Date.now() - 1000) },
        });

        const res = await refresh(refreshToken).expect(401);

        expectBothCookiesCleared(res);
      });

      it('with a revoked token', async () => {
        const { email } = await verifiedUser();
        const { refreshToken } = await signIn(email);
        await db.refreshToken.updateMany({
          where: { user: { email } },
          data: { revokedAt: new Date() },
        });

        const res = await refresh(refreshToken).expect(401);

        expectBothCookiesCleared(res);
      });

      it('with the same response body for every kind', async () => {
        const { email } = await verifiedUser();
        const { refreshToken: expired } = await signIn(email);
        await db.refreshToken.updateMany({
          where: { user: { email } },
          data: { expiresAt: new Date(Date.now() - 1000) },
        });

        const bodies = await Promise.all([
          http().post('/auth/refresh'),
          refresh('not-a-real-token'),
          refresh(expired),
        ]);

        const [first, ...rest] = bodies.map((r) => r.body as unknown);
        rest.forEach((body) => expect(body).toEqual(first));
      });

      it('and does not create a new token', async () => {
        const { email } = await verifiedUser();
        await signIn(email);
        const before = await rowsOf(email);

        await refresh('not-a-real-token').expect(401);

        expect(await rowsOf(email)).toHaveLength(before.length);
      });
    });

    it('answers 401 for a deleted user', async () => {
      const { email } = await verifiedUser();
      const { refreshToken } = await signIn(email);
      await db.user.delete({ where: { email } });

      const res = await refresh(refreshToken).expect(401);

      expectBothCookiesCleared(res);
    });

    it('is a public route (no access-token needed) and not a GET', async () => {
      await http().get('/auth/refresh').expect(404);
    });
  });

  describe('POST /auth/logout', () => {
    it('revokes the family of the refresh cookie', async () => {
      const { email } = await verifiedUser();
      const tokens = await signIn(email);

      await http()
        .post('/auth/logout')
        .set('Cookie', cookieHeader(tokens))
        .expect(200);

      const rows = await rowsOf(email);
      expect(rows.every((r) => r.revokedAt !== null)).toBe(true);
      await refresh(tokens.refreshToken).expect(401);
    });

    it('clears both cookies', async () => {
      const { email } = await verifiedUser();
      const tokens = await signIn(email);

      const res = await http()
        .post('/auth/logout')
        .set('Cookie', cookieHeader(tokens))
        .expect(200);

      expectBothCookiesCleared(res);
    });

    it('revokes the whole chain after some refreshes', async () => {
      const { email } = await verifiedUser();
      const first = await signIn(email);
      const rotated = await refresh(first.refreshToken).expect(200);
      const tokens = {
        accessToken: setCookies(rotated)['access-token'].value,
        refreshToken: setCookies(rotated)['refresh-token'].value,
      };

      await http()
        .post('/auth/logout')
        .set('Cookie', cookieHeader(tokens))
        .expect(200);

      const rows = await rowsOf(email);
      expect(rows).toHaveLength(2);
      expect(rows.every((r) => r.revokedAt !== null)).toBe(true);
    });

    it('does not sign out the same user on another device', async () => {
      const { email } = await verifiedUser();
      const phone = await signIn(email);
      const laptop = await signIn(email);

      await http()
        .post('/auth/logout')
        .set('Cookie', cookieHeader(laptop))
        .expect(200);

      await refresh(phone.refreshToken).expect(200);
    });

    it('still works without a refresh-token cookie', async () => {
      const { email } = await verifiedUser();
      const { accessToken } = await signIn(email);

      const res = await http()
        .post('/auth/logout')
        .set('Cookie', cookieHeader({ accessToken }))
        .expect(200);

      expectBothCookiesCleared(res);
    });

    it('still needs a valid access token', async () => {
      const { email } = await verifiedUser();
      const { refreshToken } = await signIn(email);

      await http()
        .post('/auth/logout')
        .set('Cookie', cookieHeader({ refreshToken }))
        .expect(401);

      await refresh(refreshToken).expect(200);
    });
  });

  describe('POST /auth/logout-all', () => {
    const logoutAll = (tokens: {
      accessToken?: string;
      refreshToken?: string;
    }) => http().post('/auth/logout-all').set('Cookie', cookieHeader(tokens));

    it('revokes every session of the user, on every device', async () => {
      const { email } = await verifiedUser();
      const phone = await signIn(email);
      const laptop = await signIn(email);

      await logoutAll(laptop).expect(200);

      await refresh(phone.refreshToken).expect(401);
      await refresh(laptop.refreshToken).expect(401);
      const rows = await rowsOf(email);
      expect(rows).toHaveLength(2);
      expect(rows.every((r) => r.revokedAt !== null)).toBe(true);
    });

    it('revokes sessions that were already rotated', async () => {
      const { email } = await verifiedUser();
      const first = await signIn(email);
      const rotated = await refresh(first.refreshToken).expect(200);
      const current = {
        accessToken: setCookies(rotated)['access-token'].value,
        refreshToken: setCookies(rotated)['refresh-token'].value,
      };

      await logoutAll(current).expect(200);

      await refresh(current.refreshToken).expect(401);
      const rows = await rowsOf(email);
      expect(rows.every((r) => r.revokedAt !== null)).toBe(true);
    });

    it('clears both cookies', async () => {
      const { email } = await verifiedUser();
      const tokens = await signIn(email);

      const res = await logoutAll(tokens).expect(200);

      expectBothCookiesCleared(res);
      expect(res.body).toEqual({});
    });

    it('works with only the access-token cookie', async () => {
      const { email } = await verifiedUser();
      const phone = await signIn(email);
      const { accessToken } = await signIn(email);

      const res = await logoutAll({ accessToken }).expect(200);

      expectBothCookiesCleared(res);
      await refresh(phone.refreshToken).expect(401);
    });

    it('does not touch the sessions of another user', async () => {
      const mine = await verifiedUser();
      const other = await verifiedUser();
      const myTokens = await signIn(mine.email);
      const otherTokens = await signIn(other.email);

      await logoutAll(myTokens).expect(200);

      await refresh(otherTokens.refreshToken).expect(200);
    });

    it('needs a valid access token and revokes nothing without one', async () => {
      const { email } = await verifiedUser();
      const { refreshToken } = await signIn(email);

      await http().post('/auth/logout-all').expect(401);
      await logoutAll({ refreshToken }).expect(401);
      await logoutAll({ accessToken: 'not-a-jwt', refreshToken }).expect(401);

      await refresh(refreshToken).expect(200);
    });

    it('is not a GET', async () => {
      await http().get('/auth/logout-all').expect(404);
    });
  });

  describe('password changes revoke every session', () => {
    const forgot = (email: string) =>
      http().post('/auth/forgot-password').send({ email }).expect(200);

    const resetToken = (email: string) =>
      vi.waitFor(
        () => {
          const mail = fakeMail.sent.findLast(
            (m) => m.to === email && /reset your password/i.test(m.subject),
          );
          const match = (mail?.text ?? '').match(
            /reset-password\?token=([A-Za-z0-9_-]+)/,
          );
          if (!match) throw new Error(`no reset link to ${email}`);
          return match[1];
        },
        { timeout: 2000, interval: 10 },
      );

    it('reset-password: every refresh token of the user stops working', async () => {
      const { email } = await verifiedUser();
      const phone = await signIn(email);
      const laptop = await signIn(email);
      await forgot(email);
      const token = await resetToken(email);

      await http()
        .post('/auth/reset-password')
        .send({ token, password: NEW_PASSWORD })
        .expect(200);

      await refresh(phone.refreshToken).expect(401);
      await refresh(laptop.refreshToken).expect(401);
      const rows = await rowsOf(email);
      expect(rows.every((r) => r.revokedAt !== null)).toBe(true);
    });

    it('reset-password: a rejected password does not revoke anything', async () => {
      const { email } = await verifiedUser();
      const { refreshToken } = await signIn(email);
      await forgot(email);
      const token = await resetToken(email);

      await http()
        .post('/auth/reset-password')
        .send({ token, password: 'short' })
        .expect(400);

      await refresh(refreshToken).expect(200);
    });

    it('reset-password: other users keep their sessions', async () => {
      const mine = await verifiedUser();
      const theirs = await verifiedUser();
      await signIn(mine.email);
      const other = await signIn(theirs.email);
      await forgot(mine.email);
      const token = await resetToken(mine.email);

      await http()
        .post('/auth/reset-password')
        .send({ token, password: NEW_PASSWORD })
        .expect(200);

      await refresh(other.refreshToken).expect(200);
    });

    it('change-password: every refresh token of the user stops working', async () => {
      const { email } = await verifiedUser();
      const phone = await signIn(email);
      const laptop = await signIn(email);

      await http()
        .patch('/user')
        .set('Cookie', cookieHeader({ accessToken: laptop.accessToken }))
        .send({ oldPassword: PASSWORD, newPassword: NEW_PASSWORD })
        .expect(204);

      await refresh(phone.refreshToken).expect(401);
      await refresh(laptop.refreshToken).expect(401);
      const rows = await rowsOf(email);
      expect(rows.every((r) => r.revokedAt !== null)).toBe(true);
    });

    it('change-password: a wrong current password revokes nothing', async () => {
      const { email } = await verifiedUser();
      const tokens = await signIn(email);

      await http()
        .patch('/user')
        .set('Cookie', cookieHeader({ accessToken: tokens.accessToken }))
        .send({ oldPassword: 'wrong-password', newPassword: NEW_PASSWORD })
        .expect(401);

      await refresh(tokens.refreshToken).expect(200);
    });

    it('signing in with the new password gives a working session again', async () => {
      const { email } = await verifiedUser();
      const { accessToken } = await signIn(email);
      await http()
        .patch('/user')
        .set('Cookie', cookieHeader({ accessToken }))
        .send({ oldPassword: PASSWORD, newPassword: NEW_PASSWORD })
        .expect(204);

      const again = await signIn(email, NEW_PASSWORD);

      await refresh(again.refreshToken).expect(200);
    });
  });
});
