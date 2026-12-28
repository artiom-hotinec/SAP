import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { UserService } from './user.service.js';

const setup = (verify: (plain: string) => boolean) => {
  const tx = { user: { update: vi.fn().mockResolvedValue({}) } };
  const db = {
    user: {
      findFirstOrThrow: vi
        .fn()
        .mockResolvedValue({ passwordHash: 'old-hash', salt: 'old-salt' }),
    },
    $transaction: vi.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const passwordService = {
    verifyPassword: vi.fn((plain: string) => verify(plain)),
    getSalt: vi.fn(() => 'new-salt'),
    getHash: vi.fn(() => 'new-hash'),
  };
  const refreshTokenService = {
    revokeAllForUser: vi.fn().mockResolvedValue(undefined),
  };
  const twoFactorService = {
    status: vi.fn().mockResolvedValue({ enabled: false, recoveryCodesLeft: 0 }),
  };
  const denylist = { revokeUser: vi.fn().mockResolvedValue(undefined) };
  const service = new UserService(
    db as never,
    passwordService,
    refreshTokenService as never,
    twoFactorService as never,
    denylist as never,
  );
  return { service, db, tx, refreshTokenService, twoFactorService, denylist };
};

const dto = { oldPassword: 'old', newPassword: 'new-password' };

describe('UserService.changePassword', () => {
  it('updates the password and revokes all refresh tokens in one transaction', async () => {
    const { service, db, tx, refreshTokenService } = setup(
      (plain) => plain === 'old',
    );

    await service.changePassword('user-1', dto);

    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { passwordHash: 'new-hash', salt: 'new-salt' },
    });
    expect(refreshTokenService.revokeAllForUser).toHaveBeenCalledWith(
      'user-1',
      tx,
    );
  });

  it('denies the user after the transaction has committed', async () => {
    const { service, db, denylist } = setup((plain) => plain === 'old');
    const events: string[] = [];
    const run = db.$transaction.getMockImplementation()!;
    db.$transaction.mockImplementation(async (fn) => {
      const result = await run(fn);
      events.push('commit');
      return result;
    });
    denylist.revokeUser.mockImplementation(() => {
      events.push('deny');
      return Promise.resolve();
    });

    await service.changePassword('user-1', dto);

    expect(denylist.revokeUser).toHaveBeenCalledWith('user-1');
    expect(events).toEqual(['commit', 'deny']);
  });

  it('denies nobody when the transaction fails', async () => {
    const { service, db, denylist } = setup((plain) => plain === 'old');
    db.$transaction.mockRejectedValue(new Error('rolled back'));

    await expect(service.changePassword('user-1', dto)).rejects.toThrow(
      'rolled back',
    );
    expect(denylist.revokeUser).not.toHaveBeenCalled();
  });

  it('starts no transaction and revokes nothing for a wrong current password', async () => {
    const { service, db, refreshTokenService, denylist } = setup(() => false);

    await expect(service.changePassword('user-1', dto)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(refreshTokenService.revokeAllForUser).not.toHaveBeenCalled();
    expect(denylist.revokeUser).not.toHaveBeenCalled();
  });

  it('starts no transaction when the new password equals the current one', async () => {
    const { service, db, refreshTokenService } = setup(() => true);

    await expect(service.changePassword('user-1', dto)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(refreshTokenService.revokeAllForUser).not.toHaveBeenCalled();
  });
});

describe('UserService.getUserById', () => {
  const row = { id: 'user-1', email: 'a@example.com', role: 'USER' };

  it('reports 2FA off with no recovery codes', async () => {
    const { service, db } = setup(() => true);
    db.user.findFirstOrThrow.mockResolvedValue(row);

    await expect(service.getUserById('user-1')).resolves.toEqual({
      ...row,
      twoFactorEnabled: false,
      recoveryCodesLeft: 0,
    });
  });

  it('maps the status of the two-factor service', async () => {
    const { service, db, twoFactorService } = setup(() => true);
    db.user.findFirstOrThrow.mockResolvedValue(row);
    twoFactorService.status.mockResolvedValue({
      enabled: true,
      recoveryCodesLeft: 7,
    });

    const result = await service.getUserById('user-1');

    expect(result.twoFactorEnabled).toBe(true);
    expect(result.recoveryCodesLeft).toBe(7);
    expect(result).not.toHaveProperty('enabled');
  });

  it('asks for the status of the requested user and keeps the user fields', async () => {
    const { service, db, twoFactorService } = setup(() => true);
    db.user.findFirstOrThrow.mockResolvedValue(row);

    const result = await service.getUserById('user-1');

    expect(db.user.findFirstOrThrow).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'user-1' } }),
    );
    expect(twoFactorService.status).toHaveBeenCalledWith('user-1');
    expect(result).toMatchObject(row);
  });

  it('does not ask for the status when the user does not exist', async () => {
    const { service, db, twoFactorService } = setup(() => true);
    db.user.findFirstOrThrow.mockRejectedValue(new Error('not found'));

    await expect(service.getUserById('missing')).rejects.toThrow('not found');
    expect(twoFactorService.status).not.toHaveBeenCalled();
  });
});
