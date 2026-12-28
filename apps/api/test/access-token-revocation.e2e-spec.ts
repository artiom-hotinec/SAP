import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { Redis } from 'ioredis';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { PasswordResetService } from '../src/auth/tokens/password-reset.service.js';
import { DbService } from '../src/db/db.service.js';
import { MailService } from '../src/mail/mail.service.js';
import { FakeMailService } from './helpers/fake-mail.js';
import { createVerifiedUser } from './helpers/verified-user.js';

/**
 * E2E contract for the access-token denylist (needs a running Redis,
 * `docker compose up -d redis`).
 *
 * The guarded route used throughout is GET /auth/session.
 * - POST /auth/logout: the access cookie of that session gets 401 at once,
 *   another session (family) of the same user keeps working.
 * - POST /auth/logout-all, POST /auth/reset-password and PATCH /user
 *   (change password): every access cookie issued before gets 401.
 * - A new sign-in works afterwards; POST /auth/refresh still issues a working
 *   token, and that token belongs to the same session (it dies with it).
 *
 * `iat` has 1 s resolution and a token issued in the same second as a user
 * revocation is rejected once (plan decision 7), so specs that sign in right
 * after a user revocation wait out the second first.
 *
 * The spec uses its own key prefix and removes every key and user it made.
 */

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const PREFIX = `sap-test-${Date.now()}:`;
// ConfigModule validates when app.module.js is imported, so set the env first.
process.env.REDIS_URL = REDIS_URL;
process.env.REDIS_KEY_PREFIX = PREFIX;
const { AppModule } = await import('../src/app.module.js');

const PASSWORD = 'Str0ngPassw0rd!';
const NEW_PASSWORD = 'An0therPassw0rd!';
const ACCESS_TTL_SECONDS = 15 * 60;
/** One second plus a margin, so the next `iat` is later than the marker. */
const NEXT_SECOND_MS = 1100;

let counter = 0;
const uniqueEmail = () => `revoke.${Date.now()}.${counter++}@example.com`;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Tokens = { accessToken: string; refreshToken: string };

describe('Access-token revocation (e2e)', () => {
  let app: INestApplication<App>;
  let db: DbService;
  let redis: Redis;
  const createdEmails: string[] = [];
  const http = () => request(app.getHttpServer());

  const clearKeys = async () => {
    const keys = await redis.keys(`${PREFIX}*`);
    if (keys.length) await redis.del(...keys);
  };

  beforeAll(async () => {
    redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 1 });
    await redis.ping().catch(() => {
      throw new Error(`Redis is not reachable at ${REDIS_URL}`);
    });

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MailService)
      .useValue(new FakeMailService())
      .compile();
    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    await app.init();
    db = app.get(DbService);
  });

  beforeEach(clearKeys);

  afterAll(async () => {
    try {
      await clearKeys();
      await db.user.deleteMany({ where: { email: { in: createdEmails } } });
    } finally {
      await app.close();
      redis.disconnect();
    }
  });

  const verifiedUser = async () => {
    const email = uniqueEmail();
    createdEmails.push(email);
    const user = await createVerifiedUser(db, email, PASSWORD);
    return { email, id: user.id };
  };

  /** Signs in and returns the raw values of both cookies. */
  const signIn = async (
    email: string,
    password = PASSWORD,
  ): Promise<Tokens> => {
    const res = await http()
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    return tokensFrom(res.headers['set-cookie']);
  };

  const tokensFrom = (setCookie: unknown): Tokens => {
    const cookies = ([] as string[]).concat(setCookie as string[]);
    const valueOf = (name: string) =>
      cookies
        .find((c) => c.startsWith(`${name}=`))!
        .split(';')[0]
        .slice(name.length + 1);
    return {
      accessToken: valueOf('access-token'),
      refreshToken: valueOf('refresh-token'),
    };
  };

  const cookieHeader = (tokens: Partial<Tokens>) => {
    const header: string[] = [];
    if (tokens.accessToken) header.push(`access-token=${tokens.accessToken}`);
    if (tokens.refreshToken)
      header.push(`refresh-token=${tokens.refreshToken}`);
    return header;
  };

  /** The guarded route: 200 with a live session, 401 once revoked. */
  const session = (tokens: Partial<Tokens>) =>
    http().get('/auth/session').set('Cookie', cookieHeader(tokens));

  const logout = (tokens: Tokens) =>
    http().post('/auth/logout').set('Cookie', cookieHeader(tokens));

  const logoutAll = (tokens: Tokens) =>
    http().post('/auth/logout-all').set('Cookie', cookieHeader(tokens));

  const refresh = (tokens: Tokens) =>
    http()
      .post('/auth/refresh')
      .set('Cookie', cookieHeader({ refreshToken: tokens.refreshToken }));

  const keysOf = (pattern: string) => redis.keys(`${PREFIX}${pattern}`);

  describe('POST /auth/logout', () => {
    it('answers 401 to the old access cookie of that session', async () => {
      const { email } = await verifiedUser();
      const tokens = await signIn(email);
      await session(tokens).expect(200);

      await logout(tokens).expect(200);

      await session(tokens).expect(401);
    });

    it('keeps a second session of the same user working', async () => {
      const { email } = await verifiedUser();
      const first = await signIn(email);
      const second = await signIn(email);

      await logout(first).expect(200);

      await session(first).expect(401);
      await session(second).expect(200);
    });

    it('stores one session key that expires with the access token', async () => {
      const { email } = await verifiedUser();
      const tokens = await signIn(email);

      await logout(tokens).expect(200);

      const keys = await keysOf('deny:sid:*');
      expect(keys).toHaveLength(1);
      const ttl = await redis.ttl(keys[0]);
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(ACCESS_TTL_SECONDS);
    });

    it('lets the same user sign in again', async () => {
      const { email } = await verifiedUser();
      const tokens = await signIn(email);
      await logout(tokens).expect(200);

      const again = await signIn(email);

      await session(again).expect(200);
    });
  });

  describe('POST /auth/logout-all', () => {
    it('answers 401 to the access cookies of every session', async () => {
      const { email } = await verifiedUser();
      const first = await signIn(email);
      const second = await signIn(email);

      await logoutAll(first).expect(200);

      await session(first).expect(401);
      await session(second).expect(401);
    });

    it('stores a user marker that expires with the access token', async () => {
      const { email, id } = await verifiedUser();
      const tokens = await signIn(email);

      await logoutAll(tokens).expect(200);

      const key = `${PREFIX}deny:user:${id}`;
      expect(Number(await redis.get(key))).toBeGreaterThan(0);
      const ttl = await redis.ttl(key);
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(ACCESS_TTL_SECONDS);
    });

    it('does not touch the sessions of another user', async () => {
      const { email } = await verifiedUser();
      const other = await verifiedUser();
      const tokens = await signIn(email);
      const otherTokens = await signIn(other.email);

      await logoutAll(tokens).expect(200);

      await session(otherTokens).expect(200);
    });

    it('lets the user sign in again once the second has passed', async () => {
      const { email } = await verifiedUser();
      const tokens = await signIn(email);
      await logoutAll(tokens).expect(200);
      await sleep(NEXT_SECOND_MS);

      const again = await signIn(email);

      await session(again).expect(200);
    });
  });

  describe('POST /auth/reset-password', () => {
    it('answers 401 to the access cookies issued before, and a new sign-in works', async () => {
      const { email, id } = await verifiedUser();
      const first = await signIn(email);
      const second = await signIn(email);
      const token = await app.get(PasswordResetService).issue(id);

      await http()
        .post('/auth/reset-password')
        .send({ token, password: NEW_PASSWORD })
        .expect(200);

      await session(first).expect(401);
      await session(second).expect(401);
      await sleep(NEXT_SECOND_MS);
      const again = await signIn(email, NEW_PASSWORD);
      await session(again).expect(200);
    });

    it('revokes nothing when the reset token is invalid', async () => {
      const { email } = await verifiedUser();
      const tokens = await signIn(email);

      await http()
        .post('/auth/reset-password')
        .send({ token: 'not-a-real-token', password: NEW_PASSWORD })
        .expect(400);

      await session(tokens).expect(200);
      expect(await keysOf('deny:*')).toHaveLength(0);
    });
  });

  describe('PATCH /user (change password)', () => {
    it('answers 401 to the access cookies issued before, and a new sign-in works', async () => {
      const { email } = await verifiedUser();
      const first = await signIn(email);
      const second = await signIn(email);

      await http()
        .patch('/user')
        .set('Cookie', cookieHeader(first))
        .send({ oldPassword: PASSWORD, newPassword: NEW_PASSWORD })
        .expect(204);

      await session(first).expect(401);
      await session(second).expect(401);
      await sleep(NEXT_SECOND_MS);
      const again = await signIn(email, NEW_PASSWORD);
      await session(again).expect(200);
    });

    it('revokes nothing when the old password is wrong', async () => {
      const { email } = await verifiedUser();
      const tokens = await signIn(email);

      await http()
        .patch('/user')
        .set('Cookie', cookieHeader(tokens))
        .send({ oldPassword: 'wrong', newPassword: NEW_PASSWORD })
        .expect(401);

      await session(tokens).expect(200);
      expect(await keysOf('deny:*')).toHaveLength(0);
    });
  });

  describe('POST /auth/refresh', () => {
    it('issues a working access token from the new refresh cookie', async () => {
      const { email } = await verifiedUser();
      const tokens = await signIn(email);

      const res = await refresh(tokens).expect(200);

      const renewed = tokensFrom(res.headers['set-cookie']);
      await session(renewed).expect(200);
    });

    it('issues a working token to the other session after one logs out', async () => {
      const { email } = await verifiedUser();
      const first = await signIn(email);
      const second = await signIn(email);
      await logout(first).expect(200);

      const res = await refresh(second).expect(200);

      await session(tokensFrom(res.headers['set-cookie'])).expect(200);
    });

    it('issues a token of the same session, so logging out kills it too', async () => {
      const { email } = await verifiedUser();
      const tokens = await signIn(email);
      const renewed = tokensFrom(
        (await refresh(tokens).expect(200)).headers['set-cookie'],
      );
      await session(renewed).expect(200);

      await logout(renewed).expect(200);

      await session(renewed).expect(401);
    });

    it('answers 401 after logout-all, so the web client lands on sign-in', async () => {
      const { email } = await verifiedUser();
      const tokens = await signIn(email);
      await logoutAll(tokens).expect(200);

      await refresh(tokens).expect(401);
      await session(tokens).expect(401);
    });
  });
});
