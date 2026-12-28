import { createHash } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { DbService } from '../db/db.service.js';
import type { Env } from '../config/env.validation.js';
import { RefreshTokenService } from './refresh-token.service.js';

const NOW = new Date('2026-12-11T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;

const TTL_DAYS = 7;
const FAMILY_MAX_DAYS = 10; // small on purpose, so the cap is easy to reach

const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

type TokenRow = {
  id: string;
  tokenHash: string;
  familyId: string;
  userId: string;
  createdAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
};

type TokenWhere = {
  tokenHash?: string;
  familyId?: string | { not: string };
  userId?: string;
  usedAt?: null;
  revokedAt?: null;
  expiresAt?: { gt: Date };
};

/**
 * In-memory stand-in for the part of `DbService` the service uses, so the
 * tests assert on what is stored, not on which calls were made.
 */
const createFakeDb = () => {
  const tokens: TokenRow[] = [];
  let nextId = 1;

  const matches = (row: TokenRow, where: TokenWhere) =>
    (where.tokenHash === undefined || row.tokenHash === where.tokenHash) &&
    (where.familyId === undefined ||
      (typeof where.familyId === 'string'
        ? row.familyId === where.familyId
        : row.familyId !== where.familyId.not)) &&
    (where.userId === undefined || row.userId === where.userId) &&
    (where.usedAt === undefined || row.usedAt === where.usedAt) &&
    (where.revokedAt === undefined || row.revokedAt === where.revokedAt) &&
    (where.expiresAt === undefined || row.expiresAt > where.expiresAt.gt);

  const notFound = () => new Error('No RefreshToken found');

  const db = {
    refreshToken: {
      findUniqueOrThrow: (args: { where: { tokenHash: string } }) =>
        db.refreshToken
          .findUnique(args)
          .then((row) => (row ? row : Promise.reject(notFound()))),
      findFirstOrThrow: (args: {
        where: TokenWhere;
        orderBy?: { createdAt: 'asc' | 'desc' };
      }) =>
        db.refreshToken
          .findFirst(args)
          .then((row) => (row ? row : Promise.reject(notFound()))),
      create: ({
        data,
      }: {
        data: Pick<TokenRow, 'tokenHash' | 'familyId' | 'userId' | 'expiresAt'>;
      }) => {
        const row: TokenRow = {
          id: String(nextId++),
          createdAt: new Date(),
          usedAt: null,
          revokedAt: null,
          ...data,
        };
        tokens.push(row);
        return Promise.resolve(row);
      },
      findUnique: ({ where }: { where: { tokenHash: string } }) =>
        Promise.resolve(tokens.find((t) => matches(t, where)) ?? null),
      findFirst: ({
        where,
        orderBy,
      }: {
        where: TokenWhere;
        orderBy?: { createdAt: 'asc' | 'desc' };
      }) => {
        const rows = tokens
          .filter((t) => matches(t, where))
          .sort((a, b) =>
            orderBy?.createdAt === 'desc'
              ? b.createdAt.getTime() - a.createdAt.getTime()
              : a.createdAt.getTime() - b.createdAt.getTime(),
          );
        return Promise.resolve(rows[0] ?? null);
      },
      updateMany: ({
        where,
        data,
      }: {
        where: TokenWhere;
        data: { usedAt?: Date; revokedAt?: Date };
      }) => {
        const rows = tokens.filter((t) => matches(t, where));
        rows.forEach((t) => Object.assign(t, data));
        return Promise.resolve({ count: rows.length });
      },
    },
    $transaction: <T>(fn: (tx: unknown) => Promise<T>) => fn(db),
  };

  return { db: db as unknown as DbService, tokens };
};

const createConfig = () => {
  const values: Partial<Env> = {
    REFRESH_TOKEN_TTL_DAYS: TTL_DAYS,
    REFRESH_FAMILY_MAX_DAYS: FAMILY_MAX_DAYS,
  };
  return {
    get: (key: keyof Env) => values[key],
  } as unknown as ConfigService<Env, true>;
};

const advanceDays = (days: number) =>
  vi.setSystemTime(new Date(Date.now() + days * DAY_MS));

describe('RefreshTokenService', () => {
  let tokens: TokenRow[];
  let service: RefreshTokenService;

  const rowFor = (raw: string) =>
    tokens.find((t) => t.tokenHash === sha256(raw))!;

  // Most tests only need the raw token; `issue` itself is tested with the full result.
  const issueRaw = async (userId: string) =>
    (await service.issue(userId)).refreshToken;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);

    const fake = createFakeDb();
    tokens = fake.tokens;
    service = new RefreshTokenService(fake.db, createConfig());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('issue', () => {
    it('returns the family id of the stored token', async () => {
      const { refreshToken, familyId } = await service.issue('user-1');

      expect(familyId).toBeTruthy();
      expect(rowFor(refreshToken).familyId).toBe(familyId);
    });

    it('returns a raw token of 32 random bytes in base64url', async () => {
      const raw = await issueRaw('user-1');

      expect(raw).toMatch(/^[A-Za-z0-9_-]{43}$/);
    });

    it('returns a different token on every call', async () => {
      const first = await issueRaw('user-1');
      const second = await issueRaw('user-1');

      expect(first).not.toBe(second);
    });

    it('stores only the SHA-256 hash (hex), never the raw token', async () => {
      const raw = await issueRaw('user-1');

      expect(tokens).toHaveLength(1);
      expect(tokens[0].tokenHash).toBe(sha256(raw));
      expect(JSON.stringify(tokens)).not.toContain(raw);
    });

    it('makes the token valid for REFRESH_TOKEN_TTL_DAYS', async () => {
      await issueRaw('user-1');

      expect(tokens[0].userId).toBe('user-1');
      expect(tokens[0].expiresAt.getTime()).toBe(
        NOW.getTime() + TTL_DAYS * DAY_MS,
      );
      expect(tokens[0].usedAt).toBeNull();
      expect(tokens[0].revokedAt).toBeNull();
    });

    it('starts a new family on every call (one family per sign-in)', async () => {
      await issueRaw('user-1');
      await issueRaw('user-1');

      expect(tokens[0].familyId).toBeTruthy();
      expect(tokens[1].familyId).toBeTruthy();
      expect(tokens[0].familyId).not.toBe(tokens[1].familyId);
    });

    it('does not touch the tokens of an earlier sign-in (several devices)', async () => {
      await issueRaw('user-1');
      await issueRaw('user-1');

      expect(
        tokens.every((t) => t.usedAt === null && t.revokedAt === null),
      ).toBe(true);
    });
  });

  describe('rotate', () => {
    it('returns the family id of the rotated token', async () => {
      const { refreshToken, familyId } = await service.issue('user-1');

      const result = await service.rotate(refreshToken);

      expect(result.familyId).toBe(familyId);
    });

    it('returns the user id and a new raw token', async () => {
      const raw = await issueRaw('user-1');

      const result = await service.rotate(raw);

      expect(result.userId).toBe('user-1');
      expect(result.refreshToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(result.refreshToken).not.toBe(raw);
    });

    it('marks the old token as used and stores only the new hash', async () => {
      const raw = await issueRaw('user-1');

      const { refreshToken } = await service.rotate(raw);

      expect(rowFor(raw).usedAt).toEqual(NOW);
      expect(tokens).toHaveLength(2);
      expect(rowFor(refreshToken).tokenHash).toBe(sha256(refreshToken));
      expect(JSON.stringify(tokens)).not.toContain(refreshToken);
    });

    it('keeps the new token in the same family and valid for the full TTL', async () => {
      const raw = await issueRaw('user-1');
      advanceDays(1);

      const { refreshToken } = await service.rotate(raw);

      expect(rowFor(refreshToken).familyId).toBe(rowFor(raw).familyId);
      expect(rowFor(refreshToken).usedAt).toBeNull();
      expect(rowFor(refreshToken).expiresAt.getTime()).toBe(
        Date.now() + TTL_DAYS * DAY_MS,
      );
    });

    it('can be chained: every new token rotates once', async () => {
      const first = await issueRaw('user-1');
      const second = (await service.rotate(first)).refreshToken;
      const third = (await service.rotate(second)).refreshToken;

      expect(rowFor(third).usedAt).toBeNull();
      expect(new Set(tokens.map((t) => t.familyId)).size).toBe(1);
    });

    it('does not let a rotated token outlive the family cap', async () => {
      const first = await issueRaw('user-1'); // family starts: day 0
      advanceDays(6); // still inside the 7-day TTL

      const { refreshToken } = await service.rotate(first);

      // Now + 7 days would be day 13, but the family may only live 10 days.
      expect(rowFor(refreshToken).expiresAt.getTime()).toBe(
        NOW.getTime() + FAMILY_MAX_DAYS * DAY_MS,
      );
    });

    it('fails for a token past the family cap, even when it was never used', async () => {
      const first = await issueRaw('user-1');
      advanceDays(6);
      const { refreshToken } = await service.rotate(first);
      advanceDays(5); // day 11: past the 10-day cap, the clamped token has expired

      await expect(service.rotate(refreshToken)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    describe('reuse detection', () => {
      it('fails with 401 when a used token is presented again', async () => {
        const raw = await issueRaw('user-1');
        await service.rotate(raw);

        await expect(service.rotate(raw)).rejects.toBeInstanceOf(
          UnauthorizedException,
        );
      });

      it('revokes the whole family, including the newest token', async () => {
        const raw = await issueRaw('user-1');
        const { refreshToken: newest } = await service.rotate(raw);

        await expect(service.rotate(raw)).rejects.toThrow();

        expect(rowFor(newest).revokedAt).toEqual(NOW);
        await expect(service.rotate(newest)).rejects.toBeInstanceOf(
          UnauthorizedException,
        );
      });

      it('does not touch other families of the same user', async () => {
        const raw = await issueRaw('user-1');
        const other = await issueRaw('user-1'); // second device
        await service.rotate(raw);

        await expect(service.rotate(raw)).rejects.toThrow();

        expect(rowFor(other).revokedAt).toBeNull();
        await expect(service.rotate(other)).resolves.toMatchObject({
          userId: 'user-1',
        });
      });
    });

    describe('invalid tokens', () => {
      it('fails for an unknown token', async () => {
        await expect(service.rotate('not-a-real-token')).rejects.toBeInstanceOf(
          UnauthorizedException,
        );
      });

      it('fails for an expired token', async () => {
        const raw = await issueRaw('user-1');
        advanceDays(TTL_DAYS + 1);

        await expect(service.rotate(raw)).rejects.toBeInstanceOf(
          UnauthorizedException,
        );
      });

      it('fails for a revoked token', async () => {
        const raw = await issueRaw('user-1');
        await service.revokeFamily(raw);

        await expect(service.rotate(raw)).rejects.toBeInstanceOf(
          UnauthorizedException,
        );
      });

      it('does not issue a new token when it fails', async () => {
        await expect(service.rotate('not-a-real-token')).rejects.toThrow();

        expect(tokens).toHaveLength(0);
      });

      it('answers every failure with the same error (nothing to tell them apart)', async () => {
        const expired = await issueRaw('user-1');
        const revoked = await issueRaw('user-2');
        const used = await issueRaw('user-3');
        await service.revokeFamily(revoked);
        await service.rotate(used);
        advanceDays(TTL_DAYS + 1);

        const errors = await Promise.all(
          [expired, revoked, used, 'unknown'].map((raw) =>
            service.rotate(raw).catch((e: UnauthorizedException) => e),
          ),
        );

        for (const error of errors) {
          expect(error).toBeInstanceOf(UnauthorizedException);
          expect((error as UnauthorizedException).getResponse()).toEqual(
            (errors[0] as UnauthorizedException).getResponse(),
          );
        }
      });
    });

    it('lets only one of two parallel rotations of the same token win', async () => {
      const raw = await issueRaw('user-1');

      const results = await Promise.allSettled([
        service.rotate(raw),
        service.rotate(raw),
      ]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    });
  });

  describe('revokeFamily', () => {
    it('revokes every token of the family of the given token', async () => {
      const first = await issueRaw('user-1');
      const second = (await service.rotate(first)).refreshToken;

      await service.revokeFamily(second);

      expect(rowFor(first).revokedAt).toEqual(NOW);
      expect(rowFor(second).revokedAt).toEqual(NOW);
    });

    it('leaves other families alone', async () => {
      const mine = await issueRaw('user-1');
      const other = await issueRaw('user-1');

      await service.revokeFamily(mine);

      expect(rowFor(other).revokedAt).toBeNull();
    });

    it('does not throw for an unknown token (logout is idempotent)', async () => {
      await expect(service.revokeFamily('unknown')).resolves.toBeUndefined();
    });

    it('does not overwrite an earlier revocation time', async () => {
      const raw = await issueRaw('user-1');
      await service.revokeFamily(raw);
      advanceDays(1);

      await service.revokeFamily(raw);

      expect(rowFor(raw).revokedAt).toEqual(NOW);
    });
  });

  describe('revokeAllForUser', () => {
    it('revokes the tokens of every family of that user', async () => {
      const a = await issueRaw('user-1');
      const b = await issueRaw('user-1');

      await service.revokeAllForUser('user-1');

      expect(rowFor(a).revokedAt).toEqual(NOW);
      expect(rowFor(b).revokedAt).toEqual(NOW);
      await expect(service.rotate(a)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('does not touch other users', async () => {
      await issueRaw('user-1');
      const theirs = await issueRaw('user-2');

      await service.revokeAllForUser('user-1');

      expect(rowFor(theirs).revokedAt).toBeNull();
    });

    it('runs on the given transaction client when one is passed', async () => {
      const raw = await issueRaw('user-1');
      const updateMany = vi.fn().mockResolvedValue({ count: 1 });
      const tx = { refreshToken: { updateMany } };

      await service.revokeAllForUser(
        'user-1',
        tx as unknown as Parameters<typeof service.revokeAllForUser>[1],
      );

      expect(updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', revokedAt: null },
        data: { revokedAt: NOW },
      });
      // The service's own client was not used.
      expect(rowFor(raw).revokedAt).toBeNull();
    });
  });

  describe('revokeOthers', () => {
    it('revokes the other families of the user and keeps the current one', async () => {
      const current = await issueRaw('user-1');
      const otherA = await issueRaw('user-1');
      const otherB = await issueRaw('user-1');

      await service.revokeOthers('user-1', current);

      expect(rowFor(current).revokedAt).toBeNull();
      expect(rowFor(otherA).revokedAt).toEqual(NOW);
      expect(rowFor(otherB).revokedAt).toEqual(NOW);
    });

    it('keeps every token of the current family', async () => {
      const first = await issueRaw('user-1');
      const second = (await service.rotate(first)).refreshToken;
      await issueRaw('user-1');

      await service.revokeOthers('user-1', second);

      // `first` is used (rotated) but not revoked; the whole family survives
      expect(rowFor(first).revokedAt).toBeNull();
      expect(rowFor(second).revokedAt).toBeNull();
    });

    it('finds the family through a used token', async () => {
      const first = await issueRaw('user-1');
      await service.rotate(first);
      const other = await issueRaw('user-1');

      await service.revokeOthers('user-1', first);

      expect(rowFor(first).revokedAt).toBeNull();
      expect(rowFor(other).revokedAt).toEqual(NOW);
    });

    it('does not touch other users', async () => {
      const current = await issueRaw('user-1');
      const theirs = await issueRaw('user-2');

      await service.revokeOthers('user-1', current);

      expect(rowFor(theirs).revokedAt).toBeNull();
    });

    it('revokes every token of the user without a current token', async () => {
      const a = await issueRaw('user-1');
      const b = await issueRaw('user-1');

      await service.revokeOthers('user-1');

      expect(rowFor(a).revokedAt).toEqual(NOW);
      expect(rowFor(b).revokedAt).toEqual(NOW);
    });

    it('revokes every token of the user for an unknown token', async () => {
      const a = await issueRaw('user-1');

      await service.revokeOthers('user-1', 'unknown');

      expect(rowFor(a).revokedAt).toEqual(NOW);
    });

    it("revokes everything when the token is another user's", async () => {
      const mine = await issueRaw('user-1');
      const theirs = await issueRaw('user-2');

      await service.revokeOthers('user-1', theirs);

      expect(rowFor(mine).revokedAt).toEqual(NOW);
      expect(rowFor(theirs).revokedAt).toBeNull();
    });

    it('does not overwrite an earlier revocation time', async () => {
      const current = await issueRaw('user-1');
      const other = await issueRaw('user-1');
      await service.revokeOthers('user-1', current);
      advanceDays(1);

      await service.revokeOthers('user-1', current);

      expect(rowFor(other).revokedAt).toEqual(NOW);
    });
  });
});
