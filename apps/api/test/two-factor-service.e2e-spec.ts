import { Test, TestingModule } from '@nestjs/testing';
import { generateSync } from 'otplib';
import { AppModule } from '../src/app.module.js';
import { DbService } from '../src/db/db.service.js';
import { MailService } from '../src/mail/mail.service.js';
import { TwoFactorModule } from '../src/two-factor/two-factor.module.js';
import { TwoFactorService } from '../src/two-factor/two-factor.service.js';
import { FakeMailService } from './helpers/fake-mail.js';
import { createVerifiedUser } from './helpers/verified-user.js';

/**
 * E2E contract for `TwoFactorService` against the real database (written first,
 * TDD).
 *
 * The unit spec runs the service against an in-memory stand-in, which cannot
 * prove that a code, a recovery code or a challenge is claimed atomically.
 * This spec does, with parallel calls on real rows: of two calls with the same
 * credential exactly one wins. It also checks that the migration's tables
 * work with the service.
 *
 * No HTTP: the service is taken from the Nest module and called directly.
 * Every user this spec creates is removed afterwards (the 2FA rows go with
 * them by cascade).
 */

const PASSWORD = 'Str0ngPassw0rd!';

let counter = 0;
const uniqueEmail = () => `two-factor.${Date.now()}.${counter++}@example.com`;

/** The code an authenticator app shows `steps` steps from now (0 = current). */
const codeAt = (secret: string, steps = 0) =>
  generateSync({ secret, epoch: Date.now() / 1000 + steps * 30 });

describe('TwoFactorService (e2e)', () => {
  let moduleRef: TestingModule;
  let db: DbService;
  let service: TwoFactorService;
  const createdIds: string[] = [];

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppModule, TwoFactorModule],
    })
      .overrideProvider(MailService)
      .useValue(new FakeMailService())
      .compile();

    await moduleRef.init();
    db = moduleRef.get(DbService);
    service = moduleRef.get(TwoFactorService);
  });

  afterAll(async () => {
    await db.user.deleteMany({ where: { id: { in: createdIds } } });
    await moduleRef.close();
  });

  const newUser = async () => {
    const user = await createVerifiedUser(db, uniqueEmail(), PASSWORD);
    createdIds.push(user.id);
    return user.id;
  };

  /**
   * Sets 2FA up with the current code. The step of that code is used up, so
   * later calls in a test use the next step (`codeAt(secret, 1)`), which is
   * inside the accepted window.
   */
  const enable = async (userId: string) => {
    const { secret } = await service.beginSetup(userId);
    const recoveryCodes = await service.confirm(userId, codeAt(secret));
    expect(recoveryCodes).toHaveLength(10);
    return { secret, recoveryCodes: recoveryCodes! };
  };

  describe('setup and status', () => {
    it('enables 2FA and stores the rows the migration created', async () => {
      const userId = await newUser();

      const { secret } = await service.beginSetup(userId);
      const stored = await db.userTotp.findUniqueOrThrow({ where: { userId } });
      expect(stored.confirmedAt).toBeNull();
      expect(stored.secretEnc).toMatch(/^v1:/);
      expect(stored.secretEnc).not.toContain(secret);

      const codes = await service.confirm(userId, codeAt(secret));

      expect(codes).toHaveLength(10);
      expect(await service.status(userId)).toEqual({
        enabled: true,
        recoveryCodesLeft: 10,
      });
      expect(await db.recoveryCode.count({ where: { userId } })).toBe(10);
    });

    it('removes everything on disable', async () => {
      const userId = await newUser();
      await enable(userId);
      await service.createChallenge(userId);

      await service.disable(userId);

      expect(await db.userTotp.count({ where: { userId } })).toBe(0);
      expect(await db.recoveryCode.count({ where: { userId } })).toBe(0);
      expect(await db.twoFactorChallenge.count({ where: { userId } })).toBe(0);
    });

    it('removes the 2FA rows when the user is deleted', async () => {
      const user = await createVerifiedUser(db, uniqueEmail(), PASSWORD);
      await enable(user.id);
      await service.createChallenge(user.id);

      await db.user.delete({ where: { id: user.id } });

      expect(await db.userTotp.count({ where: { userId: user.id } })).toBe(0);
      expect(await db.recoveryCode.count({ where: { userId: user.id } })).toBe(
        0,
      );
      expect(
        await db.twoFactorChallenge.count({ where: { userId: user.id } }),
      ).toBe(0);
    });
  });

  describe('replay protection under parallel calls', () => {
    it('accepts the same TOTP code only once', async () => {
      const userId = await newUser();
      const { secret } = await enable(userId);
      const code = codeAt(secret, 1);

      const results = await Promise.all([
        service.verifyCode(userId, code),
        service.verifyCode(userId, code),
        service.verifyCode(userId, code),
      ]);

      expect(results.filter((r) => r === 'totp')).toHaveLength(1);
      expect(results.filter((r) => r === null)).toHaveLength(2);
    });

    it('does not accept the same code again afterwards', async () => {
      const userId = await newUser();
      const { secret } = await enable(userId);
      const code = codeAt(secret, 1);

      expect(await service.verifyCode(userId, code)).toBe('totp');
      expect(await service.verifyCode(userId, code)).toBeNull();
    });

    it('rejects the code that confirmed the setup', async () => {
      const userId = await newUser();
      const { secret } = await service.beginSetup(userId);
      const code = codeAt(secret);
      await service.confirm(userId, code);

      expect(await service.verifyCode(userId, code)).toBeNull();
    });

    it('accepts the same recovery code only once', async () => {
      const userId = await newUser();
      const { recoveryCodes } = await enable(userId);

      const results = await Promise.all([
        service.verifyCode(userId, recoveryCodes[0]),
        service.verifyCode(userId, recoveryCodes[0]),
        service.verifyCode(userId, recoveryCodes[0]),
      ]);

      expect(results.filter((r) => r === 'recovery')).toHaveLength(1);
      expect(results.filter((r) => r === null)).toHaveLength(2);
      expect(await service.status(userId)).toEqual({
        enabled: true,
        recoveryCodesLeft: 9,
      });
    });

    it('lets different recovery codes through in parallel', async () => {
      const userId = await newUser();
      const { recoveryCodes } = await enable(userId);

      const results = await Promise.all([
        service.verifyCode(userId, recoveryCodes[0]),
        service.verifyCode(userId, recoveryCodes[1]),
      ]);

      expect(results).toEqual(['recovery', 'recovery']);
    });

    it('never lets an earlier step overwrite a later one', async () => {
      const userId = await newUser();
      const { secret } = await enable(userId);

      await service.verifyCode(userId, codeAt(secret, 1));

      expect(await service.verifyCode(userId, codeAt(secret, 0))).toBeNull();
      const row = await db.userTotp.findUniqueOrThrow({ where: { userId } });
      expect(row.lastUsedStep).toBe(Math.floor(Date.now() / 30000) + 1);
    });
  });

  describe('challenges under parallel calls', () => {
    it('consumes a challenge only once', async () => {
      const userId = await newUser();
      const raw = await service.createChallenge(userId);

      const results = await Promise.all([
        service.consumeChallenge(raw),
        service.consumeChallenge(raw),
        service.consumeChallenge(raw),
      ]);

      expect(results.filter((r) => r !== null)).toEqual([{ userId }]);
    });

    it('replaces the open challenge of the same user', async () => {
      const userId = await newUser();
      const first = await service.createChallenge(userId);
      const second = await service.createChallenge(userId);

      expect(await db.twoFactorChallenge.count({ where: { userId } })).toBe(1);
      expect(await service.consumeChallenge(first)).toBeNull();
      expect(await service.consumeChallenge(second)).toEqual({ userId });
    });

    it('counts every failure when they arrive together and burns the challenge', async () => {
      const userId = await newUser();
      const raw = await service.createChallenge(userId);

      await Promise.all(
        Array.from({ length: 5 }, () => service.recordFailure(raw)),
      );

      const row = await db.twoFactorChallenge.findFirstOrThrow({
        where: { userId },
      });
      expect(row.attempts).toBe(5);
      expect(await service.consumeChallenge(raw)).toBeNull();
    });

    it('stores only the hash of the token', async () => {
      const userId = await newUser();
      const raw = await service.createChallenge(userId);

      const row = await db.twoFactorChallenge.findFirstOrThrow({
        where: { userId },
      });

      expect(row.tokenHash).not.toBe(raw);
      expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    });
  });
});
