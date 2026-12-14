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
  const service = new UserService(
    db as never,
    passwordService,
    refreshTokenService as never,
  );
  return { service, db, tx, refreshTokenService };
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

  it('starts no transaction and revokes nothing for a wrong current password', async () => {
    const { service, db, refreshTokenService } = setup(() => false);

    await expect(service.changePassword('user-1', dto)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(refreshTokenService.revokeAllForUser).not.toHaveBeenCalled();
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
