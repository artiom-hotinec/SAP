import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { AuthThrottlerGuard } from '../auth/guards/auth-throttler.guard.js';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiOkResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { SessionInfo } from '../auth/decorators/session-info.decorator.js';
import {
  DisableBodyDto,
  EnableBodyDto,
  RecoveryCodesResponseDto,
  RegenerateBodyDto,
  SetupBodyDto,
  SetupResponseDto,
} from './dto.js';
import { GetSessionInfoDto } from '../auth/dto.js';
import { TwoFactorService } from './two-factor.service.js';
import { ReauthService } from './reauth.service.js';
import { TooManyRequests } from '../common/too-many-requests.decorator.js';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { TwoFactorNotifier } from './two-factor.notifier.js';
import type { Request } from 'express';
import { RefreshTokenService } from '../refresh-token/refresh-token.service.js';

const MINUTE = 60_000;

@Controller('auth/2fa')
@UseGuards(AuthGuard, AuthThrottlerGuard)
@SkipThrottle({ default: true, account: true })
export class TwoFactorController {
  constructor(
    private twoFactorService: TwoFactorService,
    private reauthService: ReauthService,
    private notifier: TwoFactorNotifier,
    private refreshTokens: RefreshTokenService,
  ) {}

  @Post('setup')
  @HttpCode(200)
  @ApiOkResponse({
    type: SetupResponseDto,
  })
  @ApiUnauthorizedResponse()
  @ApiConflictResponse()
  @TooManyRequests()
  @Throttle({ user: { limit: 5, ttl: MINUTE } })
  async setup(
    @SessionInfo() session: GetSessionInfoDto,
    @Body() body: SetupBodyDto,
  ) {
    await this.reauthService.assertPassword(session.id, body.password);
    const { uri, secret, qrDataUrl } = await this.twoFactorService.beginSetup(
      session.id,
    );

    return { otpauthUri: uri, secret, qrDataUrl };
  }

  @Post('enable')
  @HttpCode(200)
  @ApiOkResponse({ type: RecoveryCodesResponseDto })
  @ApiBadRequestResponse()
  @ApiUnauthorizedResponse()
  @TooManyRequests()
  @Throttle({ user: { limit: 5, ttl: MINUTE } })
  async enable(
    @SessionInfo() session: GetSessionInfoDto,
    @Body() body: EnableBodyDto,
  ) {
    const recoveryCodes = await this.twoFactorService.confirm(
      session.id,
      body.code,
    );
    if (!recoveryCodes) {
      throw new BadRequestException({ type: 'invalid-code' });
    }

    await this.notifier.enabled(session.email);

    return { recoveryCodes };
  }

  @Post('disable')
  @HttpCode(200)
  @ApiOkResponse()
  @ApiUnauthorizedResponse()
  @TooManyRequests()
  @Throttle({ user: { limit: 5, ttl: MINUTE } })
  async disable(
    @SessionInfo() session: GetSessionInfoDto,
    @Body() body: DisableBodyDto,
    @Req() req: Request,
  ) {
    await this.reauthService.assertPassword(session.id, body.password);
    if (!(await this.twoFactorService.verifyCode(session.id, body.code))) {
      throw new UnauthorizedException({ type: 'invalid-2fa-code' });
    }

    await this.twoFactorService.disable(session.id);
    await this.refreshTokens.revokeOthers(
      session.id,
      req.cookies['refresh-token'],
    );
    await this.notifier.disabled(session.email);
  }

  @Post('recovery-codes')
  @HttpCode(200)
  @ApiUnauthorizedResponse()
  @ApiOkResponse({ type: RecoveryCodesResponseDto })
  @TooManyRequests()
  @Throttle({ user: { limit: 5, ttl: MINUTE } })
  async recoveryCodes(
    @SessionInfo() session: GetSessionInfoDto,
    @Body() body: RegenerateBodyDto,
    @Req() req: Request,
  ) {
    await this.reauthService.assertPassword(session.id, body.password);
    // TOTP only: a recovery code is rejected here without being consumed
    if (
      !/^\d{6}$/.test(body.code) ||
      !(await this.twoFactorService.verifyCode(session.id, body.code))
    ) {
      throw new UnauthorizedException({ type: 'invalid-2fa-code' });
    }

    await this.refreshTokens.revokeOthers(
      session.id,
      req.cookies['refresh-token'],
    );

    return {
      recoveryCodes: await this.twoFactorService.regenerateRecoveryCodes(
        session.id,
      ),
    };
  }
}
