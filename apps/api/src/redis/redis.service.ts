import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { Env } from '../config/env.validation.js';
import { HIT_SCRIPT } from './hit.script.js';

export type RedisClient = Pick<
  Redis,
  'get' | 'set' | 'del' | 'quit' | 'mget' | 'eval'
>;

const RETRY_STEP_MS = 200;
const RETRY_CAP_MS = 5000;

@Injectable()
export class RedisService {
  private readonly logger = new Logger(RedisService.name);
  private readonly prefix: string;
  private readonly client?: RedisClient;
  private readonly redis?: Redis;
  private outage = false;

  constructor(
    private config: ConfigService<Env, true>,
    private redisClient?: RedisClient,
  ) {
    const url = config.get('REDIS_URL', { infer: true });
    this.prefix = config.get('REDIS_KEY_PREFIX', { infer: true });

    if (!url) return;

    if (redisClient) {
      this.client = redisClient;
    } else {
      this.redis = this.createClient(url);
      this.client = this.redis;
    }
  }

  private createClient(url: string): Redis {
    const redis = new Redis(url, {
      lazyConnect: true,
      enableOfflineQueue: false,
      retryStrategy: (attempt) =>
        Math.min(attempt * RETRY_STEP_MS, RETRY_CAP_MS),
    });

    redis.on('error', (error: Error) => {
      if (this.outage) return; // log once per outage
      this.outage = true;
      this.logger.warn(`Redis unavailable: ${error.name}`);
    });

    redis.on('ready', () => {
      if (this.outage) this.logger.log('Redis is back');
      this.outage = false;
    });

    return redis;
  }

  private key(name: string) {
    return this.prefix + name;
  }

  private async safely<T>(command: () => Promise<T>, fallback: T): Promise<T> {
    if (!this.client) {
      return fallback;
    }

    try {
      return await command();
    } catch (error) {
      this.logger.warn(`Redis command failed: ${(error as Error).name}`);
      return fallback;
    }
  }

  isEnabled() {
    return this.client !== undefined;
  }

  async cached<T>(
    key: string,
    ttlSeconds: number,
    loader: () => Promise<T>,
  ): Promise<T> {
    if (!this.isEnabled() || ttlSeconds <= 0) return loader();

    const hit = await this.get(key);
    if (hit !== null) {
      try {
        return JSON.parse(hit) as T;
      } catch {
        this.logger.warn('Redis cached value is not valid JSON, reloading');
      }
    }

    const value = await loader();
    await this.set(key, JSON.stringify(value), ttlSeconds);
    return value;
  }

  get(key: string): Promise<string | null> {
    return this.safely(() => this.client!.get(this.key(key)), null);
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    await this.safely(
      () =>
        ttlSeconds !== undefined
          ? this.client!.set(this.key(key), value, 'EX', ttlSeconds)
          : this.client!.set(this.key(key), value),
      undefined,
    );
  }

  async del(key: string) {
    await this.safely(() => this.client!.del(this.key(key)), undefined);
  }

  onModuleInit() {
    if (!this.isEnabled()) {
      if (process.env.NODE_ENV === 'production') {
        this.logger.warn(
          'REDIS_URL is not set: caching and the token denylist are disabled',
        );
      }
      return;
    }

    void this.redis?.connect().catch(() => {});
  }

  async onModuleDestroy() {
    try {
      await this.client?.quit();
    } catch {
      this.redis?.disconnect();
    }
  }

  async mget(keys: string[]): Promise<(string | null)[]> {
    if (!this.client || keys.length === 0) {
      return keys.map(() => null);
    }

    // Unlike get/set, errors are not swallowed here: the caller (the guard)
    // decides to fail open and logs the outage once.
    return this.client.mget(keys.map((key) => this.key(key)));
  }

  async hit(key: string, ttlMs: number) {
    if (!this.client) throw new Error('Redis is not configured');
    const [hits, ttl] = (await this.client.eval(
      HIT_SCRIPT,
      1,
      this.key(key),
      ttlMs,
    )) as [number, number];
    return { hits, ttlMs: ttl };
  }
}
