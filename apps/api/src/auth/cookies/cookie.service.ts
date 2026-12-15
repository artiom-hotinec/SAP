import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CookieOptions, Response } from 'express';
import { Env } from '../../config/env.validation.js';

const DAY_MS = 24 * 60 * 60 * 1000; // 86_400_000

@Injectable()
export class CookieService {
  static tokenKey = 'access-token';
  static refreshKey = 'refresh-token';
  // Browser-visible path (Next rewrites /api/*), so the cookie only reaches auth routes.
  static refreshPath = '/api/auth';

  private readonly refreshMaxAgeMs: number;
  private readonly base: CookieOptions;

  constructor(config: ConfigService<Env, true>) {
    const days = config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true });
    this.refreshMaxAgeMs = days * DAY_MS;
    this.base = {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
    };
  }

  setSession(
    res: Response,
    {
      accessToken,
      refreshToken,
    }: { accessToken: string; refreshToken: string },
  ) {
    // The access cookie lives as long as the refresh one: proxy.ts only checks
    // that it exists, the JWT inside expires on its own.
    res.cookie(CookieService.tokenKey, accessToken, {
      ...this.base,
      path: '/',
      maxAge: this.refreshMaxAgeMs, // ms
    });
    res.cookie(CookieService.refreshKey, refreshToken, {
      ...this.base,
      path: CookieService.refreshPath,
      maxAge: this.refreshMaxAgeMs, // ms
    });
  }

  // clearCookie must repeat path/sameSite/secure, or the browser keeps the cookie.
  clearSession(res: Response) {
    res.clearCookie(CookieService.tokenKey, { ...this.base, path: '/' });
    res.clearCookie(CookieService.refreshKey, {
      ...this.base,
      path: CookieService.refreshPath,
    });
  }
}
