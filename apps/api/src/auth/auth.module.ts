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

@Module({
  imports: [
    PasswordModule,
    UserModule,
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
  providers: [AuthService, CookieService, EmailVerificationService],
})
export class AuthModule {}
