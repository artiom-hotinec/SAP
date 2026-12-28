import { Test } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Redis } from 'ioredis';
import request from 'supertest';
import { vi } from 'vitest';
import { FakeMailService } from './helpers/fake-mail.js';
import { waitForRedis } from './helpers/redis-ready.js';
import { configureApp } from '../src/common/configure-app.js';

/**
 * E2E contract for the Redis storage of the rate limits (needs a running
 * Redis, `docker compose up -d redis`; written first, TDD).
 *
 * - The counters live in Redis: a second app built after the first one was
 *   closed (a restart) still answers 429 inside the window.
 * - Two apps alive at once share one counter: the requests split between them
 *   reach the limit after the same number of requests as one app alone.
 * - Keys carry REDIS_KEY_PREFIX and expire with their window.
 * - With a Redis that cannot be reached the limits still work from memory:
 *   not rejected at once, not unlimited.
 *
 * `rate-limiting.e2e-spec.ts` holds the limits and the 429 shape; run it with
 * RATE_LIMIT_REDIS_URL set to repeat it against this storage.
 *
 * The spec uses its own key prefix, its own client addresses, and removes
 * every key it created.
 */

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const PREFIX = `sap-test-${Date.now()}:`;
/** More requests than any auth limit. */
const MANY = 40;
const MINUTE = 60_000;

const ENV_KEYS = [
  'THROTTLE_ENABLED',
  'THROTTLE_LIMIT_MULTIPLIER',
  'TRUST_PROXY_HOPS',
  'REDIS_URL',
  'REDIS_KEY_PREFIX',
] as const;
const savedEnv = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]]),
);

let ipCounter = 0;
const uniqueIp = () => {
  const n = ipCounter++;
  return `198.19.${Math.floor(n / 250) % 256}.${(n % 250) + 1}`;
};
let mailCounter = 0;
const uniqueEmail = () =>
  `throttle-redis.${Date.now()}.${mailCounter++}@example.com`;

async function createApp(redisUrl: string) {
  process.env.THROTTLE_ENABLED = 'true';
  process.env.THROTTLE_LIMIT_MULTIPLIER = '1';
  process.env.TRUST_PROXY_HOPS = '1';
  process.env.REDIS_URL = redisUrl;
  process.env.REDIS_KEY_PREFIX = PREFIX;
  vi.resetModules();

  const { AppModule } = await import('../src/app.module.js');
  const { MailService } = await import('../src/mail/mail.service.js');

  const moduleFixture = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(MailService)
    .useValue(new FakeMailService())
    .compile();

  const app = moduleFixture.createNestApplication<NestExpressApplication>();
  configureApp(app);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
  await app.init();
  if (redisUrl === REDIS_URL) await waitForRedis(app); // not for the dead one
  return app;
}

/** A login for an address that does not exist: 401 until the limit, then 429. */
const login = (app: NestExpressApplication, ip: string) =>
  request(app.getHttpServer())
    .post('/auth/login')
    .set('X-Forwarded-For', ip)
    .send({ email: uniqueEmail(), password: 'Str0ngPassw0rd!' });

/** Sends logins, alternating between the apps, until the first 429; returns how many got through. */
async function allowedBeforeThrottle(
  apps: NestExpressApplication[],
  ip: string,
) {
  for (let allowed = 0; allowed < MANY; allowed++) {
    const res = await login(apps[allowed % apps.length], ip);
    if (res.status === 429) return allowed;
  }
  throw new Error(`never throttled in ${MANY} requests`);
}

describe('Rate limit storage in Redis (e2e)', () => {
  let redis: Redis;
  let apps: NestExpressApplication[] = [];

  const open = async (url = REDIS_URL) => {
    const app = await createApp(url);
    apps.push(app);
    return app;
  };
  const close = async (app: NestExpressApplication) => {
    await app.close();
    apps = apps.filter((a) => a !== app);
  };

  beforeAll(() => {
    redis = new Redis(REDIS_URL);
  });

  afterEach(async () => {
    for (const app of apps) await app.close();
    apps = [];
    const keys = await redis.keys(`${PREFIX}*`);
    if (keys.length) await redis.del(keys);
  });

  afterAll(async () => {
    await redis.quit();
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
  });

  it('keeps answering 429 after the app was closed and built again', async () => {
    const ip = uniqueIp();
    const first = await open();
    await allowedBeforeThrottle([first], ip);
    await close(first);

    const restarted = await open();

    const res = await login(restarted, ip);
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ type: 'too-many-requests' });
    expect(Number(res.headers['retry-after'])).toBeGreaterThanOrEqual(1);
  });

  it('shares one counter between two apps alive at the same time', async () => {
    const alone = await open();
    const limit = await allowedBeforeThrottle([alone], uniqueIp());
    await close(alone);

    const a = await open();
    const b = await open();
    const shared = await allowedBeforeThrottle([a, b], uniqueIp());

    expect(shared).toBe(limit);
  });

  it('does not let another client address use up the counter', async () => {
    const app = await open();
    await allowedBeforeThrottle([app], uniqueIp());

    const res = await login(app, uniqueIp());

    expect(res.status).toBe(401);
  });

  it('writes keys with the prefix that expire with their window', async () => {
    const app = await open();
    const ip = uniqueIp();
    await login(app, ip).expect(401);

    const keys = await redis.keys(`${PREFIX}*`);
    expect(keys.length).toBeGreaterThanOrEqual(1);
    for (const key of keys) {
      const ttl = await redis.pttl(key);
      expect(ttl).toBeGreaterThan(0); // never a key without an expiry
      expect(ttl).toBeLessThanOrEqual(15 * MINUTE); // the longest window (account bucket)
    }
    // the guard hashes the tracker, so no key holds the client address
    expect(keys.some((k) => k.includes(ip))).toBe(false);
    const bucket = keys.filter((k) =>
      k.startsWith(`${PREFIX}throttle:default:`),
    );
    expect(bucket).toHaveLength(1);
    expect(await redis.pttl(bucket[0])).toBeLessThanOrEqual(MINUTE);
  });

  describe('when Redis cannot be reached', () => {
    const DEAD_REDIS = 'redis://127.0.0.1:1';

    it('does not reject the first requests', async () => {
      const app = await open(DEAD_REDIS);

      const res = await login(app, uniqueIp());

      expect(res.status).toBe(401);
    });

    it('still limits from memory, so it is not unlimited', async () => {
      const app = await open(DEAD_REDIS);

      const allowed = await allowedBeforeThrottle([app], uniqueIp());

      expect(allowed).toBeGreaterThanOrEqual(1);
    });
  });
});
