import { createHash } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { generateSync } from 'otplib';
import type { Env } from '../config/env.validation.js';
import type { DbService } from '../db/db.service.js';
import { decrypt } from '../auth/tokens/secret-box.js';
import { TwoFactorService } from './two-factor.service.js';

// Mid-step on purpose (12:00:10, the step starts at 12:00:00), so the +/-1 step
// window never sits exactly on a step boundary.
const NOW = new Date('2026-12-16T12:00:10.000Z');
const STEP_MS = 30 * 1000;
const MINUTE_MS = 60 * 1000;
const CHALLENGE_TTL_MS = 5 * MINUTE_MS;
const MAX_ATTEMPTS = 5;

const KEY_BASE64 = Buffer.alloc(32, 7).toString('base64');
const KEY = Buffer.from(KEY_BASE64, 'base64');
const ISSUER = 'SAP-Test';

const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

// --- in-memory database ------------------------------------------------------
//
// A stand-in for the part of `DbService` the service uses. It keeps rows in
// arrays and understands the `where` shapes Prisma has (equality, null,
// `gt` / `gte` / `lt` / `lte` / `not` / `in`, `OR`, `increment`), so the tests
// assert on what is stored and not on which calls were made. Reads return
// copies, like a real database, so two parallel calls do not see each other's
// writes through a shared object.

type Row = Record<string, unknown>;
type Where = Record<string, unknown>;

const asNumber = (value: unknown) =>
  value instanceof Date ? value.getTime() : (value as number);

const sameValue = (a: unknown, b: unknown) =>
  a instanceof Date && b instanceof Date
    ? a.getTime() === b.getTime()
    : a === b;

const matches = (row: Row, where: Where): boolean =>
  Object.entries(where).every(([key, condition]) => {
    if (key === 'OR') {
      return (condition as Where[]).some((w) => matches(row, w));
    }

    const value = row[key];
    const isOperator =
      condition !== null &&
      typeof condition === 'object' &&
      !(condition instanceof Date);

    if (!isOperator) return sameValue(value, condition);

    const op = condition as {
      gt?: unknown;
      gte?: unknown;
      lt?: unknown;
      lte?: unknown;
      not?: unknown;
      in?: unknown[];
    };
    // SQL: a comparison with NULL is never true.
    const compare = (fn: (v: number) => boolean) =>
      value !== null && value !== undefined && fn(asNumber(value));

    if ('not' in op && sameValue(value, op.not)) return false;
    if ('gt' in op && !compare((v) => v > asNumber(op.gt))) return false;
    if ('gte' in op && !compare((v) => v >= asNumber(op.gte))) return false;
    if ('lt' in op && !compare((v) => v < asNumber(op.lt))) return false;
    if ('lte' in op && !compare((v) => v <= asNumber(op.lte))) return false;
    if ('in' in op && !op.in!.some((v) => sameValue(value, v))) return false;
    return true;
  });

const applyData = (row: Row, data: Row) => {
  for (const [key, value] of Object.entries(data)) {
    if (
      value !== null &&
      typeof value === 'object' &&
      !(value instanceof Date) &&
      'increment' in value
    ) {
      row[key] =
        (row[key] as number) + (value as { increment: number }).increment;
    } else {
      row[key] = value;
    }
  }
};

const notFound = () =>
  Object.assign(new Error('Record not found'), { code: 'P2025' });

const createTable = (defaults: () => Row) => {
  const rows: Row[] = [];
  const ops = { count: 0 };
  let nextId = 1;

  const make = (data: Row): Row => ({
    id: String(nextId++),
    createdAt: new Date(),
    ...defaults(),
    ...data,
  });
  const find = (where: Where) => rows.find((r) => matches(r, where));
  const track =
    <A extends unknown[], R>(fn: (...args: A) => R) =>
    (...args: A): Promise<Awaited<R>> => {
      ops.count++;
      return Promise.resolve<Awaited<R>>(fn(...args) as Awaited<R>);
    };

  const api = {
    create: track(({ data }: { data: Row }) => {
      const row = make(data);
      rows.push(row);
      return { ...row };
    }),
    createMany: track(({ data }: { data: Row[] }) => {
      data.forEach((d) => rows.push(make(d)));
      return { count: data.length };
    }),
    findUnique: track(({ where }: { where: Where }) => {
      const row = find(where);
      return row ? { ...row } : null;
    }),
    findUniqueOrThrow: track(({ where }: { where: Where }) => {
      const row = find(where);
      if (!row) throw new Error('No record found');
      return { ...row };
    }),
    findFirst: track(({ where }: { where?: Where } = {}) => {
      const row = find(where ?? {});
      return row ? { ...row } : null;
    }),
    findMany: track(({ where }: { where?: Where } = {}) =>
      rows.filter((r) => matches(r, where ?? {})).map((r) => ({ ...r })),
    ),
    count: track(
      ({ where }: { where?: Where } = {}) =>
        rows.filter((r) => matches(r, where ?? {})).length,
    ),
    update: track(({ where, data }: { where: Where; data: Row }) => {
      const row = find(where);
      if (!row) throw notFound();
      applyData(row, data);
      return { ...row };
    }),
    updateMany: track(({ where, data }: { where?: Where; data: Row }) => {
      const hit = rows.filter((r) => matches(r, where ?? {}));
      hit.forEach((r) => applyData(r, data));
      return { count: hit.length };
    }),
    upsert: track(
      ({
        where,
        create,
        update,
      }: {
        where: Where;
        create: Row;
        update: Row;
      }) => {
        const row = find(where);
        if (row) {
          applyData(row, update);
          return { ...row };
        }
        const created = make(create);
        rows.push(created);
        return { ...created };
      },
    ),
    delete: track(({ where }: { where: Where }) => {
      const row = find(where);
      if (!row) throw notFound();
      rows.splice(rows.indexOf(row), 1);
      return { ...row };
    }),
    deleteMany: track(({ where }: { where?: Where } = {}) => {
      const hit = rows.filter((r) => matches(r, where ?? {}));
      hit.forEach((r) => rows.splice(rows.indexOf(r), 1));
      return { count: hit.length };
    }),
  };

  return { rows, ops, api };
};

const createFakeDb = () => {
  const tables = {
    user: createTable(() => ({})),
    userTotp: createTable(() => ({ confirmedAt: null, lastUsedStep: null })),
    recoveryCode: createTable(() => ({ usedAt: null })),
    twoFactorChallenge: createTable(() => ({ usedAt: null, attempts: 0 })),
  };

  const db = {
    user: tables.user.api,
    userTotp: tables.userTotp.api,
    recoveryCode: tables.recoveryCode.api,
    twoFactorChallenge: tables.twoFactorChallenge.api,
    $transaction: <T>(
      arg: ((tx: unknown) => Promise<T>) | Promise<unknown>[],
    ) => (Array.isArray(arg) ? Promise.all(arg) : arg(db)),
  };

  tables.user.rows.push(
    { id: 'user-1', email: 'user-1@example.com' },
    { id: 'user-2', email: 'user-2@example.com' },
  );

  return { db: db as unknown as DbService, tables };
};

const createConfig = () => {
  const values: Partial<Env> = {
    TOTP_ENCRYPTION_KEY: KEY_BASE64,
    TOTP_ISSUER: ISSUER,
  };
  return {
    get: (key: keyof Env) => values[key],
  } as unknown as ConfigService<Env, true>;
};

// --- helpers -----------------------------------------------------------------

/** The code an authenticator app shows `steps` steps from now (0 = current). */
const codeAt = (secret: string, steps = 0) =>
  generateSync({ secret, epoch: Date.now() / 1000 + steps * 30 });

/** A six-digit code that is valid in none of the accepted steps. */
const invalidCode = (secret: string) => {
  const accepted = [-1, 0, 1].map((steps) => codeAt(secret, steps));
  return ['000000', '111111', '222222', '333333'].find(
    (code) => !accepted.includes(code),
  )!;
};

const currentStep = () => Math.floor(Date.now() / STEP_MS);
const advance = (ms: number) => vi.setSystemTime(new Date(Date.now() + ms));

const RECOVERY_CODE = /^[a-z0-9]{5}-[a-z0-9]{5}$/;

describe('TwoFactorService', () => {
  let tables: ReturnType<typeof createFakeDb>['tables'];
  let service: TwoFactorService;

  /** Rows of one table that belong to a user. */
  const rowsOf = (table: keyof typeof tables, userId: string) =>
    tables[table].rows.filter((r) => r.userId === userId);

  /**
   * Sets 2FA up for a user the way the API does (`beginSetup`, then `confirm`
   * with the current code), then moves the clock two steps ahead. The step
   * `confirm` used is behind us, so the current step and its neighbours are
   * all unused.
   */
  const enable = async (userId = 'user-1') => {
    const { secret } = await service.beginSetup(userId);
    const recoveryCodes = await service.confirm(userId, codeAt(secret));
    advance(2 * STEP_MS);
    return { secret, recoveryCodes: recoveryCodes! };
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);

    const fake = createFakeDb();
    tables = fake.tables;
    service = new TwoFactorService(fake.db, createConfig());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('beginSetup', () => {
    it('stores an unconfirmed secret, encrypted with the key', async () => {
      const { secret } = await service.beginSetup('user-1');

      const [row] = rowsOf('userTotp', 'user-1');
      expect(rowsOf('userTotp', 'user-1')).toHaveLength(1);
      expect(row.confirmedAt).toBeNull();
      expect(row.lastUsedStep).toBeNull();
      expect(String(row.secretEnc)).toMatch(/^v1:/);
      expect(String(row.secretEnc)).not.toContain(secret);
      expect(decrypt(String(row.secretEnc), KEY)).toBe(secret);
    });

    it('returns the secret, an otpauth URI and a QR code as a PNG data URL', async () => {
      const { secret, uri, qrDataUrl } = await service.beginSetup('user-1');

      expect(secret).toMatch(/^[A-Z2-7]{16,}$/);
      expect(qrDataUrl).toMatch(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/);

      const url = new URL(uri);
      expect(url.protocol).toBe('otpauth:');
      expect(url.host).toBe('totp');
      expect(decodeURIComponent(url.pathname)).toContain('user-1@example.com');
      expect(url.searchParams.get('secret')).toBe(secret);
      expect(url.searchParams.get('issuer')).toBe(ISSUER);
    });

    it('replaces an unconfirmed secret when called again', async () => {
      const first = await service.beginSetup('user-1');
      const second = await service.beginSetup('user-1');

      expect(second.secret).not.toBe(first.secret);
      expect(rowsOf('userTotp', 'user-1')).toHaveLength(1);
      expect(await service.confirm('user-1', codeAt(first.secret))).toBeNull();
      expect(
        await service.confirm('user-1', codeAt(second.secret)),
      ).toHaveLength(10);
    });

    it('refuses when 2FA is already enabled and keeps the stored secret', async () => {
      await enable();
      const before = { ...rowsOf('userTotp', 'user-1')[0] };

      await expect(service.beginSetup('user-1')).rejects.toThrow(
        ConflictException,
      );
      expect(rowsOf('userTotp', 'user-1')[0]).toEqual(before);
    });

    it('does not touch another user', async () => {
      await service.beginSetup('user-1');

      expect(rowsOf('userTotp', 'user-2')).toHaveLength(0);
    });
  });

  describe('confirm', () => {
    it('enables 2FA and returns 10 distinct recovery codes', async () => {
      const { secret } = await service.beginSetup('user-1');

      const codes = await service.confirm('user-1', codeAt(secret));

      expect(codes).toHaveLength(10);
      expect(new Set(codes).size).toBe(10);
      codes!.forEach((code) => expect(code).toMatch(RECOVERY_CODE));
      expect(rowsOf('userTotp', 'user-1')[0].confirmedAt).toEqual(NOW);
    });

    it('stores 10 hashes and never a recovery code itself', async () => {
      const { secret } = await service.beginSetup('user-1');

      const codes = (await service.confirm('user-1', codeAt(secret)))!;

      const stored = rowsOf('recoveryCode', 'user-1');
      expect(stored).toHaveLength(10);
      expect(stored.every((r) => r.usedAt === null)).toBe(true);
      const dump = JSON.stringify(stored);
      codes.forEach((code) => {
        expect(dump).not.toContain(code);
        expect(dump).not.toContain(code.replace('-', ''));
      });
      expect(new Set(stored.map((r) => r.codeHash)).size).toBe(10);
    });

    it('remembers the step of the first code, so it cannot be replayed at login', async () => {
      const { secret } = await service.beginSetup('user-1');
      const code = codeAt(secret);

      await service.confirm('user-1', code);

      expect(rowsOf('userTotp', 'user-1')[0].lastUsedStep).toBe(currentStep());
      expect(await service.verifyCode('user-1', code)).toBeNull();
    });

    it('returns null for a wrong code and leaves 2FA off', async () => {
      const { secret } = await service.beginSetup('user-1');

      expect(await service.confirm('user-1', invalidCode(secret))).toBeNull();

      expect(rowsOf('userTotp', 'user-1')[0].confirmedAt).toBeNull();
      expect(rowsOf('recoveryCode', 'user-1')).toHaveLength(0);
    });

    it('returns null when setup was never started', async () => {
      expect(await service.confirm('user-1', '123456')).toBeNull();
      expect(rowsOf('recoveryCode', 'user-1')).toHaveLength(0);
    });

    it('returns null when 2FA is already enabled and keeps the first codes', async () => {
      const { secret, recoveryCodes } = await enable();

      expect(await service.confirm('user-1', codeAt(secret))).toBeNull();

      expect(rowsOf('recoveryCode', 'user-1')).toHaveLength(10);
      expect(await service.verifyCode('user-1', recoveryCodes[0])).toBe(
        'recovery',
      );
    });
  });

  describe('verifyCode', () => {
    it('accepts the current code and says it was a TOTP code', async () => {
      const { secret } = await enable();

      expect(await service.verifyCode('user-1', codeAt(secret))).toBe('totp');
    });

    it.each([-1, 1])('accepts the code %i step from now', async (steps) => {
      const { secret } = await enable();

      expect(await service.verifyCode('user-1', codeAt(secret, steps))).toBe(
        'totp',
      );
    });

    it.each([-2, 2, -10, 10])(
      'rejects the code %i steps from now',
      async (steps) => {
        const { secret } = await enable();

        expect(
          await service.verifyCode('user-1', codeAt(secret, steps)),
        ).toBeNull();
      },
    );

    it('rejects a code that was already used', async () => {
      const { secret } = await enable();
      const code = codeAt(secret);

      expect(await service.verifyCode('user-1', code)).toBe('totp');
      expect(await service.verifyCode('user-1', code)).toBeNull();
    });

    it('rejects an earlier step once a later one was used', async () => {
      const { secret } = await enable();
      const earlier = codeAt(secret, -1);

      expect(await service.verifyCode('user-1', codeAt(secret, 1))).toBe(
        'totp',
      );
      expect(await service.verifyCode('user-1', earlier)).toBeNull();
    });

    it('accepts the next step after one was used', async () => {
      const { secret } = await enable();

      expect(await service.verifyCode('user-1', codeAt(secret))).toBe('totp');
      advance(STEP_MS);
      expect(await service.verifyCode('user-1', codeAt(secret))).toBe('totp');
    });

    it('stores the step it accepted', async () => {
      const { secret } = await enable();

      await service.verifyCode('user-1', codeAt(secret, 1));

      expect(rowsOf('userTotp', 'user-1')[0].lastUsedStep).toBe(
        currentStep() + 1,
      );
    });

    it('does not use up the step on a wrong code', async () => {
      const { secret } = await enable();
      const before = rowsOf('userTotp', 'user-1')[0].lastUsedStep;

      expect(
        await service.verifyCode('user-1', invalidCode(secret)),
      ).toBeNull();

      expect(rowsOf('userTotp', 'user-1')[0].lastUsedStep).toBe(before);
      expect(await service.verifyCode('user-1', codeAt(secret))).toBe('totp');
    });

    it.each(['', 'abcdef', '12345', '1234567', '12 34 56', 'null'])(
      'returns null for the malformed input %j',
      async (input) => {
        await enable();

        expect(await service.verifyCode('user-1', input)).toBeNull();
      },
    );

    it('returns null for a user without 2FA', async () => {
      expect(await service.verifyCode('user-1', '123456')).toBeNull();
    });

    it('returns null while setup is not confirmed', async () => {
      const { secret } = await service.beginSetup('user-1');

      expect(await service.verifyCode('user-1', codeAt(secret))).toBeNull();
    });

    it("does not accept another user's code", async () => {
      const first = await enable('user-1');
      const second = await enable('user-2');

      expect(
        await service.verifyCode('user-2', codeAt(first.secret)),
      ).toBeNull();
      expect(await service.verifyCode('user-2', codeAt(second.secret))).toBe(
        'totp',
      );
    });

    it('does not look at recovery codes for something that cannot be one', async () => {
      const { secret } = await enable();
      const before = tables.recoveryCode.ops.count;

      await service.verifyCode('user-1', codeAt(secret));
      await service.verifyCode('user-1', invalidCode(secret));
      await service.verifyCode('user-1', 'abcdef');
      await service.verifyCode('user-1', '');

      expect(tables.recoveryCode.ops.count).toBe(before);
    });

    describe('under two parallel calls', () => {
      it('accepts the same TOTP code only once', async () => {
        const { secret } = await enable();
        const code = codeAt(secret);

        const results = await Promise.all([
          service.verifyCode('user-1', code),
          service.verifyCode('user-1', code),
        ]);

        expect(results.filter((r) => r === 'totp')).toHaveLength(1);
        expect(results.filter((r) => r === null)).toHaveLength(1);
      });

      it('accepts the same recovery code only once', async () => {
        const { recoveryCodes } = await enable();

        const results = await Promise.all([
          service.verifyCode('user-1', recoveryCodes[0]),
          service.verifyCode('user-1', recoveryCodes[0]),
        ]);

        expect(results.filter((r) => r === 'recovery')).toHaveLength(1);
        expect(results.filter((r) => r === null)).toHaveLength(1);
      });

      it('never lets an earlier step overwrite a later one', async () => {
        const { secret } = await enable();

        const [later, earlier] = await Promise.all([
          service.verifyCode('user-1', codeAt(secret, 1)),
          service.verifyCode('user-1', codeAt(secret, 0)),
        ]);

        expect(later).toBe('totp');
        expect(earlier).toBeNull();
        expect(rowsOf('userTotp', 'user-1')[0].lastUsedStep).toBe(
          currentStep() + 1,
        );
      });
    });

    describe('recovery codes', () => {
      it('accepts a recovery code once and says it was a recovery code', async () => {
        const { recoveryCodes } = await enable();

        expect(await service.verifyCode('user-1', recoveryCodes[0])).toBe(
          'recovery',
        );
        expect(await service.verifyCode('user-1', recoveryCodes[0])).toBeNull();
      });

      it('marks the used code and leaves the others alone', async () => {
        const { recoveryCodes } = await enable();

        await service.verifyCode('user-1', recoveryCodes[0]);

        const stored = rowsOf('recoveryCode', 'user-1');
        expect(stored.filter((r) => r.usedAt !== null)).toHaveLength(1);
        expect(stored.find((r) => r.usedAt !== null)!.usedAt).toEqual(
          new Date(),
        );
        expect(await service.verifyCode('user-1', recoveryCodes[1])).toBe(
          'recovery',
        );
      });

      it('accepts all 10 codes, each once', async () => {
        const { recoveryCodes } = await enable();

        for (const code of recoveryCodes) {
          expect(await service.verifyCode('user-1', code)).toBe('recovery');
        }
        for (const code of recoveryCodes) {
          expect(await service.verifyCode('user-1', code)).toBeNull();
        }
      });

      it('ignores case, the dash and spaces', async () => {
        const { recoveryCodes } = await enable();

        expect(
          await service.verifyCode('user-1', recoveryCodes[0].toUpperCase()),
        ).toBe('recovery');
        expect(
          await service.verifyCode('user-1', recoveryCodes[1].replace('-', '')),
        ).toBe('recovery');
        expect(
          await service.verifyCode(
            'user-1',
            recoveryCodes[2].replace('-', ' '),
          ),
        ).toBe('recovery');
        expect(
          await service.verifyCode('user-1', `  ${recoveryCodes[3]}  `),
        ).toBe('recovery');
      });

      it('rejects a code that was never issued', async () => {
        await enable();

        expect(await service.verifyCode('user-1', 'abcde-fghij')).toBeNull();
      });

      it("rejects another user's recovery code and keeps it valid for its owner", async () => {
        const first = await enable('user-1');
        await enable('user-2');

        expect(
          await service.verifyCode('user-2', first.recoveryCodes[0]),
        ).toBeNull();
        expect(await service.verifyCode('user-1', first.recoveryCodes[0])).toBe(
          'recovery',
        );
      });

      it('does not use up a recovery code when the TOTP path is taken', async () => {
        const { secret } = await enable();

        await service.verifyCode('user-1', codeAt(secret));

        expect(
          rowsOf('recoveryCode', 'user-1').every((r) => r.usedAt === null),
        ).toBe(true);
      });
    });
  });

  describe('status', () => {
    it('is off for a user who never started setup', async () => {
      expect(await service.status('user-1')).toEqual({
        enabled: false,
        recoveryCodesLeft: 0,
      });
    });

    it('is off while setup is not confirmed', async () => {
      await service.beginSetup('user-1');

      expect(await service.status('user-1')).toEqual({
        enabled: false,
        recoveryCodesLeft: 0,
      });
    });

    it('is on with 10 codes after confirm', async () => {
      await enable();

      expect(await service.status('user-1')).toEqual({
        enabled: true,
        recoveryCodesLeft: 10,
      });
    });

    it('counts down as recovery codes are used', async () => {
      const { recoveryCodes } = await enable();

      await service.verifyCode('user-1', recoveryCodes[0]);
      expect((await service.status('user-1')).recoveryCodesLeft).toBe(9);

      await service.verifyCode('user-1', recoveryCodes[1]);
      expect((await service.status('user-1')).recoveryCodesLeft).toBe(8);
    });

    it('does not count the codes of another user', async () => {
      await enable('user-1');

      expect(await service.status('user-2')).toEqual({
        enabled: false,
        recoveryCodesLeft: 0,
      });
    });
  });

  describe('disable', () => {
    it('removes the secret and every recovery code of the user', async () => {
      await enable();

      await service.disable('user-1');

      expect(rowsOf('userTotp', 'user-1')).toHaveLength(0);
      expect(rowsOf('recoveryCode', 'user-1')).toHaveLength(0);
      expect(await service.status('user-1')).toEqual({
        enabled: false,
        recoveryCodesLeft: 0,
      });
    });

    it('removes open challenges of the user', async () => {
      await enable();
      const raw = await service.createChallenge('user-1');

      await service.disable('user-1');

      expect(rowsOf('twoFactorChallenge', 'user-1')).toHaveLength(0);
      expect(await service.consumeChallenge(raw)).toBeNull();
    });

    it('makes the old codes useless', async () => {
      const { secret, recoveryCodes } = await enable();

      await service.disable('user-1');

      expect(await service.verifyCode('user-1', codeAt(secret))).toBeNull();
      expect(await service.verifyCode('user-1', recoveryCodes[0])).toBeNull();
    });

    it('leaves other users alone', async () => {
      await enable('user-1');
      const other = await enable('user-2');
      await service.createChallenge('user-2');

      await service.disable('user-1');

      expect(await service.status('user-2')).toEqual({
        enabled: true,
        recoveryCodesLeft: 10,
      });
      expect(rowsOf('twoFactorChallenge', 'user-2')).toHaveLength(1);
      expect(await service.verifyCode('user-2', codeAt(other.secret))).toBe(
        'totp',
      );
    });

    it('does nothing and does not throw when 2FA is off', async () => {
      await expect(service.disable('user-1')).resolves.not.toThrow();
    });

    it('lets the user set up again with a new secret', async () => {
      const first = await enable();

      await service.disable('user-1');
      const second = await service.beginSetup('user-1');

      expect(second.secret).not.toBe(first.secret);
    });
  });

  describe('regenerateRecoveryCodes', () => {
    it('returns 10 new distinct codes in the right format', async () => {
      const { recoveryCodes: oldCodes } = await enable();

      const codes = await service.regenerateRecoveryCodes('user-1');

      expect(codes).toHaveLength(10);
      expect(new Set(codes).size).toBe(10);
      codes.forEach((code) => expect(code).toMatch(RECOVERY_CODE));
      codes.forEach((code) => expect(oldCodes).not.toContain(code));
    });

    it('invalidates every old code, used or not', async () => {
      const { recoveryCodes: oldCodes } = await enable();
      await service.verifyCode('user-1', oldCodes[0]); // one is used up

      await service.regenerateRecoveryCodes('user-1');

      for (const code of oldCodes) {
        expect(await service.verifyCode('user-1', code)).toBeNull();
      }
    });

    it('makes the new codes work, once each', async () => {
      await enable();

      const codes = await service.regenerateRecoveryCodes('user-1');

      expect(await service.verifyCode('user-1', codes[0])).toBe('recovery');
      expect(await service.verifyCode('user-1', codes[0])).toBeNull();
    });

    it('leaves exactly 10 stored hashes and a full count', async () => {
      const { recoveryCodes } = await enable();
      await service.verifyCode('user-1', recoveryCodes[0]);

      await service.regenerateRecoveryCodes('user-1');

      expect(rowsOf('recoveryCode', 'user-1')).toHaveLength(10);
      expect((await service.status('user-1')).recoveryCodesLeft).toBe(10);
    });

    it('does not store the codes themselves', async () => {
      await enable();

      const codes = await service.regenerateRecoveryCodes('user-1');

      const dump = JSON.stringify(rowsOf('recoveryCode', 'user-1'));
      codes.forEach((code) => {
        expect(dump).not.toContain(code);
        expect(dump).not.toContain(code.replace('-', ''));
      });
    });

    it('does not touch the recovery codes of another user', async () => {
      await enable('user-1');
      const other = await enable('user-2');

      await service.regenerateRecoveryCodes('user-1');

      expect(await service.verifyCode('user-2', other.recoveryCodes[0])).toBe(
        'recovery',
      );
    });

    it('throws when 2FA is off', async () => {
      await expect(service.regenerateRecoveryCodes('user-1')).rejects.toThrow();
      expect(rowsOf('recoveryCode', 'user-1')).toHaveLength(0);
    });

    it('throws while setup is not confirmed', async () => {
      await service.beginSetup('user-1');

      await expect(service.regenerateRecoveryCodes('user-1')).rejects.toThrow();
      expect(rowsOf('recoveryCode', 'user-1')).toHaveLength(0);
    });
  });

  describe('createChallenge', () => {
    it('returns a raw token of 32 random bytes in base64url', async () => {
      expect(await service.createChallenge('user-1')).toMatch(
        /^[A-Za-z0-9_-]{43}$/,
      );
    });

    it('returns a different token every time', async () => {
      const first = await service.createChallenge('user-1');
      const second = await service.createChallenge('user-2');

      expect(first).not.toBe(second);
    });

    it('stores only the SHA-256 hash, never the raw token', async () => {
      const raw = await service.createChallenge('user-1');

      const [row] = rowsOf('twoFactorChallenge', 'user-1');
      expect(row.tokenHash).toBe(sha256(raw));
      expect(JSON.stringify(tables.twoFactorChallenge.rows)).not.toContain(raw);
    });

    it('is valid for 5 minutes and starts with no attempts', async () => {
      await service.createChallenge('user-1');

      const [row] = rowsOf('twoFactorChallenge', 'user-1');
      expect((row.expiresAt as Date).getTime()).toBe(
        NOW.getTime() + CHALLENGE_TTL_MS,
      );
      expect(row.attempts).toBe(0);
      expect(row.usedAt).toBeNull();
    });

    it('replaces the open challenges of the same user', async () => {
      const first = await service.createChallenge('user-1');
      const second = await service.createChallenge('user-1');

      expect(rowsOf('twoFactorChallenge', 'user-1')).toHaveLength(1);
      expect(await service.consumeChallenge(first)).toBeNull();
      expect(await service.consumeChallenge(second)).toEqual({
        userId: 'user-1',
      });
    });

    it('leaves the challenges of other users alone', async () => {
      const other = await service.createChallenge('user-2');

      await service.createChallenge('user-1');
      await service.createChallenge('user-1');

      expect(await service.consumeChallenge(other)).toEqual({
        userId: 'user-2',
      });
    });
  });

  describe('consumeChallenge', () => {
    it('returns the user once and null the second time', async () => {
      const raw = await service.createChallenge('user-1');

      expect(await service.consumeChallenge(raw)).toEqual({ userId: 'user-1' });
      expect(await service.consumeChallenge(raw)).toBeNull();
    });

    it('marks the challenge as used', async () => {
      const raw = await service.createChallenge('user-1');

      await service.consumeChallenge(raw);

      expect(rowsOf('twoFactorChallenge', 'user-1')[0].usedAt).toEqual(NOW);
    });

    it.each(['', 'unknown', 'x'.repeat(43)])(
      'returns null for the unknown token %j',
      async (raw) => {
        await service.createChallenge('user-1');

        expect(await service.consumeChallenge(raw)).toBeNull();
      },
    );

    it('works until the 5 minutes are over', async () => {
      const raw = await service.createChallenge('user-1');

      advance(CHALLENGE_TTL_MS - 1000);

      expect(await service.consumeChallenge(raw)).toEqual({ userId: 'user-1' });
    });

    it('returns null for an expired challenge', async () => {
      const raw = await service.createChallenge('user-1');

      advance(CHALLENGE_TTL_MS + 1000);

      expect(await service.consumeChallenge(raw)).toBeNull();
    });

    it('accepts only one of two parallel calls', async () => {
      const raw = await service.createChallenge('user-1');

      const results = await Promise.all([
        service.consumeChallenge(raw),
        service.consumeChallenge(raw),
      ]);

      expect(results.filter((r) => r !== null)).toHaveLength(1);
      expect(results.filter((r) => r === null)).toHaveLength(1);
    });
  });

  describe('recordFailure', () => {
    it('counts the attempt and keeps the challenge usable', async () => {
      const raw = await service.createChallenge('user-1');

      await service.recordFailure(raw);

      const [row] = rowsOf('twoFactorChallenge', 'user-1');
      expect(row.attempts).toBe(1);
      expect(row.usedAt).toBeNull();
      expect(await service.consumeChallenge(raw)).toEqual({ userId: 'user-1' });
    });

    it(`still allows the challenge after ${MAX_ATTEMPTS - 1} failures`, async () => {
      const raw = await service.createChallenge('user-1');

      for (let i = 0; i < MAX_ATTEMPTS - 1; i++) {
        await service.recordFailure(raw);
      }

      expect(await service.consumeChallenge(raw)).toEqual({ userId: 'user-1' });
    });

    it(`burns the challenge on the ${MAX_ATTEMPTS}th failure`, async () => {
      const raw = await service.createChallenge('user-1');

      for (let i = 0; i < MAX_ATTEMPTS; i++) {
        await service.recordFailure(raw);
      }

      expect(await service.consumeChallenge(raw)).toBeNull();
    });

    it('keeps it burned however many more failures follow', async () => {
      const raw = await service.createChallenge('user-1');

      for (let i = 0; i < MAX_ATTEMPTS + 3; i++) {
        await service.recordFailure(raw);
      }

      expect(await service.consumeChallenge(raw)).toBeNull();
    });

    it('does not throw for an unknown token and changes nothing', async () => {
      await service.createChallenge('user-1');

      await expect(service.recordFailure('unknown')).resolves.not.toThrow();

      expect(rowsOf('twoFactorChallenge', 'user-1')[0].attempts).toBe(0);
    });

    it('does not count against another challenge', async () => {
      const first = await service.createChallenge('user-1');
      const second = await service.createChallenge('user-2');

      for (let i = 0; i < MAX_ATTEMPTS; i++) {
        await service.recordFailure(first);
      }

      expect(await service.consumeChallenge(first)).toBeNull();
      expect(await service.consumeChallenge(second)).toEqual({
        userId: 'user-2',
      });
    });

    it('counts every failure under parallel calls', async () => {
      const raw = await service.createChallenge('user-1');

      await Promise.all(
        Array.from({ length: MAX_ATTEMPTS }, () => service.recordFailure(raw)),
      );

      expect(rowsOf('twoFactorChallenge', 'user-1')[0].attempts).toBe(
        MAX_ATTEMPTS,
      );
      expect(await service.consumeChallenge(raw)).toBeNull();
    });
  });
});
