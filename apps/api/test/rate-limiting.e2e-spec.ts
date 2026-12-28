import { Test } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Redis } from 'ioredis';
import request from 'supertest';
import { vi } from 'vitest';
import { FakeMailService } from './helpers/fake-mail.js';
import { createVerifiedUser } from './helpers/verified-user.js';
import { waitForRedis } from './helpers/redis-ready.js';
import { configureApp } from '../src/common/configure-app.js';
import type { DbService } from '../src/db/db.service.js';

/**
 * E2E contract for rate limiting on the auth routes (written first, TDD).
 *
 * The seven public auth routes (`register`, `login`, `confirm-email`,
 * `resend-confirmation`, `forgot-password`, `reset-password`, `refresh`) each have their
 * own per-IP bucket (60 s window). Past the limit the API answers
 *   429 { type: 'too-many-requests' } with a `Retry-After` header.
 * `GET /auth/session`, `POST /auth/logout` and every other controller are
 * never throttled. With THROTTLE_ENABLED=false nothing is limited.
 *
 * Login also has an account bucket: attempts for the same email count together
 * whatever the client address, so a distributed attack on one account is
 * slowed too. The email is normalized (trimmed, lower-cased) for the bucket.
 *
 * The spec does not hard-code the limits. It sends requests until the first
 * 429 and checks what happens around it, so tuning a limit does not break it.
 *
 * Each test uses its own client address (`X-Forwarded-For`, which the app
 * trusts here because TRUST_PROXY_HOPS=1) and its own emails, so buckets never
 * leak between tests. The window reset moves `Date` forward instead of waiting.
 *
 * ConfigModule validates when `app.module.js` is imported, so the env is set
 * first and the module graph is loaded fresh for each app (`vi.resetModules`).
 */

const PASSWORD = 'Str0ngPassw0rd!';
/** More requests than any auth limit; "never throttled" checks send this many. */
const MANY = 40;

type Route = {
  name: string;
  path: string;
  body: (email: string) => Record<string, unknown>;
};

const ROUTES: Route[] = [
  {
    name: 'register',
    path: '/auth/register',
    body: (email) => ({ email, password: PASSWORD }),
  },
  {
    name: 'login',
    path: '/auth/login',
    body: (email) => ({ email, password: PASSWORD }),
  },
  {
    name: 'confirm-email',
    path: '/auth/confirm-email',
    body: () => ({ token: 'not-a-real-token' }),
  },
  {
    name: 'resend-confirmation',
    path: '/auth/resend-confirmation',
    body: (email) => ({ email }),
  },
  {
    name: 'forgot-password',
    path: '/auth/forgot-password',
    body: (email) => ({ email }),
  },
  {
    name: 'reset-password',
    path: '/auth/reset-password',
    body: () => ({ token: 'not-a-real-token', password: PASSWORD }),
  },
  // No cookie: answers 401 until the limit, then 429. Refresh tokens are
  // covered in refresh-token.e2e-spec.ts.
  {
    name: 'refresh',
    path: '/auth/refresh',
    body: () => ({}),
  },
];

/**
 * Set RATE_LIMIT_REDIS_URL to run every case below against the Redis storage
 * (own key prefix, removed afterwards); unset, the in-memory storage is used.
 */
const REDIS_URL = process.env.RATE_LIMIT_REDIS_URL;
const REDIS_PREFIX = `sap-test-rl-${Date.now()}:`;

const ENV_KEYS = [
  'REDIS_URL',
  'REDIS_KEY_PREFIX',
  'THROTTLE_ENABLED',
  'THROTTLE_LIMIT_MULTIPLIER',
  'TRUST_PROXY_HOPS',
] as const;
const savedEnv = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]]),
);

let counter = 0;
let ipCounter = 0;
const uniqueEmail = (prefix = 'throttle') =>
  `${prefix}.${Date.now()}.${counter++}@example.com`;
/**
 * A client address no other request has used (198.18.0.0/15 is reserved for
 * benchmarking, never a real host). About 64,000 addresses before it repeats.
 */
const uniqueIp = () => {
  const n = ipCounter++;
  return `198.18.${Math.floor(n / 250) % 256}.${(n % 250) + 1}`;
};

async function createApp(env: { THROTTLE_ENABLED: 'true' | 'false' }) {
  process.env.THROTTLE_ENABLED = env.THROTTLE_ENABLED;
  process.env.THROTTLE_LIMIT_MULTIPLIER = '1';
  process.env.TRUST_PROXY_HOPS = '1';
  if (REDIS_URL) {
    process.env.REDIS_URL = REDIS_URL;
    process.env.REDIS_KEY_PREFIX = REDIS_PREFIX;
  }
  vi.resetModules();

  const { AppModule } = await import('../src/app.module.js');
  const { MailService } = await import('../src/mail/mail.service.js');
  const { DbService } = await import('../src/db/db.service.js');

  const fakeMail = new FakeMailService();
  const moduleFixture = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(MailService)
    .useValue(fakeMail)
    .compile();

  const app = moduleFixture.createNestApplication<NestExpressApplication>();
  configureApp(app);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
  await app.init();
  if (REDIS_URL) await waitForRedis(app);

  return { app, db: app.get<DbService>(DbService) };
}

afterAll(async () => {
  if (!REDIS_URL) return;
  const redis = new Redis(REDIS_URL);
  const keys = await redis.keys(`${REDIS_PREFIX}*`);
  if (keys.length) await redis.del(keys);
  await redis.quit();
});

describe('Rate limiting on the auth routes (e2e)', () => {
  describe('with throttling enabled', () => {
    let app: NestExpressApplication;
    let db: DbService;
    const createdEmails: string[] = [];

    const post = (path: string, ip: string, body: object) =>
      request(app.getHttpServer())
        .post(path)
        .set('X-Forwarded-For', ip)
        .send(body);
    const get = (path: string, ip: string) =>
      request(app.getHttpServer()).get(path).set('X-Forwarded-For', ip);

    /** Posts to a route with a fresh email each time (register users are tracked for cleanup). */
    const hit = (route: Route, ip: string) => {
      const email = uniqueEmail(route.name);
      createdEmails.push(email);
      return post(route.path, ip, route.body(email));
    };

    /** Hits the route until the first 429; returns that response and how many requests were not throttled. */
    const hitUntilThrottled = async (route: Route, ip: string) => {
      for (let allowed = 0; allowed < MANY; allowed++) {
        const res = await hit(route, ip);
        if (res.status === 429) return { res, allowed };
      }
      throw new Error(`${route.name} was never throttled in ${MANY} requests`);
    };

    beforeAll(async () => {
      ({ app, db } = await createApp({ THROTTLE_ENABLED: 'true' }));
    });

    afterAll(async () => {
      vi.useRealTimers();
      await db.user.deleteMany({ where: { email: { in: createdEmails } } });
      await app.close();
      for (const key of ENV_KEYS) {
        if (savedEnv[key] === undefined) delete process.env[key];
        else process.env[key] = savedEnv[key];
      }
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    const login = ROUTES.find((r) => r.name === 'login')!;

    it('answers the request after the limit with 429, Retry-After and the too-many-requests type', async () => {
      const ip = uniqueIp();

      const { res, allowed } = await hitUntilThrottled(login, ip);

      expect(allowed).toBeGreaterThanOrEqual(1);
      expect(res.status).toBe(429);
      expect(res.body).toMatchObject({ type: 'too-many-requests' });
      const retryAfter = Number(res.headers['retry-after']);
      expect(Number.isInteger(retryAfter)).toBe(true);
      expect(retryAfter).toBeGreaterThanOrEqual(1);
      expect(retryAfter).toBeLessThanOrEqual(60);
    });

    it('keeps answering 429 for the same client while the window is open', async () => {
      const ip = uniqueIp();
      await hitUntilThrottled(login, ip);

      for (let i = 0; i < 3; i++) {
        const res = await hit(login, ip);
        expect(res.status).toBe(429);
      }
    });

    it('does not let a throttled request reach the handler (no 401/400 body)', async () => {
      const ip = uniqueIp();
      await hitUntilThrottled(login, ip);

      const res = await post('/auth/login', ip, { not: 'valid' });

      expect(res.status).toBe(429);
    });

    it('limits one client without affecting another', async () => {
      const throttledIp = uniqueIp();
      const otherIp = uniqueIp();
      await hitUntilThrottled(login, throttledIp);

      const res = await hit(login, otherIp);

      expect(res.status).not.toBe(429);
    });

    it.each(ROUTES.map((route) => [route.name, route] as const))(
      'throttles %s after its limit',
      async (_name, route) => {
        const { res, allowed } = await hitUntilThrottled(route, uniqueIp());

        expect(allowed).toBeGreaterThanOrEqual(1);
        expect(res.body).toMatchObject({ type: 'too-many-requests' });
        expect(res.headers['retry-after']).toBeDefined();
      },
    );

    it.each(
      ROUTES.filter((route) => route.name !== 'login').map(
        (route) => [route.name, route] as const,
      ),
    )(
      'keeps %s open after login is exhausted (each route has its own bucket)',
      async (_name, route) => {
        const ip = uniqueIp();
        await hitUntilThrottled(login, ip);

        const res = await hit(route, ip);

        expect(res.status).not.toBe(429);
      },
    );

    it('keeps login open after refresh is exhausted (own bucket, no account bucket)', async () => {
      const ip = uniqueIp();
      const refresh = ROUTES.find((r) => r.name === 'refresh')!;
      await hitUntilThrottled(refresh, ip);

      const res = await hit(login, ip);

      expect(res.status).not.toBe(429);
    });

    it('never throttles GET /auth/session', async () => {
      const ip = uniqueIp();

      for (let i = 0; i < MANY; i++) {
        const res = await get('/auth/session', ip);
        expect(res.status).not.toBe(429);
      }
    });

    it('never throttles POST /auth/logout', async () => {
      const ip = uniqueIp();

      for (let i = 0; i < MANY; i++) {
        const res = await post('/auth/logout', ip, {});
        expect(res.status).not.toBe(429);
      }
    });

    it('never throttles other controllers (GET /statistics)', async () => {
      const ip = uniqueIp();

      for (let i = 0; i < MANY; i++) {
        const res = await get('/statistics', ip);
        expect(res.status).not.toBe(429);
      }
    });

    // Windows move with a fake clock; Redis expires keys on its own clock,
    // so with Redis the expiry is covered by the TTL test in
    // rate-limiting-redis.e2e-spec.ts.
    it.skipIf(!!REDIS_URL)(
      'lets the client in again once the window has passed',
      async () => {
        const ip = uniqueIp();
        await hitUntilThrottled(login, ip);
        expect((await hit(login, ip)).status).toBe(429);

        // Only `Date` is faked, so sockets and timers keep working.
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(Date.now() + 61_000);

        const res = await hit(login, ip);

        expect(res.status).not.toBe(429);
      },
    );

    it('does not reset the window early', async () => {
      const ip = uniqueIp();
      await hitUntilThrottled(login, ip);

      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(Date.now() + 5_000);

      const res = await hit(login, ip);

      expect(res.status).toBe(429);
    });

    describe('account bucket (login, per email)', () => {
      /** One login attempt for the email from a client address no other request has used. */
      const attempt = (email: string) =>
        post('/auth/login', uniqueIp(), { email, password: 'wrong-password' });

      /** Attempts the email from a new address each time until the first 429. */
      const attemptUntilThrottled = async (email: string) => {
        for (let allowed = 0; allowed < MANY; allowed++) {
          const res = await attempt(email);
          if (res.status === 429) return { res, allowed };
        }
        throw new Error(`${email} was never throttled in ${MANY} attempts`);
      };

      it('throttles the same email from different addresses', async () => {
        const email = uniqueEmail('account');

        const { res, allowed } = await attemptUntilThrottled(email);

        // Every request came from a fresh address, so only the email bucket can have tripped.
        expect(allowed).toBeGreaterThanOrEqual(1);
        expect(res.status).toBe(429);
        expect(res.body).toMatchObject({ type: 'too-many-requests' });
        const retryAfter = Number(res.headers['retry-after']);
        expect(retryAfter).toBeGreaterThanOrEqual(1);
        expect(retryAfter).toBeLessThanOrEqual(15 * 60);
      });

      it('keeps answering 429 for that email from yet another address', async () => {
        const email = uniqueEmail('account');
        await attemptUntilThrottled(email);

        expect((await attempt(email)).status).toBe(429);
      });

      it('does not affect other emails', async () => {
        await attemptUntilThrottled(uniqueEmail('account'));

        const res = await attempt(uniqueEmail('account'));

        expect(res.status).not.toBe(429);
      });

      it('does not give a fresh bucket for another case or surrounding spaces', async () => {
        const email = `Account.${Date.now()}.${counter++}@Example.com`;
        await attemptUntilThrottled(email);

        expect((await attempt(email.toLowerCase())).status).toBe(429);
        expect((await attempt(email.toUpperCase())).status).toBe(429);
        expect((await attempt(`  ${email.toLowerCase()} `)).status).toBe(429);
      });

      it('limits an unknown email exactly like a known one', async () => {
        const knownEmail = uniqueEmail('known');
        createdEmails.push(knownEmail);
        await createVerifiedUser(db, knownEmail, PASSWORD);
        const unknownEmail = uniqueEmail('unknown');

        const known = await attemptUntilThrottled(knownEmail);
        const unknown = await attemptUntilThrottled(unknownEmail);

        expect(unknown.allowed).toBe(known.allowed);
        expect(unknown.res.status).toBe(known.res.status);
        expect(unknown.res.body).toEqual(known.res.body);
      });

      it('counts failed attempts and right passwords alike', async () => {
        const email = uniqueEmail('mixed');
        createdEmails.push(email);
        await createVerifiedUser(db, email, PASSWORD);
        const { allowed } = await attemptUntilThrottled(uniqueEmail('probe'));

        for (let i = 0; i < allowed; i++) {
          const res = await post('/auth/login', uniqueIp(), {
            email,
            password: i % 2 === 0 ? PASSWORD : 'wrong-password',
          });
          expect(res.status).not.toBe(429);
        }

        const res = await post('/auth/login', uniqueIp(), {
          email,
          password: PASSWORD,
        });
        expect(res.status).toBe(429);
      });

      it('leaves the other auth routes open for that email', async () => {
        const email = uniqueEmail('account');
        await attemptUntilThrottled(email);

        const forgot = await post('/auth/forgot-password', uniqueIp(), {
          email,
        });
        const resend = await post('/auth/resend-confirmation', uniqueIp(), {
          email,
        });

        expect(forgot.status).not.toBe(429);
        expect(resend.status).not.toBe(429);
      });

      it('falls back to the client address when the body has no usable email', async () => {
        for (const body of [{}, { email: 42 }, { email: null }]) {
          const res = await post('/auth/login', uniqueIp(), body);

          // Rejected by validation, not by a crash in the throttler.
          expect(res.status).toBe(400);
        }
      });

      it.skipIf(!!REDIS_URL)(
        'still blocks after 5 minutes, then lets the email in after 15',
        async () => {
          const email = uniqueEmail('account');
          await attemptUntilThrottled(email);

          vi.useFakeTimers({ toFake: ['Date'] });
          vi.setSystemTime(Date.now() + 5 * 60_000);
          expect((await attempt(email)).status).toBe(429);

          vi.setSystemTime(Date.now() + 11 * 60_000);
          expect((await attempt(email)).status).not.toBe(429);
        },
      );
    });
  });

  describe('with THROTTLE_ENABLED=false', () => {
    let app: NestExpressApplication;
    let db: DbService;

    beforeAll(async () => {
      ({ app, db } = await createApp({ THROTTLE_ENABLED: 'false' }));
    });

    afterAll(async () => {
      await app.close();
      for (const key of ENV_KEYS) {
        if (savedEnv[key] === undefined) delete process.env[key];
        else process.env[key] = savedEnv[key];
      }
    });

    it.each(
      ROUTES.filter((route) => route.name !== 'register').map(
        (route) => [route.name, route] as const,
      ),
    )('never throttles %s', async (_name, route) => {
      const ip = uniqueIp();

      for (let i = 0; i < MANY; i++) {
        const res = await request(app.getHttpServer())
          .post(route.path)
          .set('X-Forwarded-For', ip)
          .send(route.body(uniqueEmail(route.name)));
        expect(res.status).not.toBe(429);
      }
    });

    it('never throttles register either', async () => {
      const ip = uniqueIp();
      const emails: string[] = [];

      try {
        for (let i = 0; i < MANY; i++) {
          const email = uniqueEmail('register');
          emails.push(email);
          const res = await request(app.getHttpServer())
            .post('/auth/register')
            .set('X-Forwarded-For', ip)
            .send({ email, password: PASSWORD });
          expect(res.status).toBe(201);
        }
      } finally {
        await db.user.deleteMany({ where: { email: { in: emails } } });
      }
    });
  });
});
