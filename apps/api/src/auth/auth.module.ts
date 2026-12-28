import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { CookieService } from './cookies/cookie.service.js';
import { UserModule } from '../user/user.module.js';
import { PasswordModule } from '../password/password.module.js';
import type { Env } from '../config/env.validation.js';
import { EmailVerificationService } from './tokens/email-verification.service.js';
import { DbModule } from '../db/db.module.js';
import { MailModule } from '../mail/mail.module.js';
import { PasswordResetService } from './tokens/password-reset.service.js';
import { ThrottlerModule } from '@nestjs/throttler';
import { accountTracker } from './guards/account-tracker.js';
import { RefreshTokenModule } from '../refresh-token/refresh-token.module.js';
import { userTracker } from './guards/user-tracker.js';
import { TwoFactorModule } from '../two-factor/two-factor.module.js';
import { RedisService } from '../redis/redis.service.js';
import { RedisThrottlerStorage } from './throttler/redis-throttler.storage.js';
import { AccessTokenDenylistModule } from '../access-token-denylist/access-token-denylist.module.js';

const MINUTE = 60_000;

@Module({
  imports: [
    DbModule,
    MailModule,
    PasswordModule,
    UserModule,
    TwoFactorModule,
    RefreshTokenModule,
    AccessTokenDenylistModule,
    ThrottlerModule.forRootAsync({
      inject: [ConfigService, RedisService],
      useFactory: (config: ConfigService<Env, true>, redis: RedisService) => {
        const enabled = config.get('THROTTLE_ENABLED', { infer: true });
        return {
          skipIf: () => !enabled,
          // shared counters when Redis is configured; without it the
          // default in-memory storage stays
          storage: redis.isEnabled()
            ? new RedisThrottlerStorage(redis)
            : undefined,
          throttlers: [
            // per client address; every public route overrides the limit with @Throttle
            { name: 'default', ttl: MINUTE, limit: 10 },
            // per email; only login uses it (skipped everywhere else in the controller)
            {
              name: 'account',
              ttl: 15 * MINUTE,
              limit: 10,
              getTracker: accountTracker,
            },
            { name: 'user', ttl: MINUTE, limit: 5, getTracker: userTracker },
          ],
        };
      },
    }),
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        // secret: process.env.JWT_SECRET,
        // secret: resolve(__dirname, '../../../../.env'),
        secret: config.get('JWT_SECRET', { infer: true }),
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    CookieService,
    EmailVerificationService,
    PasswordResetService,
  ],
  // exports: [AccessTokenDenylistService],
})
export class AuthModule {}
