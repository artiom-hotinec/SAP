import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { CookieService } from './cookies/cookie.service.js';
import { AuthService } from './auth.service.js';
import {
  ConfirmEmailBodyDto,
  ForgotPasswordBodyDto,
  GetSessionInfoDto,
  ResendConfirmationBodyDto,
  ResetPasswordBodyDto,
  SignInBodyDto,
  TwoFactorLoginBodyDto,
  SignInResponseDto,
  SignUpBodyDto,
  SignUpResponseDto,
} from './dto.js';
import { SessionInfo } from './decorators/session-info.decorator.js';
import { AuthGuard } from './guards/auth.guard.js';
import { AuthThrottlerGuard } from './guards/auth-throttler.guard.js';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { readCookie } from './cookies/read-cookie.js';
import { TooManyRequests } from '../common/too-many-requests.decorator.js';

const MINUTE = 60_000;

@Controller('auth')
@UseGuards(AuthThrottlerGuard)
@SkipThrottle({ account: true, user: true })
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
  @ApiOkResponse({ type: SignInResponseDto })
  @ApiForbiddenResponse()
  @HttpCode(HttpStatus.OK)
  async signIn(
    @Body() body: SignInBodyDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SignInResponseDto> {
    const result = await this.authService.signIn(body.email, body.password);

    if (result.twoFactorRequired) {
      // password was right, the second factor is still missing: no session yet
      this.cookieService.setChallenge(res, result.challenge);
      return { twoFactorRequired: true };
    }

    const { accessToken, refreshToken } = result;
    this.cookieService.setSession(res, { accessToken, refreshToken });
    return { twoFactorRequired: false };
  }

  @Post('2fa/login')
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  @TooManyRequests()
  @ApiOkResponse({ type: SignInResponseDto })
  @ApiUnauthorizedResponse({
    description:
      'No valid challenge (plain 401) or wrong code ({ type: "invalid-2fa-code" })',
  })
  @HttpCode(HttpStatus.OK)
  async completeTwoFactorLogin(
    @Req() req: Request,
    @Body() body: TwoFactorLoginBodyDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SignInResponseDto> {
    const challenge = readCookie(req, CookieService.challengeKey);
    if (!challenge) {
      throw new UnauthorizedException();
    }

    const { accessToken, refreshToken } =
      await this.authService.completeTwoFactorLogin(challenge, body.code);

    this.cookieService.clearChallenge(res);
    this.cookieService.setSession(res, { accessToken, refreshToken });
    return { twoFactorRequired: false };
  }

  @Post('logout')
  @SkipThrottle() // = { default: true }; account is already skipped by the class
  @ApiOkResponse()
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard)
  async signOut(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @SessionInfo() session: GetSessionInfoDto,
  ) {
    await this.authService.signOut(
      session.sid,
      readCookie(req, CookieService.refreshKey),
    );
    this.cookieService.clearSession(res);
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

  @Post('refresh')
  @Throttle({ default: { limit: 30, ttl: MINUTE } })
  @TooManyRequests()
  @ApiOkResponse()
  @ApiUnauthorizedResponse()
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    try {
      const raw = readCookie(req, CookieService.refreshKey);
      if (!raw) throw new UnauthorizedException();
      const tokens = await this.authService.refresh(raw);
      this.cookieService.setSession(res, tokens);
    } catch (e) {
      // keep a 2FA challenge in progress: the user has no session at that point
      this.cookieService.clearSession(res, { keepChallenge: true });
      throw e;
    }
  }

  @Post('logout-all')
  @SkipThrottle()
  @ApiOkResponse()
  @ApiUnauthorizedResponse()
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard)
  async signOutAll(
    @SessionInfo() session: GetSessionInfoDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.authService.signOutAll(session.id);
    this.cookieService.clearSession(res);
  }
}
