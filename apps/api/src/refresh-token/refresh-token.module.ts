import { Module } from '@nestjs/common';
import { RefreshTokenService } from './refresh-token.service.js';
import { DbModule } from '../db/db.module.js';

@Module({
  imports: [DbModule],
  providers: [RefreshTokenService],
  exports: [RefreshTokenService],
})
export class RefreshTokenModule {}
