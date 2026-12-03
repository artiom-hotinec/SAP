import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { runWithRequestId } from './request-context.js';

const VALID_ID = /^[A-Za-z0-9._-]{1,64}$/;

// Swagger UI and the OpenAPI YAML are noise; compare the path without the query.
const SKIPPED = /^\/api\/docs(?:-yaml)?(?:\/|$)/;

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  private readonly logger = new Logger('HTTP');

  use(req: Request & { id?: string }, res: Response, next: NextFunction) {
    const incoming = req.headers['x-request-id'];
    const id =
      typeof incoming === 'string' && VALID_ID.test(incoming)
        ? incoming
        : randomUUID();
    req.id = id;
    res.setHeader('x-request-id', id);

    const path = (req.originalUrl ?? '').split('?')[0];
    if (!SKIPPED.test(path)) {
      const startedAt = performance.now();

      res.on('finish', () => {
        const status = res.statusCode;
        // const route = req.route?.path ?? 'unmatched';
        const matched = (req.route as { path?: unknown } | undefined)?.path;
        const route = typeof matched === 'string' ? matched : 'unmatched';
        const durationMs = Math.round(performance.now() - startedAt);
        const params = {
          method: req.method,
          route,
          status,
          durationMs,
          ...(req.session && { userId: req.session.id }),
        };
        const level = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'log';

        // 'finish' may not run inside the request's async context, so re-enter it.
        runWithRequestId(id, () =>
          this.logger[level](
            `${req.method} ${route} ${status} ${durationMs}ms`,
            params,
          ),
        );
      });
    }

    runWithRequestId(id, () => next());
  }
}
