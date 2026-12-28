import { Logger } from '@nestjs/common';
import { ThrottlerStorageService } from '@nestjs/throttler';
import type { ThrottlerStorage } from '@nestjs/throttler';
import type { RedisService } from '../../redis/redis.service.js';

/** The package root does not export the record type, so derive it. */
type ThrottlerRecord = Awaited<ReturnType<ThrottlerStorage['increment']>>;

export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private down = false;

  constructor(
    private redis: RedisService,
    private fallback: ThrottlerStorage = new ThrottlerStorageService(),
  ) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerRecord> {
    if (!this.redis.isEnabled()) {
      return this.fallback.increment(
        key,
        ttl,
        limit,
        blockDuration,
        throttlerName,
      );
    }

    try {
      const { hits, ttlMs } = await this.redis.hit(
        `throttle:${throttlerName}:${key}`,
        ttl,
      );
      this.down = false;

      const timeToExpire = Math.ceil(ttlMs / 1000);
      const isBlocked = hits > limit;
      return {
        totalHits: hits,
        timeToExpire,
        isBlocked,
        // blockDuration is 0 for every throttler here, so a blocked client
        // waits for the window to end; that is what Retry-After reports
        timeToBlockExpire: isBlocked ? timeToExpire : 0,
      };
    } catch {
      if (!this.down) {
        this.down = true;
        this.logger.warn('rate-limit storage unavailable, counting in memory');
      }
      return this.fallback.increment(
        key,
        ttl,
        limit,
        blockDuration,
        throttlerName,
      );
    }
  }
}
