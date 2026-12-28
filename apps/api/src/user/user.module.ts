import { Module } from '@nestjs/common';
import { UserService } from './user.service.js';
import { DbModule } from '../db/db.module.js';
import { UserController } from './user.controller.js';
import { PasswordModule } from '../password/password.module.js';
import { RefreshTokenModule } from '../refresh-token/refresh-token.module.js';
import { TwoFactorModule } from '../two-factor/two-factor.module.js';
import { AccessTokenDenylistModule } from '../access-token-denylist/access-token-denylist.module.js';

@Module({
  imports: [
    DbModule,
    PasswordModule,
    RefreshTokenModule,
    TwoFactorModule,
    AccessTokenDenylistModule,
  ],
  providers: [UserService],
  exports: [UserService],
  controllers: [UserController],
})
export class UserModule {}
