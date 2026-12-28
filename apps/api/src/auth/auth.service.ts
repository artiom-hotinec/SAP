import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UserService } from '../user/user.service.js';
import { PasswordService } from '../password/password.service.js';
import {
  EmailVerificationService,
  RESEND_COOLDOWN_MS,
} from './tokens/email-verification.service.js';
import { MailSendError, MailService } from '../mail/mail.service.js';
import { ConfigService } from '@nestjs/config';
import { Env } from '../config/env.validation.js';
import { confirmEmailTemplate } from '../mail/templates/confirm-email.js';
import { assertValidPassword } from './password-rule.js';
import { PasswordResetService } from './tokens/password-reset.service.js';
import { resetPasswordTemplate } from '../mail/templates/reset-password.js';
import { DbService } from '../db/db.service.js';
import { passwordChangedTemplate } from '../mail/templates/password-changed.js';
import type { UserRole } from '../generated/prisma/client.js';
import { RefreshTokenService } from '../refresh-token/refresh-token.service.js';
import { TwoFactorService } from '../two-factor/two-factor.service.js';
import { TwoFactorNotifier } from '../two-factor/two-factor.notifier.js';
import { AccessTokenDenylistService } from '../access-token-denylist/access-token-denylist.service.js';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private db: DbService,
    private userService: UserService,
    private passwordService: PasswordService,
    private jwtService: JwtService,
    private configService: ConfigService<Env, true>,
    private emailVerificationService: EmailVerificationService,
    private mailService: MailService,
    private passwordResetService: PasswordResetService,
    private refreshTokenService: RefreshTokenService,
    private twoFactorService: TwoFactorService,
    private notifier: TwoFactorNotifier,
    private denyList: AccessTokenDenylistService,
  ) {}

  private accessTokenTtlSeconds() {
    const minutes = this.configService.get('ACCESS_TOKEN_TTL_MINUTES', {
      infer: true,
    });
    return minutes * 60; // 15 -> 900
  }

  private signAccessToken(
    user: { id: string; email: string; role: UserRole },
    familyId: string,
  ) {
    return this.jwtService.signAsync(
      { id: user.id, email: user.email, role: user.role, sid: familyId },
      { expiresIn: this.accessTokenTtlSeconds() },
    );
  }

  private buildWebLink(path: string, token: string) {
    const base = this.configService
      .get('WEB_URL', { infer: true })
      .replace(/\/+$/, '');
    return `${base}/${path}?token=${token}`;
  }

  private async sendConfirmationEmail(user: { id: string; email: string }) {
    const rawToken = await this.emailVerificationService.issue(user.id);

    const verificationUrl = this.buildWebLink('confirm-email', rawToken);

    try {
      await this.mailService.send({
        to: user.email,
        ...confirmEmailTemplate(verificationUrl),
      });
    } catch (error) {
      if (!(error instanceof MailSendError)) throw error;
    }
  }

  private async sendResetMail(to: string, rawToken: string) {
    try {
      const resetUrl = this.buildWebLink('reset-password', rawToken);
      await this.mailService.send({ to, ...resetPasswordTemplate(resetUrl) });
    } catch {
      // Never log the error, address or token.
      this.logger.warn('password reset mail failed');
    }
  }

  private async sendPasswordChangedMail(to: string) {
    try {
      await this.mailService.send({ to, ...passwordChangedTemplate() });
    } catch {
      this.logger.warn('password changed mail failed');
    }
  }

  private async issueSession(user: {
    id: string;
    email: string;
    role: UserRole;
  }) {
    const { refreshToken, familyId } = await this.refreshTokenService.issue(
      user.id,
    );
    return {
      accessToken: await this.signAccessToken(user, familyId),
      refreshToken,
    };
  }

  async signUp(email: string, password: string) {
    assertValidPassword(password);

    const user = await this.userService.findByEmail(email);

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

    if ((await this.twoFactorService.status(user.id)).enabled) {
      return {
        twoFactorRequired: true as const,
        challenge: await this.twoFactorService.createChallenge(user.id),
      };
    }

    return {
      twoFactorRequired: false as const,
      ...(await this.issueSession(user)),
    };
  }

  async signOut(sid: string | undefined, rawRefresh?: string) {
    if (rawRefresh) {
      await this.refreshTokenService.revokeFamily(rawRefresh);
    }
    if (sid) {
      await this.denyList.revokeSession(sid);
    }
  }

  async signOutAll(userId: string) {
    await this.refreshTokenService.revokeAllForUser(userId);
    await this.denyList.revokeUser(userId);
  }

  async refresh(rawToken: string) {
    const { userId, refreshToken, familyId } =
      await this.refreshTokenService.rotate(rawToken);

    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        role: true,
        emailVerifiedAt: true,
      },
    });

    if (!user || user.emailVerifiedAt === null) {
      await this.refreshTokenService.revokeAllForUser(userId);
      throw new UnauthorizedException();
    }

    const accessToken = await this.signAccessToken(user, familyId);

    return { accessToken, refreshToken };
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

  async requestPasswordReset(email: string) {
    const user = await this.userService.findByEmail(email);

    if (!user) return;

    const lastIssuedAt = await this.passwordResetService.lastIssuedAt(user.id);

    if (
      lastIssuedAt &&
      Date.now() - lastIssuedAt.getTime() < RESEND_COOLDOWN_MS
    ) {
      return;
    }

    const rawToken = await this.passwordResetService.issue(user.id);

    // Not awaited: the response must not reveal whether the address exists.
    void this.sendResetMail(user.email, rawToken);
  }

  async resetPassword(token: string, password: string) {
    assertValidPassword(password);

    const salt = this.passwordService.getSalt();
    const hash = this.passwordService.getHash(password, salt);

    const { email, userId } = await this.db.$transaction(async (tx) => {
      const userId = await this.passwordResetService.consume(token, tx);
      const user = await tx.user.update({
        where: { id: userId },
        data: { salt, passwordHash: hash },
        select: { email: true },
      });

      // Receiving the mail proves control of the address.
      await tx.user.updateMany({
        where: { id: userId, emailVerifiedAt: null },
        data: { emailVerifiedAt: new Date() },
      });

      // Every device must sign in again with the new password.
      await this.refreshTokenService.revokeAllForUser(userId, tx);

      return { email: user.email, userId };
    });

    await this.denyList.revokeUser(userId);
    await this.sendPasswordChangedMail(email);
  }

  async completeTwoFactorLogin(rawChallenge: string, code: string) {
    const claim = await this.twoFactorService.claimAttempt(rawChallenge);
    if (!claim) {
      throw new UnauthorizedException();
    }

    const user = await this.userService.getUserById(claim.userId);

    const method = await this.twoFactorService.verifyCode(user.id, code);
    if (!method) {
      throw new UnauthorizedException({ type: 'invalid-2fa-code' });
    }

    const isCompleted =
      await this.twoFactorService.completeChallenge(rawChallenge);
    if (!isCompleted) {
      throw new UnauthorizedException();
    }

    if (method === 'recovery') {
      const left = await this.twoFactorService.status(user.id);
      await this.notifier.recoveryCodeUsed(user.email, left.recoveryCodesLeft);
    }

    return this.issueSession(user);
  }
}
