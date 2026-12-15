import { BadRequestException, Injectable } from '@nestjs/common';
import { DbService } from '../../db/db.service.js';
import { generateRawToken, hashToken } from './token.helper.js';
import { Prisma } from '../../generated/prisma/client.js';

const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;

@Injectable()
export class PasswordResetService {
  constructor(private db: DbService) {}

  async issue(userId: string): Promise<string> {
    const rawToken = generateRawToken();
    const now = new Date();

    await this.db.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: { userId, usedAt: null },
        data: { usedAt: now },
      });

      await tx.passwordResetToken.create({
        data: {
          userId,
          tokenHash: hashToken(rawToken),
          expiresAt: new Date(now.getTime() + PASSWORD_RESET_TTL_MS),
        },
      });
    });

    return rawToken;
  }

  consume(rawToken: string, tx?: Prisma.TransactionClient): Promise<string> {
    return tx
      ? this.claim(rawToken, tx)
      : this.db.$transaction((inner) => this.claim(rawToken, inner));
  }

  private async claim(
    rawToken: string,
    tx: Prisma.TransactionClient,
  ): Promise<string> {
    const tokenHash = hashToken(rawToken);
    const now = new Date();

    const claimed = await tx.passwordResetToken.updateMany({
      where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });

    if (claimed.count !== 1) {
      throw new BadRequestException({ type: 'invalid-token' });
    }

    const token = await tx.passwordResetToken.findUnique({
      where: { tokenHash },
      select: { userId: true },
    });

    if (!token) {
      throw new BadRequestException({ type: 'invalid-token' });
    }

    return token.userId;
  }

  async lastIssuedAt(userId: string) {
    const last = await this.db.passwordResetToken.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    return last?.createdAt ?? null;
  }
}
