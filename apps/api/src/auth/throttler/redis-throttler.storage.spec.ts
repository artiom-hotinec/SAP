import { vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { ThrottlerStorageService } from '@nestjs/throttler';
import { RedisThrottlerStorage } from './redis-throttler.storage.js';
import type { RedisService } from '../../redis/redis.service.js';

/**
 * Contract of the Redis storage for @nestjs/throttler (written first, TDD).
 *
 * `RedisService.hit(key, ttlMs)` is one atomic step in Redis (INCR, and the
 * expiry set on the first hit); it answers `{ hits, ttlMs }` and, like
 * `mget`, lets Redis errors through. The storage turns that into the record
 * the guard wants. When Redis is off or throws it hands the call to an
 * in-memory storage, so the request is neither rejected nor unlimited, and
 * it logs once per outage window.
 */

const WINDOW = 60_000;
const LIMIT = 3;

function setup(options: { enabled?: boolean } = {}) {
  const redis = {
    isEnabled: vi.fn(() => options.enabled ?? true),
    hit: vi.fn(),
  };
  const fallback = new ThrottlerStorageService();
  const storage = new RedisThrottlerStorage(
    redis as unknown as RedisService,
    fallback,
  );
  return { storage, redis, fallback };
}

const increment = (
  storage: RedisThrottlerStorage,
  key = '198.18.0.1',
  name = 'default',
) => storage.increment(key, WINDOW, LIMIT, 0, name);

describe('RedisThrottlerStorage', () => {
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('with Redis', () => {
    it('counts one hit under a key with the throttler name and the tracker', async () => {
      const { storage, redis } = setup();
      redis.hit.mockResolvedValue({ hits: 1, ttlMs: WINDOW });

      await increment(storage, '198.18.0.1', 'account');

      expect(redis.hit).toHaveBeenCalledWith(
        'throttle:account:198.18.0.1',
        WINDOW,
      );
    });

    it('answers the hits, the seconds left (rounded up) and not blocked', async () => {
      const { storage, redis } = setup();
      redis.hit.mockResolvedValue({ hits: 2, ttlMs: 41_200 });

      const record = await increment(storage);

      expect(record).toEqual({
        totalHits: 2,
        timeToExpire: 42,
        isBlocked: false,
        timeToBlockExpire: 0,
      });
    });

    it('allows the hit that reaches the limit', async () => {
      const { storage, redis } = setup();
      redis.hit.mockResolvedValue({ hits: LIMIT, ttlMs: WINDOW });

      expect((await increment(storage)).isBlocked).toBe(false);
    });

    it('blocks past the limit and tells Retry-After the seconds left in the window', async () => {
      const { storage, redis } = setup();
      redis.hit.mockResolvedValue({ hits: LIMIT + 1, ttlMs: 30_000 });

      const record = await increment(storage);

      expect(record.isBlocked).toBe(true);
      expect(record.timeToBlockExpire).toBe(30);
    });

    it('never touches the in-memory storage', async () => {
      const { storage, redis, fallback } = setup();
      redis.hit.mockResolvedValue({ hits: 1, ttlMs: WINDOW });
      const spy = vi.spyOn(fallback, 'increment');

      await increment(storage);

      expect(spy).not.toHaveBeenCalled();
    });
  });

  describe('fallback to memory', () => {
    it('counts in memory when Redis is off, and still blocks past the limit', async () => {
      const { storage, redis } = setup({ enabled: false });

      const records = [];
      for (let i = 0; i < LIMIT + 1; i++)
        records.push(await increment(storage));

      expect(redis.hit).not.toHaveBeenCalled();
      expect(records.map((r) => r.totalHits)).toEqual([1, 2, 3, 4]);
      expect(records.map((r) => r.isBlocked)).toEqual([
        false,
        false,
        false,
        true,
      ]);
    });

    it('counts in memory when Redis throws, and the request is not rejected', async () => {
      const { storage, redis } = setup();
      redis.hit.mockRejectedValue(new Error('Connection is closed.'));

      const first = await increment(storage);
      const second = await increment(storage);

      expect(first.totalHits).toBe(1);
      expect(second.totalHits).toBe(2);
      expect(second.isBlocked).toBe(false);
    });

    it('blocks past the limit while Redis keeps throwing (not unlimited)', async () => {
      const { storage, redis } = setup();
      redis.hit.mockRejectedValue(new Error('Connection is closed.'));

      let last;
      for (let i = 0; i < LIMIT + 1; i++) last = await increment(storage);

      expect(last?.isBlocked).toBe(true);
    });

    it('keeps separate memory counters per key', async () => {
      const { storage, redis } = setup();
      redis.hit.mockRejectedValue(new Error('down'));

      await increment(storage, 'a');
      await increment(storage, 'a');
      const other = await increment(storage, 'b');

      expect(other.totalHits).toBe(1);
    });

    it('logs once for a whole outage, not once per request', async () => {
      const { storage, redis } = setup();
      redis.hit.mockRejectedValue(new Error('down'));

      await increment(storage);
      await increment(storage);
      await increment(storage);

      expect(warn).toHaveBeenCalledTimes(1);
    });

    it('logs again after Redis came back and went down once more', async () => {
      const { storage, redis } = setup();
      redis.hit.mockRejectedValueOnce(new Error('down'));
      await increment(storage);
      redis.hit.mockResolvedValueOnce({ hits: 1, ttlMs: WINDOW });
      await increment(storage);
      redis.hit.mockRejectedValueOnce(new Error('down again'));
      await increment(storage);

      expect(warn).toHaveBeenCalledTimes(2);
    });

    it('goes back to Redis as soon as it answers again', async () => {
      const { storage, redis } = setup();
      redis.hit.mockRejectedValueOnce(new Error('down'));
      await increment(storage);
      redis.hit.mockResolvedValueOnce({ hits: 7, ttlMs: WINDOW });

      const record = await increment(storage);

      expect(record.totalHits).toBe(7);
    });

    it('does not log when Redis is simply not configured', async () => {
      const { storage } = setup({ enabled: false });

      await increment(storage);

      expect(warn).not.toHaveBeenCalled();
    });
  });
});
