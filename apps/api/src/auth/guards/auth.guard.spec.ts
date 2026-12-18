import { UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { JwtService } from '@nestjs/jwt';
import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../../config/env.validation.js';
import { UserRole } from '../../generated/prisma/enums.js';
import { AuthGuard } from './auth.guard.js';
import { CookieService } from '../cookies/cookie.service.js';

function setup(verified: unknown) {
  const verifyAsync = vi.fn<(token: string, o: object) => Promise<unknown>>();
  if (verified instanceof Error) verifyAsync.mockRejectedValue(verified);
  else verifyAsync.mockResolvedValue(verified);

  const config = { get: vi.fn().mockReturnValue('secret') };
  const guard = new AuthGuard(
    { verifyAsync } as unknown as JwtService,
    config as unknown as ConfigService<Env, true>,
  );

  const req: Record<string, unknown> = {
    cookies: { [CookieService.tokenKey]: 'jwt' },
  };
  const ctx = {
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;

  return { guard, ctx, req, verifyAsync };
}

describe('AuthGuard', () => {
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
});
