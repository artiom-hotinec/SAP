import { Injectable, UnauthorizedException } from '@nestjs/common';
import { DbService } from '../db/db.service.js';
import { ConfigService } from '@nestjs/config';
import { Env } from '../config/env.validation.js';
import { randomUUID } from 'node:crypto';
import { generateRawToken, hashToken } from '../auth/tokens/token.helper.js';
import { Prisma } from '../generated/prisma/client.js';

const DAY_MS = 24 * 60 * 60 * 1000; // 86_400_000 ms in one day

@Injectable()
export class RefreshTokenService {
  constructor(
    private db: DbService,
    private config: ConfigService<Env, true>,
  ) {}

  async issue(
    userId: string,
  ): Promise<{ refreshToken: string; familyId: string }> {
    const ttlDays = this.config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true });
    const ttlMs = ttlDays * DAY_MS; // 604_800_000

    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlMs);

    const rawToken = generateRawToken();
    const familyId = randomUUID();

    await this.db.refreshToken.create({
      data: {
        userId,
        familyId,
        expiresAt,
        tokenHash: hashToken(rawToken),
      },
    });

    // return rawToken;
    return { refreshToken: rawToken, familyId };
  }

  async rotate(
    raw: string,
  ): Promise<{ userId: string; refreshToken: string; familyId: string }> {
    const now = new Date();
    const tokenHash = hashToken(raw);

    const ttlMs =
      this.config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true }) * DAY_MS;
    const capMs =
      this.config.get('REFRESH_FAMILY_MAX_DAYS', { infer: true }) * DAY_MS;

    const result = await this.db.$transaction(async (tx) => {
      const claimed = await tx.refreshToken.updateMany({
        where: {
          tokenHash,
          usedAt: null,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { usedAt: now },
      });

      if (claimed.count !== 1) {
        return null;
      }

      //  Who and which family does the claimed token belong to?
      const old = await tx.refreshToken.findUniqueOrThrow({
        where: { tokenHash },
        select: { userId: true, familyId: true },
      });

      // When did this family start? (the earliest token in it)
      const first = await tx.refreshToken.findFirstOrThrow({
        where: { familyId: old.familyId },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      });

      const expiresAt = new Date(
        Math.min(now.getTime() + ttlMs, first.createdAt.getTime() + capMs),
      );

      // Create the new token in the same family
      const refreshToken = generateRawToken();
      await tx.refreshToken.create({
        data: {
          userId: old.userId,
          familyId: old.familyId,
          tokenHash: hashToken(refreshToken),
          expiresAt,
        },
      });

      return { refreshToken, userId: old.userId, familyId: old.familyId };
    });

    if (result) return result;

    const token = await this.db.refreshToken.findUnique({
      where: { tokenHash },
      select: { familyId: true, usedAt: true, revokedAt: true },
    });

    if (token?.usedAt && !token.revokedAt) {
      await this.revokeByFamilyId(token.familyId);
    }

    throw new UnauthorizedException();
  }

  async revokeFamily(raw: string): Promise<void> {
    const token = await this.db.refreshToken.findUnique({
      where: { tokenHash: hashToken(raw) },
      select: { familyId: true },
    });
    if (token) await this.revokeByFamilyId(token.familyId);
  }

  async revokeAllForUser(
    userId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    await (tx ?? this.db).refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async revokeByFamilyId(familyId: string): Promise<void> {
    await this.db.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeOthers(userId: string, currentRaw?: string): Promise<void> {
    const current = currentRaw
      ? await this.db.refreshToken.findUnique({
          where: { tokenHash: hashToken(currentRaw) },
          select: { familyId: true, userId: true },
        })
      : null;

    if (!current || current.userId !== userId) {
      return this.revokeAllForUser(userId);
    }

    await this.db.refreshToken.updateMany({
      where: { userId, revokedAt: null, familyId: { not: current.familyId } },
      data: { revokedAt: new Date() },
    });
  }
}
