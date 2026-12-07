import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UserService } from '../user/user.service.js';
import { PasswordService } from '../password/password.service.js';
import {
  EmailVerificationService,
  RESEND_COOLDOWN_MS,
} from './email-verification.service.js';
import { MailSendError, MailService } from '../mail/mail.service.js';
import { ConfigService } from '@nestjs/config';
import { Env } from '../config/env.validation.js';
import { confirmEmailTemplate } from '../mail/templates/confirm-email.js';

@Injectable()
export class AuthService {
  constructor(
    private userService: UserService,
    private passwordService: PasswordService,
    private jwtService: JwtService,
    private configService: ConfigService<Env, true>,
    private emailVerificationService: EmailVerificationService,
    private mailService: MailService,
  ) {}

  private buildConfirmationLink(token: string) {
    const base = this.configService
      .get('WEB_URL', { infer: true })
      .replace(/\/+$/, '');
    return `${base}/confirm-email?token=${token}`;
  }

  private async sendConfirmationEmail(user: { id: string; email: string }) {
    const rawToken = await this.emailVerificationService.issue(user.id);

    const verificationUrl = this.buildConfirmationLink(rawToken);

    try {
      await this.mailService.send({
        to: user.email,
        ...confirmEmailTemplate(verificationUrl),
      });
    } catch (error) {
      if (!(error instanceof MailSendError)) throw error;
    }
  }

  async signUp(email: string, password: string) {
    const user = await this.userService.findByEmail(email);

    if (password.length < 8) {
      throw new BadRequestException({ type: 'password-too-short' });
    }

    if (typeof password !== 'string') {
      throw new BadRequestException({ type: 'password-not-a-string' });
    }

    if (user) {
      throw new ConflictException({ type: 'email-exists' });
    }

    const salt = this.passwordService.getSalt();
    const hash = this.passwordService.getHash(password, salt);

    const newUser = await this.userService.create(email, hash, salt);
    await this.sendConfirmationEmail(newUser);

    return { email: newUser.email };
  }

  async signIn(email: string, password: string) {
    const user = await this.userService.findByEmail(email);

    if (typeof password !== 'string') {
      throw new BadRequestException({ type: 'password-not-a-string' });
    }

    if (!user) {
      throw new UnauthorizedException();
    }

    const hash = this.passwordService.getHash(password, user.salt);

    if (hash !== user.passwordHash) {
      throw new UnauthorizedException();
    }

    if (!user.emailVerifiedAt) {
      throw new ForbiddenException({ type: 'email-not-verified' });
    }

    const accessToken = await this.jwtService.signAsync({
      id: user.id,
      email: user.email,
    });

    return { accessToken };
  }

  confirmEmail(token: string) {
    return this.emailVerificationService.consume(token);
  }

  async resendConfirmationEmail(email: string) {
    const user = await this.userService.findByEmail(email);

    // Unknown or already confirmed: do nothing, respond like on success.
    if (!user || user.emailVerifiedAt) return;

    const lastIssuedAt = await this.emailVerificationService.lastIssuedAt(
      user.id,
    );
    if (
      lastIssuedAt &&
      Date.now() - lastIssuedAt.getTime() < RESEND_COOLDOWN_MS
    ) {
      return;
    }

    await this.sendConfirmationEmail(user);
  }
}
