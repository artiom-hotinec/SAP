import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service.js';

const user = {
  id: 'user-1',
  email: 'a@b.c',
  role: 'PROVIDER',
  salt: 'salt',
  passwordHash: 'hash',
  emailVerifiedAt: new Date(),
};

const setup = (overrides: { user?: unknown; dbUser?: unknown } = {}) => {
  const tx = { user: { update: vi.fn(), updateMany: vi.fn() } };
  tx.user.update.mockResolvedValue({ email: user.email });
  const db = {
    user: { findUnique: vi.fn().mockResolvedValue(overrides.dbUser ?? user) },
    $transaction: vi.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const userService = {
    findByEmail: vi
      .fn()
      .mockResolvedValue('user' in overrides ? overrides.user : user),
  };
  const passwordService = {
    getHash: vi.fn(() => 'hash'),
    getSalt: vi.fn(() => 'new-salt'),
  };
  const jwtService = { signAsync: vi.fn().mockResolvedValue('jwt') };
  const config = { get: vi.fn(() => 15) };
  const passwordResetService = { consume: vi.fn().mockResolvedValue('user-1') };
  const mailService = { send: vi.fn().mockResolvedValue(undefined) };
  const refreshTokenService = {
    issue: vi.fn().mockResolvedValue('raw-refresh'),
    rotate: vi
      .fn()
      .mockResolvedValue({ userId: 'user-1', refreshToken: 'new-refresh' }),
    revokeAllForUser: vi.fn().mockResolvedValue(undefined),
    revokeFamily: vi.fn().mockResolvedValue(undefined),
  };

  const service = new AuthService(
    db as never,
    userService as never,
    passwordService as never,
    jwtService as never,
    config as never,
    {} as never,
    mailService as never,
    passwordResetService as never,
    refreshTokenService as never,
  );
  return {
    service,
    db,
    tx,
    jwtService,
    refreshTokenService,
    passwordResetService,
    config,
  };
};

describe('AuthService', () => {
  describe('signIn', () => {
    it('signs a JWT with id, email and role that lives ACCESS_TOKEN_TTL_MINUTES', async () => {
      const { service, jwtService, config } = setup();

      await service.signIn(user.email, 'pw');

      expect(config.get).toHaveBeenCalledWith('ACCESS_TOKEN_TTL_MINUTES', {
        infer: true,
      });
      expect(jwtService.signAsync).toHaveBeenCalledWith(
        { id: 'user-1', email: 'a@b.c', role: 'PROVIDER' },
        { expiresIn: 900 },
      );
    });

    it('issues a refresh token and returns both tokens', async () => {
      const { service, refreshTokenService } = setup();

      const result = await service.signIn(user.email, 'pw');

      expect(refreshTokenService.issue).toHaveBeenCalledWith('user-1');
      expect(result).toEqual({
        accessToken: 'jwt',
        refreshToken: 'raw-refresh',
      });
    });

    it('issues no refresh token for an unknown user', async () => {
      const { service, refreshTokenService } = setup({ user: null });

      await expect(service.signIn(user.email, 'pw')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(refreshTokenService.issue).not.toHaveBeenCalled();
    });

    it('issues no refresh token for an unconfirmed email', async () => {
      const { service, refreshTokenService } = setup({
        user: { ...user, emailVerifiedAt: null },
      });

      await expect(service.signIn(user.email, 'pw')).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(refreshTokenService.issue).not.toHaveBeenCalled();
    });
  });

  describe('refresh', () => {
    it('rotates the token and signs a new JWT with the current role', async () => {
      const { service, refreshTokenService, jwtService } = setup({
        dbUser: { ...user, role: 'SUPER_ADMIN' },
      });

      const result = await service.refresh('old-raw');

      expect(refreshTokenService.rotate).toHaveBeenCalledWith('old-raw');
      expect(jwtService.signAsync).toHaveBeenCalledWith(
        { id: 'user-1', email: 'a@b.c', role: 'SUPER_ADMIN' },
        { expiresIn: 900 },
      );
      expect(result).toEqual({
        accessToken: 'jwt',
        refreshToken: 'new-refresh',
      });
    });

    it('lets the rotate error through and signs nothing', async () => {
      const { service, refreshTokenService, jwtService } = setup();
      refreshTokenService.rotate.mockRejectedValue(new UnauthorizedException());

      await expect(service.refresh('bad')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });

    it('revokes every session and answers 401 for a deleted user', async () => {
      const { service, db, refreshTokenService, jwtService } = setup();
      db.user.findUnique.mockResolvedValue(null);

      await expect(service.refresh('raw')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(refreshTokenService.revokeAllForUser).toHaveBeenCalledWith(
        'user-1',
      );
      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });

    it('revokes every session and answers 401 for an unconfirmed email', async () => {
      const { service, refreshTokenService } = setup({
        dbUser: { ...user, emailVerifiedAt: null },
      });

      await expect(service.refresh('raw')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(refreshTokenService.revokeAllForUser).toHaveBeenCalledWith(
        'user-1',
      );
    });
  });

  describe('resetPassword', () => {
    it('revokes all refresh tokens inside the same transaction', async () => {
      const { service, tx, refreshTokenService } = setup();

      await service.resetPassword('token', 'long-enough-password');

      expect(refreshTokenService.revokeAllForUser).toHaveBeenCalledWith(
        'user-1',
        tx,
      );
    });

    it('revokes nothing when the reset token is invalid', async () => {
      const { service, refreshTokenService, passwordResetService } = setup();
      passwordResetService.consume.mockRejectedValue(new Error('invalid'));

      await expect(
        service.resetPassword('bad', 'long-enough-password'),
      ).rejects.toThrow();
      expect(refreshTokenService.revokeAllForUser).not.toHaveBeenCalled();
    });
  });

  describe('signOut', () => {
    it('revokes the family of the presented refresh token', async () => {
      const { service, refreshTokenService } = setup();

      await service.signOut('raw-refresh');

      expect(refreshTokenService.revokeFamily).toHaveBeenCalledWith(
        'raw-refresh',
      );
    });

    it('does nothing without a refresh token', async () => {
      const { service, refreshTokenService } = setup();

      await service.signOut(undefined);

      expect(refreshTokenService.revokeFamily).not.toHaveBeenCalled();
    });
  });
});
