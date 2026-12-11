import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { CookieService } from './cookie.service.js';
import { UserModule } from '../user/user.module.js';
import { PasswordModule } from '../password/password.module.js';
import type { Env } from '../config/env.validation.js';
import { EmailVerificationService } from './email-verification.service.js';
import { DbModule } from '../db/db.module.js';
import { MailModule } from '../mail/mail.module.js';
import { PasswordResetService } from './password-reset.service.js';
import { ThrottlerModule } from '@nestjs/throttler';
import { accountTracker } from './account-tracker.js';
import { RefreshTokenService } from './refresh-token.service.js';

const MINUTE = 60_000;

@Module({
  imports: [
    DbModule,
    MailModule,
    PasswordModule,
    UserModule,
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const enabled = config.get('THROTTLE_ENABLED', { infer: true });
        return {
          skipIf: () => !enabled,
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
        signOptions: { expiresIn: '1d' }, // jwt will be valid 1 day
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    CookieService,
    EmailVerificationService,
    PasswordResetService,
    RefreshTokenService,
  ],
})
export class AuthModule {}
