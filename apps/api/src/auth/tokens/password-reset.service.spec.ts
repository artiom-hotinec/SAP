import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import type { DbService } from '../../db/db.service.js';
import { PasswordResetService } from './password-reset.service.js';

const NOW = new Date('2026-12-08T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;

const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

type TokenRow = {
  id: string;
  tokenHash: string;
  userId: string;
  createdAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
};

type TokenWhere = {
  tokenHash?: string;
  userId?: string;
  usedAt?: null;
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
    (where.userId === undefined || row.userId === where.userId) &&
    (where.usedAt === undefined || row.usedAt === where.usedAt) &&
    (where.expiresAt === undefined || row.expiresAt > where.expiresAt.gt);

  const db = {
    passwordResetToken: {
      create: ({
        data,
      }: {
        data: Pick<TokenRow, 'tokenHash' | 'userId' | 'expiresAt'>;
      }) => {
        const row: TokenRow = {
          id: String(nextId++),
          createdAt: new Date(),
          usedAt: null,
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
        data: { usedAt: Date };
      }) => {
        const rows = tokens.filter((t) => matches(t, where));
        rows.forEach((t) => (t.usedAt = data.usedAt));
        return Promise.resolve({ count: rows.length });
      },
    },
    $transaction: <T>(fn: (tx: unknown) => Promise<T>) => fn(db),
  };

  return { db: db as unknown as DbService, tokens };
};

describe('PasswordResetService', () => {
  let tokens: TokenRow[];
  let service: PasswordResetService;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);

    const fake = createFakeDb();
    tokens = fake.tokens;
    service = new PasswordResetService(fake.db);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('issue', () => {
    it('returns a raw token of 32 random bytes in base64url', async () => {
      const raw = await service.issue('user-1');

      expect(raw).toMatch(/^[A-Za-z0-9_-]{43}$/);
    });

    it('returns a different token on every call', async () => {
      const first = await service.issue('user-1');
      const second = await service.issue('user-1');

      expect(first).not.toBe(second);
    });

    it('stores only the SHA-256 hash (hex), never the raw token', async () => {
      const raw = await service.issue('user-1');

      expect(tokens).toHaveLength(1);
      expect(tokens[0].tokenHash).toBe(sha256(raw));
      expect(JSON.stringify(tokens)).not.toContain(raw);
    });

    it('makes the token valid for 1 hour', async () => {
      await service.issue('user-1');

      expect(tokens[0].userId).toBe('user-1');
      expect(tokens[0].expiresAt.getTime()).toBe(NOW.getTime() + HOUR_MS);
      expect(tokens[0].usedAt).toBeNull();
    });

    it('invalidates earlier unused tokens of the same user', async () => {
      const first = await service.issue('user-1');
      await service.issue('user-1');

      await expect(service.consume(first)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('leaves the tokens of other users valid', async () => {
      const other = await service.issue('user-2');
      await service.issue('user-1');

      await expect(service.consume(other)).resolves.toBe('user-2');
    });

    it('does not change the usedAt of an already used token', async () => {
      const first = await service.issue('user-1');
      await service.consume(first);
      const usedAt = tokens[0].usedAt;

      vi.setSystemTime(new Date(NOW.getTime() + 1000));
      await service.issue('user-1');

      expect(tokens[0].usedAt).toEqual(usedAt);
    });
  });

  describe('lastIssuedAt', () => {
    it('returns null when the user has no tokens', async () => {
      await expect(service.lastIssuedAt('user-1')).resolves.toBeNull();
    });

    it('returns when the only token was issued', async () => {
      await service.issue('user-1');

      await expect(service.lastIssuedAt('user-1')).resolves.toEqual(NOW);
    });

    it('returns the time of the newest token', async () => {
      await service.issue('user-1');
      const later = new Date(NOW.getTime() + 5 * 60 * 1000);
      vi.setSystemTime(later);
      await service.issue('user-1');

      await expect(service.lastIssuedAt('user-1')).resolves.toEqual(later);
    });

    it('counts a used token too', async () => {
      const raw = await service.issue('user-1');
      await service.consume(raw);

      await expect(service.lastIssuedAt('user-1')).resolves.toEqual(NOW);
    });

    it('ignores the tokens of other users', async () => {
      await service.issue('user-2');

      await expect(service.lastIssuedAt('user-1')).resolves.toBeNull();
    });
  });

  describe('consume', () => {
    it('returns the id of the token owner and marks the token used', async () => {
      const raw = await service.issue('user-1');

      await expect(service.consume(raw)).resolves.toBe('user-1');

      expect(tokens[0].usedAt).toEqual(NOW);
    });

    it('works only once', async () => {
      const raw = await service.issue('user-1');

      await service.consume(raw);

      await expect(service.consume(raw)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('rejects an expired token', async () => {
      const raw = await service.issue('user-1');

      vi.setSystemTime(new Date(NOW.getTime() + HOUR_MS + 1000));

      await expect(service.consume(raw)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('accepts a token just before it expires', async () => {
      const raw = await service.issue('user-1');

      vi.setSystemTime(new Date(NOW.getTime() + HOUR_MS - 1000));

      await expect(service.consume(raw)).resolves.toBe('user-1');
    });

    it('rejects an unknown token', async () => {
      await service.issue('user-1');

      await expect(service.consume('not-a-real-token')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('does not mark any token used when the token is rejected', async () => {
      await service.issue('user-1');

      await service.consume('not-a-real-token').catch(() => {});

      expect(tokens.every((t) => t.usedAt === null)).toBe(true);
    });

    it('fails with the same error for expired, used and unknown tokens', async () => {
      const expired = await service.issue('user-1');
      vi.setSystemTime(new Date(NOW.getTime() + HOUR_MS + 1000));

      const used = await service.issue('user-2');
      await service.consume(used);

      const errors = await Promise.all(
        [expired, used, 'unknown-token'].map((raw) =>
          service.consume(raw).then(
            () => undefined,
            (e: unknown) => e as BadRequestException,
          ),
        ),
      );

      errors.forEach((e) => expect(e).toBeInstanceOf(BadRequestException));
      const bodies = errors.map((e) => e?.getResponse());
      expect(bodies[0]).toEqual({ type: 'invalid-token' });
      expect(bodies[1]).toEqual(bodies[0]);
      expect(bodies[2]).toEqual(bodies[0]);
    });
  });
});
