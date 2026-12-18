import { Module } from '@nestjs/common';
import { TwoFactorService } from './two-factor.service.js';
import { DbModule } from '../db/db.module.js';
import { ReauthService } from './reauth.service.js';
import { PasswordModule } from '../password/password.module.js';
import { TwoFactorController } from './two-factor.controller.js';
import { MailModule } from '../mail/mail.module.js';
import { TwoFactorNotifier } from './two-factor.notifier.js';
import { RefreshTokenModule } from '../refresh-token/refresh-token.module.js';

@Module({
  imports: [DbModule, PasswordModule, MailModule, RefreshTokenModule],
  providers: [TwoFactorService, ReauthService, TwoFactorNotifier],
  exports: [TwoFactorService, TwoFactorNotifier],
  controllers: [TwoFactorController],
})
export class TwoFactorModule {}
