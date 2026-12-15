import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { CookieService } from '../cookies/cookie.service.js';
import type { GetSessionInfoDto } from '../dto.js';
import { Env } from '../../config/env.validation.js';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private jwtService: JwtService,
    private config: ConfigService<Env, true>,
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

      req['session'] = sessionInfo;
    } catch {
      throw new UnauthorizedException();
    }

    return true;
  }
}
