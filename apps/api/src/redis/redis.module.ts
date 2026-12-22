import { Global, Module } from '@nestjs/common';
import { RedisService } from './redis.service.js';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation.js';

@Global()
@Module({
  providers: [
    {
      provide: RedisService,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        new RedisService(config),
    },
  ],
  exports: [RedisService],
})
export class RedisModule {}
