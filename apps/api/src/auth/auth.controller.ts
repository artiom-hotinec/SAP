import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CookieService } from './cookie.service.js';
import { AuthService } from './auth.service.js';
import {
  ConfirmEmailBodyDto,
  ForgotPasswordBodyDto,
  GetSessionInfoDto,
  ResendConfirmationBodyDto,
  ResetPasswordBodyDto,
  SignInBodyDto,
  SignUpBodyDto,
  SignUpResponseDto,
} from './dto.js';
import { SessionInfo } from './session-info.decorator.js';
import { AuthGuard } from './auth.guard.js';
import { AuthThrottlerGuard } from './auth-throttler.guard.js';
import { SkipThrottle, Throttle } from '@nestjs/throttler';

const MINUTE = 60_000;

const TooManyRequests = () =>
  ApiTooManyRequestsResponse({
    description: 'Rate limit exceeded. Retry-After header = seconds to wait.',
    schema: {
      type: 'object',
      properties: { type: { type: 'string', example: 'too-many-requests' } },
    },
  });

@Controller('auth')
@UseGuards(AuthThrottlerGuard)
@SkipThrottle({ account: true })
export class AuthController {
  constructor(
    private authService: AuthService,
    private cookieService: CookieService,
  ) {}

  @Post('register')
  @Throttle({ default: { limit: 5, ttl: MINUTE } })
  @TooManyRequests()
  @ApiCreatedResponse({ type: SignUpResponseDto })
  signUp(@Body() body: SignUpBodyDto): Promise<SignUpResponseDto> {
    return this.authService.signUp(body.email, body.password);
  }

  @Post('login')
  @Throttle({ default: { limit: 5, ttl: MINUTE } })
  @TooManyRequests()
  @SkipThrottle({ account: false }) // email bucket back on for login only
  @ApiOkResponse()
  @HttpCode(HttpStatus.OK)
  async signIn(
    @Body() body: SignInBodyDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { accessToken } = await this.authService.signIn(
      body.email,
      body.password,
    );

    this.cookieService.setToken(res, accessToken);
  }

  @Post('logout')
  @SkipThrottle() // = { default: true }; account is already skipped by the class
  @ApiOkResponse()
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard)
  signOut(@Res({ passthrough: true }) res: Response) {
    this.cookieService.removeToken(res);
  }

  @Get('session')
  @SkipThrottle()
  @ApiOkResponse({
    type: GetSessionInfoDto,
  })
  @UseGuards(AuthGuard)
  getSessionInfo(@SessionInfo() session: GetSessionInfoDto) {
    return session;
  }

  @Post('confirm-email')
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  @TooManyRequests()
  @ApiOkResponse()
  @HttpCode(HttpStatus.OK)
  confirmEmail(@Body() body: ConfirmEmailBodyDto) {
    return this.authService.confirmEmail(body.token);
  }

  @Post('resend-confirmation')
  @Throttle({ default: { limit: 3, ttl: MINUTE } })
  @TooManyRequests()
  @ApiOkResponse()
  @HttpCode(HttpStatus.OK)
  resendConfirmationEmail(@Body() body: ResendConfirmationBodyDto) {
    return this.authService.resendConfirmationEmail(body.email);
  }

  @Post('forgot-password')
  @Throttle({ default: { limit: 3, ttl: MINUTE } })
  @TooManyRequests()
  @ApiOkResponse()
  @HttpCode(HttpStatus.OK)
  requestPasswordReset(@Body() body: ForgotPasswordBodyDto) {
    return this.authService.requestPasswordReset(body.email);
  }

  @Post('reset-password')
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  @TooManyRequests()
  @ApiOkResponse()
  @HttpCode(HttpStatus.OK)
  resetPassword(@Body() body: ResetPasswordBodyDto) {
    return this.authService.resetPassword(body.token, body.password);
  }
}
