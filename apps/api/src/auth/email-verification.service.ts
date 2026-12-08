import { BadRequestException, Injectable } from '@nestjs/common';
import { DbService } from '../db/db.service.js';
import { createHash, randomBytes } from 'node:crypto';

const TOKEN_BYTES = 32;
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
export const RESEND_COOLDOWN_MS = 60_000;

const hashToken = (rawToken: string) =>
  createHash('sha256').update(rawToken).digest('hex');

@Injectable()
export class EmailVerificationService {
  constructor(private db: DbService) {}

  async issue(userId: string): Promise<string> {
    const rawToken = randomBytes(TOKEN_BYTES).toString('base64url');
    const now = new Date();

    await this.db.$transaction(async (tx) => {
      await tx.emailVerificationToken.updateMany({
        where: { userId, usedAt: null },
        data: { usedAt: now },
      });

      await tx.emailVerificationToken.create({
        data: {
          userId,
          tokenHash: hashToken(rawToken),
          expiresAt: new Date(now.getTime() + TOKEN_TTL_MS),
        },
      });
    });

    return rawToken;
  }

  async consume(rawToken: string): Promise<void> {
    const tokenHash = hashToken(rawToken);
    const now = new Date();

    return this.db.$transaction(async (tx) => {
      const updatedTokens = await tx.emailVerificationToken.updateMany({
        where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });

      if (updatedTokens.count !== 1) {
        throw new BadRequestException({ type: 'invalid-token' });
      }

      const token = await tx.emailVerificationToken.findUnique({
        where: { tokenHash },
        select: { userId: true },
      });

      if (!token) {
        throw new BadRequestException({ type: 'invalid-token' });
      }

      await tx.user.update({
        where: { id: token.userId },
        data: { emailVerifiedAt: now },
      });
    });
  }

  async lastIssuedAt(userId: string): Promise<Date | null> {
    const last = await this.db.emailVerificationToken.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    return last?.createdAt ?? null;
  }
}
