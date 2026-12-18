import { ConflictException, Injectable } from '@nestjs/common';
import { DbService } from '../db/db.service.js';
import { generateSecret, generateURI, verifySync } from 'otplib';
import { ConfigService } from '@nestjs/config';
import { Env } from '../config/env.validation.js';
import QRCode from 'qrcode';
import { decrypt, encrypt } from '../auth/tokens/secret-box.js';
import {
  generateRecoveryCodes,
  hashRecoveryCode,
  normalizeRecoveryCode,
} from '../auth/tokens/recovery-code.js';

import { generateRawToken, hashToken } from '../auth/tokens/token.helper.js';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_CHALLENGE_ATTEMPTS = 5;
const RECOVERY_CODE_COUNT = 10;

@Injectable()
export class TwoFactorService {
  private key: Buffer;

  constructor(
    private db: DbService,
    private config: ConfigService<Env, true>,
  ) {
    this.key = Buffer.from(
      this.config.get('TOTP_ENCRYPTION_KEY', { infer: true }),
      'base64',
    );
  }

  async beginSetup(userId: string) {
    const user = await this.db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { email: true },
    });

    // refuse if 2FA is already on
    const existing = await this.db.userTotp.findUnique({
      where: { userId },
    });
    if (existing?.confirmedAt) {
      throw new ConflictException({ type: 'two-factor-already-enabled' });
    }

    const secret = generateSecret();
    const uri = generateURI({
      issuer: this.config.get('TOTP_ISSUER', { infer: true }),
      label: user.email,
      secret,
    });
    const qrDataUrl = await QRCode.toDataURL(uri);

    const secretEnc = encrypt(secret, this.key);
    await this.db.userTotp.upsert({
      where: { userId },
      create: { userId, secretEnc },
      update: { secretEnc, lastUsedStep: null },
    });

    return { secret, uri, qrDataUrl };
  }

  async confirm(userId: string, code: string) {
    const row = await this.db.userTotp.findUnique({ where: { userId } });
    if (!row || row.confirmedAt) return null;

    const timeStep = this.matchTotp(row.secretEnc, code.trim());
    if (timeStep === null) return null;

    return this.db.$transaction(async (tx) => {
      const claimed = await tx.userTotp.updateMany({
        where: { userId, confirmedAt: null },
        data: { confirmedAt: new Date(), lastUsedStep: timeStep },
      });
      if (claimed.count !== 1) return null;

      return this.replaceRecoveryCodes(tx, userId);
    });
  }

  async status(userId: string) {
    const row = await this.db.userTotp.findUnique({ where: { userId } });
    if (!row?.confirmedAt) return { enabled: false, recoveryCodesLeft: 0 };

    const recoveryCodesLeft = await this.db.recoveryCode.count({
      where: { userId, usedAt: null },
    });
    return { enabled: true, recoveryCodesLeft };
  }

  async disable(userId: string): Promise<void> {
    await this.db.$transaction([
      this.db.userTotp.deleteMany({ where: { userId } }),
      this.db.recoveryCode.deleteMany({ where: { userId } }),
      this.db.twoFactorChallenge.deleteMany({ where: { userId } }),
    ]);
  }

  async regenerateRecoveryCodes(userId: string): Promise<string[]> {
    return this.db.$transaction(async (tx) => {
      const row = await tx.userTotp.findUnique({ where: { userId } });
      if (!row?.confirmedAt) {
        throw new ConflictException({ type: 'two-factor-not-enabled' });
      }
      return this.replaceRecoveryCodes(tx, userId);
    });
  }

  /** Raw token for the `mfa-challenge` cookie; replaces the user's open ones. */
  async createChallenge(userId: string): Promise<string> {
    const raw = generateRawToken();
    await this.db.$transaction([
      this.db.twoFactorChallenge.deleteMany({ where: { userId } }),
      this.db.twoFactorChallenge.create({
        data: {
          userId,
          tokenHash: hashToken(raw),
          expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
        },
      }),
    ]);
    return raw;
  }

  /** Single use: the user for a valid challenge, then null. */
  async consumeChallenge(raw: string): Promise<{ userId: string } | null> {
    const tokenHash = hashToken(raw);
    // Atomic claim, so two parallel calls cannot both succeed
    const claimed = await this.db.twoFactorChallenge.updateMany({
      where: {
        tokenHash,
        usedAt: null,
        expiresAt: { gt: new Date() },
        attempts: { lt: MAX_CHALLENGE_ATTEMPTS },
      },
      data: { usedAt: new Date() },
    });
    if (claimed.count !== 1) return null;

    const row = await this.db.twoFactorChallenge.findUnique({
      where: { tokenHash },
      select: { userId: true },
    });
    return row ? { userId: row.userId } : null;
  }

  /** Counts a wrong code; the challenge is dead after the fifth. */
  async recordFailure(raw: string): Promise<void> {
    await this.db.twoFactorChallenge.updateMany({
      where: { tokenHash: hashToken(raw), usedAt: null },
      data: { attempts: { increment: 1 } },
    });
  }

  async verifyCode(
    userId: string,
    code: string,
  ): Promise<'totp' | 'recovery' | null> {
    const input = code.trim();

    // 6 digits can only be a TOTP code
    if (/^\d{6}$/.test(input)) {
      return (await this.claimTotp(userId, input)) ? 'totp' : null;
    }

    // 10 letters or digits (dashes and spaces ignored) can only be a recovery code
    if (/^[a-z0-9]{10}$/.test(normalizeRecoveryCode(input))) {
      return (await this.claimRecoveryCode(userId, input)) ? 'recovery' : null;
    }

    return null; // wrong shape: no DB access at all
  }

  private async replaceRecoveryCodes(
    tx: Pick<DbService, 'recoveryCode'>,
    userId: string,
  ): Promise<string[]> {
    await tx.recoveryCode.deleteMany({ where: { userId } });
    const codes = generateRecoveryCodes(RECOVERY_CODE_COUNT);
    await tx.recoveryCode.createMany({
      data: codes.map((c) => ({ userId, codeHash: hashRecoveryCode(c) })),
    });
    return codes;
  }

  /** The matched time step, or null for a wrong or malformed code. */
  private matchTotp(secretEnc: string, token: string): number | null {
    try {
      const result = verifySync({
        secret: decrypt(secretEnc, this.key),
        token,
        epochTolerance: 30, // ±1 step
      });
      // the result type is a union with HOTP, so check timeStep explicitly
      if (!result.valid || !('timeStep' in result)) return null;
      return result.timeStep;
    } catch {
      return null;
    }
  }

  private async claimTotp(userId: string, token: string): Promise<boolean> {
    const row = await this.db.userTotp.findUnique({ where: { userId } });
    if (!row?.confirmedAt) return false;

    const timeStep = this.matchTotp(row.secretEnc, token);
    if (timeStep === null) return false;

    // Atomic claim: only succeeds if this step is newer than the last used one
    const claimed = await this.db.userTotp.updateMany({
      where: {
        userId,
        confirmedAt: { not: null },
        OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: timeStep } }],
      },
      data: { lastUsedStep: timeStep },
    });
    return claimed.count === 1;
  }

  private async claimRecoveryCode(
    userId: string,
    input: string,
  ): Promise<boolean> {
    // Atomic claim: one UPDATE, no "find, then update"
    const claimed = await this.db.recoveryCode.updateMany({
      where: { userId, codeHash: hashRecoveryCode(input), usedAt: null },
      data: { usedAt: new Date() },
    });
    return claimed.count === 1;
  }

  async claimAttempt(raw: string): Promise<{ userId: string } | null> {
    const [row] = await this.db.twoFactorChallenge.updateManyAndReturn({
      where: {
        tokenHash: hashToken(raw),
        usedAt: null,
        expiresAt: { gt: new Date() },
        attempts: { lt: MAX_CHALLENGE_ATTEMPTS },
      },
      data: { attempts: { increment: 1 } },
      select: { userId: true },
    });

    return row ?? null;
  }

  async completeChallenge(raw: string): Promise<boolean> {
    const { count } = await this.db.twoFactorChallenge.updateMany({
      where: { tokenHash: hashToken(raw), usedAt: null },
      data: { usedAt: new Date() },
    });

    return count === 1;
  }
}
