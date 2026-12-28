import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { CookieService } from '../cookies/cookie.service.js';
import type { GetSessionInfoDto } from '../dto.js';
import { Env } from '../../config/env.validation.js';
import { ConfigService } from '@nestjs/config';
import { AccessTokenDenylistService } from '../../access-token-denylist/access-token-denylist.service.js';

@Injectable()
export class AuthGuard implements CanActivate {
  private readonly logger = new Logger(AuthGuard.name);
  private denylistDown = false;

  constructor(
    private jwtService: JwtService,
    private config: ConfigService<Env, true>,
    private denylist: AccessTokenDenylistService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<Request>();
    const cookies = req.cookies as Record<string, string | undefined>;
    const token = cookies[CookieService.tokenKey];

    if (!token) {
      throw new UnauthorizedException();
    }

    try {
      const sessionInfo = await this.jwtService.verifyAsync<GetSessionInfoDto>(
        token,
        {
          // secret: process.env.JWT_SECRET,
          secret: this.config.get('JWT_SECRET'),
        },
      );

      if (typeof sessionInfo.role !== 'string') {
        throw new UnauthorizedException();
      }

      const revoked = await this.isRevoked(sessionInfo);
      if (revoked) throw new UnauthorizedException();

      req['session'] = sessionInfo;
    } catch {
      throw new UnauthorizedException();
    }

    return true;
  }

  private async isRevoked(s: GetSessionInfoDto): Promise<boolean> {
    try {
      const revoked = await this.denylist.isRevoked({
        sid: s.sid, // undefined for tokens issued before sid existed
        userId: s.id,
        iat: s.iat,
      });
      this.denylistDown = false; // a success ends the outage window
      return revoked;
    } catch {
      if (!this.denylistDown) {
        this.denylistDown = true;
        this.logger.error('access token denylist unavailable, failing open');
      }
      return false; // fail open: the request continues
    }
  }
}
