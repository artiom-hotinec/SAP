import { UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { JwtService } from '@nestjs/jwt';
import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../../config/env.validation.js';
import { UserRole } from '../../generated/prisma/enums.js';
import { AuthGuard } from './auth.guard.js';
import { CookieService } from '../cookies/cookie.service.js';
import type { AccessTokenDenylistService } from '../../access-token-denylist/access-token-denylist.service.js';

function setup(verified: unknown, revoked: boolean | Error = false) {
  const verifyAsync = vi.fn<(token: string, o: object) => Promise<unknown>>();
  if (verified instanceof Error) verifyAsync.mockRejectedValue(verified);
  else verifyAsync.mockResolvedValue(verified);

  const isRevoked = vi.fn<AccessTokenDenylistService['isRevoked']>();
  if (revoked instanceof Error) isRevoked.mockRejectedValue(revoked);
  else isRevoked.mockResolvedValue(revoked);

  const config = { get: vi.fn().mockReturnValue('secret') };
  const guard = new AuthGuard(
    { verifyAsync } as unknown as JwtService,
    config as unknown as ConfigService<Env, true>,
    { isRevoked } as unknown as AccessTokenDenylistService,
  );

  const req: Record<string, unknown> = {
    cookies: { [CookieService.tokenKey]: 'jwt' },
  };
  const ctx = {
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;

  return { guard, ctx, req, verifyAsync, isRevoked };
}

const payload = {
  id: 'u1',
  email: 'a@b.c',
  role: UserRole.PROVIDER,
  sid: 'family-1',
  iat: 100,
  exp: 200,
};

describe('AuthGuard', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('puts the verified payload, including the role, on req.session', async () => {
    const payload = {
      id: 'u1',
      email: 'a@b.c',
      role: UserRole.PROVIDER,
      iat: 1,
      exp: 2,
    };
    const { guard, ctx, req, verifyAsync } = setup(payload);

    await expect(guard.canActivate(ctx)).resolves.toBe(true);

    expect(req.session).toEqual(payload);
    expect(verifyAsync).toHaveBeenCalledWith('jwt', { secret: 'secret' });
  });

  it('rejects a payload without a role with 401 and sets no session', async () => {
    const { guard, ctx, req } = setup({ id: 'u1', email: 'a@b.c' });

    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(req.session).toBeUndefined();
  });

  it('rejects an invalid token with 401', async () => {
    const { guard, ctx } = setup(new Error('jwt expired'));

    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects a request without the cookie with 401', async () => {
    const { guard, ctx, req, verifyAsync } = setup({});
    req.cookies = {};

    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(verifyAsync).not.toHaveBeenCalled();
  });

  describe('denylist', () => {
    it('asks the denylist with the sid, the user id and the iat of the token', async () => {
      const { guard, ctx, isRevoked } = setup(payload);

      await guard.canActivate(ctx);

      expect(isRevoked).toHaveBeenCalledWith({
        sid: 'family-1',
        userId: 'u1',
        iat: 100,
      });
    });

    it('rejects a revoked token with 401 and sets no session', async () => {
      const { guard, ctx, req } = setup(payload, true);

      await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(req.session).toBeUndefined();
    });

    it('does not ask the denylist about a token with a bad signature', async () => {
      const { guard, ctx, isRevoked } = setup(new Error('invalid signature'));

      await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(isRevoked).not.toHaveBeenCalled();
    });

    it('asks with an undefined sid for a token issued before sid existed', async () => {
      const withoutSid = { ...payload, sid: undefined };
      const { guard, ctx, isRevoked } = setup(withoutSid);

      await expect(guard.canActivate(ctx)).resolves.toBe(true);

      expect(isRevoked).toHaveBeenCalledWith({
        sid: undefined,
        userId: 'u1',
        iat: 100,
      });
    });

    describe('when the denylist throws', () => {
      it('lets the request through with the session set', async () => {
        vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
        const { guard, ctx, req } = setup(payload, new Error('redis down'));

        await expect(guard.canActivate(ctx)).resolves.toBe(true);

        expect(req.session).toEqual(payload);
      });

      it('logs one error for a run of failures, not one per request', async () => {
        const error = vi
          .spyOn(Logger.prototype, 'error')
          .mockImplementation(() => {});
        const { guard, ctx } = setup(payload, new Error('redis down'));

        await guard.canActivate(ctx);
        await guard.canActivate(ctx);
        await guard.canActivate(ctx);

        expect(error).toHaveBeenCalledTimes(1);
      });

      it('logs again after a successful check ended the outage', async () => {
        const error = vi
          .spyOn(Logger.prototype, 'error')
          .mockImplementation(() => {});
        const { guard, ctx, isRevoked } = setup(
          payload,
          new Error('redis down'),
        );

        await guard.canActivate(ctx);
        isRevoked.mockResolvedValue(false);
        await guard.canActivate(ctx);
        isRevoked.mockRejectedValue(new Error('redis down again'));
        await guard.canActivate(ctx);

        expect(error).toHaveBeenCalledTimes(2);
      });
    });
  });
});
