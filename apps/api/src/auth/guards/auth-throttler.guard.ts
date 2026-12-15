import {
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  ThrottlerRequest,
  ThrottlerStorage,
} from '@nestjs/throttler';
import { Env } from '../../config/env.validation.js';
import type {
  ThrottlerLimitDetail,
  ThrottlerModuleOptions,
} from '@nestjs/throttler';
import { Reflector } from '@nestjs/core';

@Injectable()
export class AuthThrottlerGuard extends ThrottlerGuard {
  private readonly limitMultiplier: number;

  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
    config: ConfigService<Env, true>,
  ) {
    super(options, storageService, reflector);
    this.limitMultiplier = config.get('THROTTLE_LIMIT_MULTIPLIER', {
      infer: true,
    });
  }

  protected handleRequest(requestProps: ThrottlerRequest): Promise<boolean> {
    return super.handleRequest({
      ...requestProps,
      limit: Math.max(1, Math.ceil(requestProps.limit * this.limitMultiplier)),
    });
  }

  protected throwThrottlingException(
    context: ExecutionContext,
    throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<void> {
    const { res } = this.getRequestResponse(context);
    this.setResponseHeader(
      res,
      'Retry-After',
      throttlerLimitDetail.timeToBlockExpire,
    );

    throw new HttpException(
      { type: 'too-many-requests' },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
