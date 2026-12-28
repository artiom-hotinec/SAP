import { Global, Module } from '@nestjs/common';
import { AccessTokenDenylistService } from './access-token-denylist.service.js';

@Global()
@Module({
  providers: [AccessTokenDenylistService],
  exports: [AccessTokenDenylistService],
})
export class AccessTokenDenylistModule {}
