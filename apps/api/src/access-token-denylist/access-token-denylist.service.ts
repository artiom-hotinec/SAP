import { Injectable } from '@nestjs/common';
import { RedisService } from '../redis/redis.service.js';
import { ConfigService } from '@nestjs/config';
import { Env } from '../config/env.validation.js';

@Injectable()
export class AccessTokenDenylistService {
  constructor(
    private redis: RedisService,
    private config: ConfigService<Env, true>,
  ) {}

  private sidKey(id: string) {
    return 'deny:sid:' + id;
  }

  private userKey(id: string) {
    return 'deny:user:' + id;
  }

  private ttlSeconds() {
    return this.config.get('ACCESS_TOKEN_TTL_MINUTES', { infer: true }) * 60;
  }

  async revokeSession(familyId: string) {
    await this.redis.set(this.sidKey(familyId), '1', this.ttlSeconds());
  }

  async revokeUser(userId: string) {
    await this.redis.set(
      this.userKey(userId),
      String(Math.floor(Date.now() / 1000)),
      this.ttlSeconds(),
    );
  }

  async isRevoked(token: {
    sid?: string;
    userId: string;
    iat: number;
  }): Promise<boolean> {
    if (!this.redis.isEnabled()) return false;

    const keys = token.sid
      ? [this.sidKey(token.sid), this.userKey(token.userId)]
      : [this.userKey(token.userId)];

    const values = await this.redis.mget(keys);

    const sidDenied = token.sid !== undefined && values[0] !== null;
    if (sidDenied) return true;

    const raw = values[values.length - 1];
    const marker = raw === null ? Number.NaN : Number(raw);
    return Number.isFinite(marker) && token.iat <= marker;
  }
}
