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
import { ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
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

@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    private cookieService: CookieService,
  ) {}

  @Post('register')
  @ApiCreatedResponse({ type: SignUpResponseDto })
  signUp(@Body() body: SignUpBodyDto): Promise<SignUpResponseDto> {
    return this.authService.signUp(body.email, body.password);
  }

  @Post('login')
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
  @ApiOkResponse()
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard)
  signOut(@Res({ passthrough: true }) res: Response) {
    this.cookieService.removeToken(res);
  }

  @Get('session')
  @ApiOkResponse({
    type: GetSessionInfoDto,
  })
  @UseGuards(AuthGuard)
  getSessionInfo(@SessionInfo() session: GetSessionInfoDto) {
    return session;
  }

  @Post('confirm-email')
  @ApiOkResponse()
  @HttpCode(HttpStatus.OK)
  confirmEmail(@Body() body: ConfirmEmailBodyDto) {
    return this.authService.confirmEmail(body.token);
  }

  @Post('resend-confirmation')
  @ApiOkResponse()
  @HttpCode(HttpStatus.OK)
  resendConfirmationEmail(@Body() body: ResendConfirmationBodyDto) {
    return this.authService.resendConfirmationEmail(body.email);
  }

  @Post('forgot-password')
  @ApiOkResponse()
  @HttpCode(HttpStatus.OK)
  requestPasswordReset(@Body() body: ForgotPasswordBodyDto) {
    return this.authService.requestPasswordReset(body.email);
  }

  @Post('reset-password')
  @ApiOkResponse()
  @HttpCode(HttpStatus.OK)
  resetPassword(@Body() body: ResetPasswordBodyDto) {
    return this.authService.resetPassword(body.token, body.password);
  }
}
