import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation.js';
import type { DbService } from '../db/db.service.js';
import { RedisService } from '../redis/redis.service.js';
import { StatisticsService } from './statistics.service.js';

const URL = 'redis://localhost:6379';
const KEY = 'sap:stats:global';

const counts = { patients: 12, facilities: 3, providers: 7, devices: 20 };

const createConfig = (values: Partial<Record<keyof Env, unknown>>) =>
  ({
    get: (key: keyof Env) => values[key],
  }) as unknown as ConfigService<Env, true>;

const createDb = () => ({
  patient: { count: vi.fn().mockResolvedValue(counts.patients) },
  provider: { count: vi.fn().mockResolvedValue(counts.providers) },
  facility: { count: vi.fn().mockResolvedValue(counts.facilities) },
  device: { count: vi.fn().mockResolvedValue(counts.devices) },
});

const createClient = () => ({
  get: vi.fn().mockResolvedValue(null),
  set: vi.fn().mockResolvedValue('OK'),
  del: vi.fn(),
  quit: vi.fn().mockResolvedValue('OK'),
  mget: vi.fn(),
  eval: vi.fn(),
});

const createService = (
  db: ReturnType<typeof createDb>,
  client?: ReturnType<typeof createClient>,
  ttl = 60,
) => {
  const redis = client
    ? new RedisService(
        createConfig({ REDIS_URL: URL, REDIS_KEY_PREFIX: 'sap:' }),
        client,
      )
    : new RedisService(createConfig({ REDIS_KEY_PREFIX: 'sap:' }));

  return new StatisticsService(
    db as unknown as DbService,
    redis,
    createConfig({ STATS_CACHE_TTL_SECONDS: ttl }),
  );
};

const expectNoCounts = (db: ReturnType<typeof createDb>) => {
  expect(db.patient.count).not.toHaveBeenCalled();
  expect(db.provider.count).not.toHaveBeenCalled();
  expect(db.facility.count).not.toHaveBeenCalled();
  expect(db.device.count).not.toHaveBeenCalled();
};

const expectCountedOnce = (db: ReturnType<typeof createDb>) => {
  expect(db.patient.count).toHaveBeenCalledTimes(1);
  expect(db.provider.count).toHaveBeenCalledTimes(1);
  expect(db.facility.count).toHaveBeenCalledTimes(1);
  expect(db.device.count).toHaveBeenCalledTimes(1);
};

describe('StatisticsService', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('cache hit', () => {
    it('returns the cached value and skips the four counts', async () => {
      const db = createDb();
      const client = createClient();
      client.get.mockResolvedValue(
        JSON.stringify({
          patients: 1,
          facilities: 2,
          providers: 3,
          devices: 4,
        }),
      );

      const result = await createService(db, client).getStatisticsByUserId();

      expect(result).toEqual({
        patients: 1,
        facilities: 2,
        providers: 3,
        devices: 4,
      });
      expect(client.get).toHaveBeenCalledWith(KEY);
      expectNoCounts(db);
      expect(client.set).not.toHaveBeenCalled();
    });
  });

  describe('cache miss', () => {
    it('queries the database and stores the result with a TTL', async () => {
      const db = createDb();
      const client = createClient();

      const result = await createService(db, client).getStatisticsByUserId();

      expect(result).toEqual(counts);
      expectCountedOnce(db);
      expect(client.set).toHaveBeenCalledTimes(1);
      expect(client.set).toHaveBeenCalledWith(
        KEY,
        JSON.stringify(counts),
        'EX',
        expect.any(Number),
      );
    });

    it('returns the same JSON on a miss and on the following hit', async () => {
      const db = createDb();
      const client = createClient();
      const service = createService(db, client);

      const miss = await service.getStatisticsByUserId();
      client.get.mockResolvedValue(client.set.mock.calls[0][1]);
      const hit = await service.getStatisticsByUserId();

      expect(JSON.stringify(hit)).toBe(JSON.stringify(miss));
      expectCountedOnce(db);
    });
  });

  describe('Redis disabled (no REDIS_URL)', () => {
    it('returns the right data from the database every time', async () => {
      const db = createDb();
      const service = createService(db);

      await expect(service.getStatisticsByUserId()).resolves.toEqual(counts);
      await expect(service.getStatisticsByUserId()).resolves.toEqual(counts);
      expect(db.patient.count).toHaveBeenCalledTimes(2);
    });
  });

  describe('Redis failures', () => {
    it('falls back to the database when the read throws', async () => {
      const db = createDb();
      const client = createClient();
      client.get.mockRejectedValue(new Error('connection lost'));

      const result = await createService(db, client).getStatisticsByUserId();

      expect(result).toEqual(counts);
      expectCountedOnce(db);
    });

    it('still returns the data when the write throws', async () => {
      const db = createDb();
      const client = createClient();
      client.set.mockRejectedValue(new Error('connection lost'));

      const result = await createService(db, client).getStatisticsByUserId();

      expect(result).toEqual(counts);
      expectCountedOnce(db);
    });

    it('ignores a cached value that is not valid JSON', async () => {
      const db = createDb();
      const client = createClient();
      client.get.mockResolvedValue('{not json');

      const result = await createService(db, client).getStatisticsByUserId();

      expect(result).toEqual(counts);
      expectCountedOnce(db);
    });
  });

  describe('STATS_CACHE_TTL_SECONDS', () => {
    it('stores the value with the configured TTL', async () => {
      const db = createDb();
      const client = createClient();

      await createService(db, client, 30).getStatisticsByUserId();

      expect(client.set).toHaveBeenCalledWith(
        KEY,
        expect.any(String),
        'EX',
        30,
      );
    });

    it('skips Redis entirely when the TTL is 0', async () => {
      const db = createDb();
      const client = createClient();

      await createService(db, client, 0).getStatisticsByUserId();

      expect(client.get).not.toHaveBeenCalled();
      expect(client.set).not.toHaveBeenCalled();
      expectCountedOnce(db);
    });
  });
});
