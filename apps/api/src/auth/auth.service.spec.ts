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

const setup = (
  overrides: {
    user?: unknown;
    dbUser?: unknown;
    twoFactorEnabled?: boolean;
  } = {},
) => {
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
    getUserById: vi.fn().mockResolvedValue({
      id: user.id,
      email: user.email,
      role: user.role,
    }),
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
    issue: vi
      .fn()
      .mockResolvedValue({ refreshToken: 'raw-refresh', familyId: 'family-1' }),
    rotate: vi.fn().mockResolvedValue({
      userId: 'user-1',
      refreshToken: 'new-refresh',
      familyId: 'family-1',
    }),
    revokeAllForUser: vi.fn().mockResolvedValue(undefined),
    revokeFamily: vi.fn().mockResolvedValue(undefined),
  };

  const twoFactorService = {
    status: vi.fn().mockResolvedValue({
      enabled: overrides.twoFactorEnabled ?? false,
      recoveryCodesLeft: 9,
    }),
    createChallenge: vi.fn().mockResolvedValue('raw-challenge'),
    claimAttempt: vi.fn().mockResolvedValue({ userId: 'user-1' }),
    verifyCode: vi.fn().mockResolvedValue('totp'),
    completeChallenge: vi.fn().mockResolvedValue(true),
  };
  const notifier = { recoveryCodeUsed: vi.fn().mockResolvedValue(undefined) };
  const denylist = {
    revokeSession: vi.fn().mockResolvedValue(undefined),
    revokeUser: vi.fn().mockResolvedValue(undefined),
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
    twoFactorService as never,
    notifier as never,
    denylist as never,
  );
  return {
    service,
    db,
    tx,
    jwtService,
    refreshTokenService,
    twoFactorService,
    notifier,
    passwordResetService,
    config,
    denylist,
  };
};

describe('AuthService', () => {
  describe('signIn', () => {
    it('signs a JWT with id, email, role and the sid that lives ACCESS_TOKEN_TTL_MINUTES', async () => {
      const { service, jwtService, config } = setup();

      await service.signIn(user.email, 'pw');

      expect(config.get).toHaveBeenCalledWith('ACCESS_TOKEN_TTL_MINUTES', {
        infer: true,
      });
      expect(jwtService.signAsync).toHaveBeenCalledWith(
        { id: 'user-1', email: 'a@b.c', role: 'PROVIDER', sid: 'family-1' },
        { expiresIn: 900 },
      );
    });

    it('puts the family id of the new refresh token in the JWT as sid', async () => {
      const { service, jwtService, refreshTokenService } = setup();
      refreshTokenService.issue.mockResolvedValue({
        refreshToken: 'raw-refresh',
        familyId: 'family-42',
      });

      await service.signIn(user.email, 'pw');

      expect(jwtService.signAsync).toHaveBeenCalledWith(
        expect.objectContaining({ sid: 'family-42' }),
        expect.anything(),
      );
    });

    it('issues a refresh token and returns both tokens', async () => {
      const { service, refreshTokenService } = setup();

      const result = await service.signIn(user.email, 'pw');

      expect(refreshTokenService.issue).toHaveBeenCalledWith('user-1');
      expect(result).toEqual({
        twoFactorRequired: false,
        accessToken: 'jwt',
        refreshToken: 'raw-refresh',
      });
    });

    it('does not create a challenge when 2FA is off', async () => {
      const { service, twoFactorService } = setup();

      await service.signIn(user.email, 'pw');

      expect(twoFactorService.status).toHaveBeenCalledWith('user-1');
      expect(twoFactorService.createChallenge).not.toHaveBeenCalled();
    });

    describe('with 2FA on', () => {
      it('returns the challenge instead of a session', async () => {
        const { service, twoFactorService } = setup({
          twoFactorEnabled: true,
        });

        const result = await service.signIn(user.email, 'pw');

        expect(twoFactorService.createChallenge).toHaveBeenCalledWith('user-1');
        expect(result).toEqual({
          twoFactorRequired: true,
          challenge: 'raw-challenge',
        });
      });

      it('signs no JWT and issues no refresh token', async () => {
        const { service, jwtService, refreshTokenService } = setup({
          twoFactorEnabled: true,
        });

        await service.signIn(user.email, 'pw');

        expect(jwtService.signAsync).not.toHaveBeenCalled();
        expect(refreshTokenService.issue).not.toHaveBeenCalled();
      });

      it('creates no challenge for an unknown user', async () => {
        const { service, twoFactorService } = setup({
          user: null,
          twoFactorEnabled: true,
        });

        await expect(service.signIn(user.email, 'pw')).rejects.toBeInstanceOf(
          UnauthorizedException,
        );
        expect(twoFactorService.createChallenge).not.toHaveBeenCalled();
      });

      it('creates no challenge for an unconfirmed email', async () => {
        const { service, twoFactorService } = setup({
          user: { ...user, emailVerifiedAt: null },
          twoFactorEnabled: true,
        });

        await expect(service.signIn(user.email, 'pw')).rejects.toBeInstanceOf(
          ForbiddenException,
        );
        expect(twoFactorService.createChallenge).not.toHaveBeenCalled();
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

  describe('completeTwoFactorLogin', () => {
    it('issues the same session as a plain sign-in', async () => {
      const { service, jwtService, refreshTokenService } = setup();

      const result = await service.completeTwoFactorLogin('raw-ch', '123456');

      expect(jwtService.signAsync).toHaveBeenCalledWith(
        { id: 'user-1', email: 'a@b.c', role: 'PROVIDER', sid: 'family-1' },
        { expiresIn: 900 },
      );
      expect(refreshTokenService.issue).toHaveBeenCalledWith('user-1');
      expect(result).toEqual({
        accessToken: 'jwt',
        refreshToken: 'raw-refresh',
      });
    });

    it('puts the family id of the new refresh token in the JWT as sid', async () => {
      const { service, jwtService, refreshTokenService } = setup();
      refreshTokenService.issue.mockResolvedValue({
        refreshToken: 'raw-refresh',
        familyId: 'family-42',
      });

      await service.completeTwoFactorLogin('raw-ch', '123456');

      expect(jwtService.signAsync).toHaveBeenCalledWith(
        expect.objectContaining({ sid: 'family-42' }),
        expect.anything(),
      );
    });

    it('claims an attempt first, then checks the code for the claimed user', async () => {
      const { service, twoFactorService } = setup();
      twoFactorService.claimAttempt.mockResolvedValue({ userId: 'user-1' });

      await service.completeTwoFactorLogin('raw-ch', '123456');

      expect(twoFactorService.claimAttempt).toHaveBeenCalledWith('raw-ch');
      expect(twoFactorService.verifyCode).toHaveBeenCalledWith(
        'user-1',
        '123456',
      );
      expect(
        twoFactorService.claimAttempt.mock.invocationCallOrder[0],
      ).toBeLessThan(twoFactorService.verifyCode.mock.invocationCallOrder[0]);
    });

    it('ends the challenge after a correct code', async () => {
      const { service, twoFactorService } = setup();

      await service.completeTwoFactorLogin('raw-ch', '123456');

      expect(twoFactorService.completeChallenge).toHaveBeenCalledWith('raw-ch');
    });

    describe('when the challenge cannot be claimed', () => {
      it('throws a plain 401 without a type and checks no code', async () => {
        const { service, twoFactorService, jwtService, refreshTokenService } =
          setup();
        twoFactorService.claimAttempt.mockResolvedValue(null);

        const error: unknown = await service
          .completeTwoFactorLogin('raw-ch', '123456')
          .catch((e: unknown) => e);

        expect(error).toBeInstanceOf(UnauthorizedException);
        expect(
          (error as UnauthorizedException).getResponse(),
        ).not.toHaveProperty('type');
        expect(twoFactorService.verifyCode).not.toHaveBeenCalled();
        expect(twoFactorService.completeChallenge).not.toHaveBeenCalled();
        expect(jwtService.signAsync).not.toHaveBeenCalled();
        expect(refreshTokenService.issue).not.toHaveBeenCalled();
      });
    });

    describe('when the code is wrong', () => {
      it('throws 401 invalid-2fa-code and keeps the challenge open', async () => {
        const { service, twoFactorService } = setup();
        twoFactorService.verifyCode.mockResolvedValue(null);

        const error: unknown = await service
          .completeTwoFactorLogin('raw-ch', '000000')
          .catch((e: unknown) => e);

        expect(error).toBeInstanceOf(UnauthorizedException);
        expect((error as UnauthorizedException).getResponse()).toMatchObject({
          type: 'invalid-2fa-code',
        });
        expect(twoFactorService.completeChallenge).not.toHaveBeenCalled();
      });

      it('issues no session and sends no notice', async () => {
        const {
          service,
          twoFactorService,
          jwtService,
          refreshTokenService,
          notifier,
        } = setup();
        twoFactorService.verifyCode.mockResolvedValue(null);

        await expect(
          service.completeTwoFactorLogin('raw-ch', '000000'),
        ).rejects.toBeInstanceOf(UnauthorizedException);

        expect(jwtService.signAsync).not.toHaveBeenCalled();
        expect(refreshTokenService.issue).not.toHaveBeenCalled();
        expect(notifier.recoveryCodeUsed).not.toHaveBeenCalled();
      });
    });

    describe('when the challenge was ended by a parallel request', () => {
      it('throws a plain 401 and issues no session', async () => {
        const { service, twoFactorService, jwtService, refreshTokenService } =
          setup();
        twoFactorService.completeChallenge.mockResolvedValue(false);

        const error: unknown = await service
          .completeTwoFactorLogin('raw-ch', '123456')
          .catch((e: unknown) => e);

        expect(error).toBeInstanceOf(UnauthorizedException);
        expect(
          (error as UnauthorizedException).getResponse(),
        ).not.toHaveProperty('type');
        expect(jwtService.signAsync).not.toHaveBeenCalled();
        expect(refreshTokenService.issue).not.toHaveBeenCalled();
      });
    });

    describe('recovery code', () => {
      it('sends the notice with the address and the codes left', async () => {
        const { service, twoFactorService, notifier } = setup();
        twoFactorService.verifyCode.mockResolvedValue('recovery');
        twoFactorService.status.mockResolvedValue({
          enabled: true,
          recoveryCodesLeft: 4,
        });

        await service.completeTwoFactorLogin('raw-ch', 'abcde-fghij');

        expect(notifier.recoveryCodeUsed).toHaveBeenCalledWith('a@b.c', 4);
      });

      it('sends no notice for a TOTP code', async () => {
        const { service, notifier } = setup();

        await service.completeTwoFactorLogin('raw-ch', '123456');

        expect(notifier.recoveryCodeUsed).not.toHaveBeenCalled();
      });

      it('sends the notice only after the challenge is ended', async () => {
        const { service, twoFactorService, notifier } = setup();
        twoFactorService.verifyCode.mockResolvedValue('recovery');
        twoFactorService.completeChallenge.mockResolvedValue(false);

        await expect(
          service.completeTwoFactorLogin('raw-ch', 'abcde-fghij'),
        ).rejects.toBeInstanceOf(UnauthorizedException);

        expect(notifier.recoveryCodeUsed).not.toHaveBeenCalled();
      });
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
        { id: 'user-1', email: 'a@b.c', role: 'SUPER_ADMIN', sid: 'family-1' },
        { expiresIn: 900 },
      );
      expect(result).toEqual({
        accessToken: 'jwt',
        refreshToken: 'new-refresh',
      });
    });

    it('keeps the family id of the rotated token as sid', async () => {
      const { service, jwtService, refreshTokenService } = setup();
      refreshTokenService.rotate.mockResolvedValue({
        userId: 'user-1',
        refreshToken: 'new-refresh',
        familyId: 'family-42',
      });

      await service.refresh('old-raw');

      expect(jwtService.signAsync).toHaveBeenCalledWith(
        expect.objectContaining({ sid: 'family-42' }),
        expect.anything(),
      );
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

    it('denies the user after the transaction has committed', async () => {
      const { service, db, denylist } = setup();
      const events: string[] = [];
      db.$transaction.mockImplementation(async (fn) => {
        const result = await fn({
          user: {
            update: vi.fn().mockResolvedValue({ email: user.email }),
            updateMany: vi.fn(),
          },
        });
        events.push('commit');
        return result;
      });
      denylist.revokeUser.mockImplementation(() => {
        events.push('deny');
        return Promise.resolve();
      });

      await service.resetPassword('token', 'long-enough-password');

      expect(denylist.revokeUser).toHaveBeenCalledWith('user-1');
      expect(events).toEqual(['commit', 'deny']);
    });

    it('denies nobody when the reset token is invalid', async () => {
      const { service, denylist, passwordResetService } = setup();
      passwordResetService.consume.mockRejectedValue(new Error('invalid'));

      await expect(
        service.resetPassword('bad', 'long-enough-password'),
      ).rejects.toThrow();
      expect(denylist.revokeUser).not.toHaveBeenCalled();
    });
  });

  describe('signOutAll', () => {
    it('revokes the refresh families, then denies the user', async () => {
      const { service, refreshTokenService, denylist } = setup();

      await service.signOutAll('user-1');

      expect(refreshTokenService.revokeAllForUser).toHaveBeenCalledWith(
        'user-1',
      );
      expect(denylist.revokeUser).toHaveBeenCalledWith('user-1');
      expect(
        refreshTokenService.revokeAllForUser.mock.invocationCallOrder[0],
      ).toBeLessThan(denylist.revokeUser.mock.invocationCallOrder[0]);
    });
  });

  describe('signOut', () => {
    it('revokes the family of the presented refresh token', async () => {
      const { service, refreshTokenService } = setup();

      await service.signOut('sid-1', 'raw-refresh');

      expect(refreshTokenService.revokeFamily).toHaveBeenCalledWith(
        'raw-refresh',
      );
    });

    it('denies the session of the access token after revoking the family', async () => {
      const { service, refreshTokenService, denylist } = setup();

      await service.signOut('sid-1', 'raw-refresh');

      expect(denylist.revokeSession).toHaveBeenCalledWith('sid-1');
      expect(
        refreshTokenService.revokeFamily.mock.invocationCallOrder[0],
      ).toBeLessThan(denylist.revokeSession.mock.invocationCallOrder[0]);
    });

    it('still denies the session without a refresh cookie', async () => {
      const { service, refreshTokenService, denylist } = setup();

      await service.signOut('sid-1', undefined);

      expect(refreshTokenService.revokeFamily).not.toHaveBeenCalled();
      expect(denylist.revokeSession).toHaveBeenCalledWith('sid-1');
    });

    it('denies nothing for a token without a sid', async () => {
      const { service, denylist } = setup();

      await service.signOut(undefined, 'raw-refresh');

      expect(denylist.revokeSession).not.toHaveBeenCalled();
    });

    it('does nothing without a refresh token and without a sid', async () => {
      const { service, refreshTokenService, denylist } = setup();

      await service.signOut(undefined, undefined);

      expect(refreshTokenService.revokeFamily).not.toHaveBeenCalled();
      expect(denylist.revokeSession).not.toHaveBeenCalled();
    });
  });
});
