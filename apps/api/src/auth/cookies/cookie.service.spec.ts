import type { ConfigService } from '@nestjs/config';
import type { CookieOptions, Response } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../../config/env.validation.js';
import { CookieService } from './cookie.service.js';

const DAY_MS = 86_400_000;

const make = (days = 7) => {
  const config = { get: vi.fn(() => days) };
  const service = new CookieService(
    config as unknown as ConfigService<Env, true>,
  );
  const cookie =
    vi.fn<(name: string, value: string, o: CookieOptions) => void>();
  const clearCookie = vi.fn<(name: string, o: CookieOptions) => void>();
  const res = { cookie, clearCookie } as unknown as Response;
  return { service, res, cookie, clearCookie, config };
};

const tokens = { accessToken: 'jwt', refreshToken: 'raw-refresh' };

describe('CookieService', () => {
  afterEach(() => vi.unstubAllEnvs());

  describe('setSession', () => {
    it('sets the access cookie: httpOnly, lax, path /, as long as the refresh token', () => {
      const { service, res, cookie, config } = make(7);

      service.setSession(res, tokens);

      expect(config.get).toHaveBeenCalledWith('REFRESH_TOKEN_TTL_DAYS', {
        infer: true,
      });
      expect(cookie).toHaveBeenCalledWith('access-token', 'jwt', {
        httpOnly: true,
        sameSite: 'lax',
        secure: false,
        path: '/',
        maxAge: 7 * DAY_MS,
      });
    });

    it('sets the refresh cookie only for /api/auth', () => {
      const { service, res, cookie } = make(3);

      service.setSession(res, tokens);

      expect(cookie).toHaveBeenCalledWith('refresh-token', 'raw-refresh', {
        httpOnly: true,
        sameSite: 'lax',
        secure: false,
        path: '/api/auth',
        maxAge: 3 * DAY_MS,
      });
    });

    it('marks both cookies Secure in production', () => {
      vi.stubEnv('NODE_ENV', 'production');
      const { service, res, cookie } = make();

      service.setSession(res, tokens);

      expect(cookie).toHaveBeenCalledTimes(2);
      for (const [, , options] of cookie.mock.calls) {
        expect(options.secure).toBe(true);
      }
    });

    it('does not mark them Secure outside production', () => {
      vi.stubEnv('NODE_ENV', 'development');
      const { service, res, cookie } = make();

      service.setSession(res, tokens);

      for (const [, , options] of cookie.mock.calls) {
        expect(options.secure).toBe(false);
      }
    });
  });

  describe('setChallenge', () => {
    it('sets the challenge cookie only for /api/auth, for 5 minutes', () => {
      const { service, res, cookie } = make();

      service.setChallenge(res, 'raw-challenge');

      expect(cookie).toHaveBeenCalledTimes(1);
      expect(cookie).toHaveBeenCalledWith('mfa-challenge', 'raw-challenge', {
        httpOnly: true,
        sameSite: 'lax',
        secure: false,
        path: '/api/auth',
        maxAge: 5 * 60 * 1000,
      });
    });

    it('marks it Secure in production only', () => {
      vi.stubEnv('NODE_ENV', 'production');
      const prod = make();
      prod.service.setChallenge(prod.res, 'raw');
      expect(prod.cookie.mock.calls[0][2].secure).toBe(true);

      vi.stubEnv('NODE_ENV', 'development');
      const dev = make();
      dev.service.setChallenge(dev.res, 'raw');
      expect(dev.cookie.mock.calls[0][2].secure).toBe(false);
    });
  });

  describe('clearChallenge', () => {
    it('clears it with the same path, sameSite and secure as when set', () => {
      vi.stubEnv('NODE_ENV', 'production');
      const { service, res, cookie, clearCookie } = make();

      service.setChallenge(res, 'raw');
      service.clearChallenge(res);

      expect(clearCookie).toHaveBeenCalledTimes(1);
      const [name, options] = clearCookie.mock.calls[0];
      expect(name).toBe('mfa-challenge');
      expect(options).toEqual({
        ...cookie.mock.calls[0][2],
        maxAge: undefined,
      });
    });
  });

  describe('clearSession', () => {
    it('clears all three cookies with the same path, sameSite and secure as when set', () => {
      vi.stubEnv('NODE_ENV', 'production');
      const { service, res, cookie, clearCookie } = make();

      service.setSession(res, tokens);
      service.setChallenge(res, 'raw');
      service.clearSession(res);

      const setOptions = new Map(
        cookie.mock.calls.map(([name, , options]) => [name, options]),
      );
      expect(clearCookie).toHaveBeenCalledTimes(3);
      for (const [name, options] of clearCookie.mock.calls) {
        expect(options).toEqual({ ...setOptions.get(name), maxAge: undefined });
      }
      expect(clearCookie.mock.calls.map(([name]) => name)).toEqual([
        'access-token',
        'refresh-token',
        'mfa-challenge',
      ]);
    });

    it('keeps the challenge cookie with keepChallenge', () => {
      const { service, res, clearCookie } = make();

      service.clearSession(res, { keepChallenge: true });

      expect(clearCookie.mock.calls.map(([name]) => name)).toEqual([
        'access-token',
        'refresh-token',
      ]);
    });
  });

  it('keeps the access cookie name', () => {
    expect(CookieService.tokenKey).toBe('access-token');
  });

  it('has the challenge cookie name', () => {
    expect(CookieService.challengeKey).toBe('mfa-challenge');
  });
});
