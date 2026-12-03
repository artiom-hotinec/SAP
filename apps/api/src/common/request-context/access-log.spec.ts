import type { MockInstance } from 'vitest';
import { Logger } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import type { NextFunction, Request, Response } from 'express';
import { RequestIdMiddleware } from './request-id.middleware.js';

/**
 * The access log: one line per finished request, written by the middleware on
 * the response `finish` event. Shape the tests expect:
 *
 *   logger.<level>('<METHOD> <route> <status> <ms>ms', {
 *     method, route, status, durationMs, userId?   // requestId comes from AppLogger
 *   })
 */

type FakeReq = {
  method?: string;
  originalUrl?: string;
  route?: { path: string };
  session?: { id: string };
  [key: string]: unknown;
};

/** Runs a request through the middleware; call `finish()` to end the response. */
const request = (fake: FakeReq = {}) => {
  const req = {
    method: 'GET',
    originalUrl: '/patients',
    headers: {},
    ...fake,
  } as unknown as Request;
  const res = Object.assign(new EventEmitter(), {
    statusCode: 200,
    setHeader: vi.fn(),
  }) as unknown as Response & EventEmitter;

  new RequestIdMiddleware().use(req, res, (() => undefined) as NextFunction);

  return {
    req,
    finish: (status = 200) => {
      res.statusCode = status;
      res.emit('finish');
    },
  };
};

describe('access log', () => {
  let log: MockInstance<Logger['log']>;
  let warn: MockInstance<Logger['log']>;
  let error: MockInstance<Logger['log']>;

  beforeEach(() => {
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const allCalls = () => [
    ...log.mock.calls,
    ...warn.mock.calls,
    ...error.mock.calls,
  ];

  it('writes nothing until the response has finished', () => {
    request();

    expect(allCalls()).toHaveLength(0);
  });

  it('writes exactly one line when the response finishes', () => {
    const { finish } = request();

    finish(200);

    expect(allCalls()).toHaveLength(1);
  });

  it('logs method, route pattern and status', () => {
    const { finish } = request({
      method: 'POST',
      originalUrl: '/patients/6f1c/notes',
      route: { path: '/patients/:patientId/notes' },
    });

    finish(201);

    const [message, params] = log.mock.calls[0] as [string, object];
    expect(message).toContain('POST');
    expect(message).toContain('/patients/:patientId/notes');
    expect(message).toContain('201');
    expect(params).toMatchObject({
      method: 'POST',
      route: '/patients/:patientId/notes',
      status: 201,
    });
  });

  it('logs the route pattern, never the real URL or its ids', () => {
    const { finish } = request({
      originalUrl: '/patients/6f1c2d3e-aaaa-bbbb-cccc-111122223333/notes',
      route: { path: '/patients/:patientId/notes' },
    });

    finish(200);

    expect(JSON.stringify(allCalls())).not.toContain('6f1c2d3e');
  });

  it('never logs the query string', () => {
    const { finish } = request({
      originalUrl: '/patients?q=John%20Smith&sortBy=lastName',
      route: { path: '/patients' },
    });

    finish(200);

    const text = JSON.stringify(allCalls());
    expect(text).not.toContain('John');
    expect(text).not.toContain('Smith');
    expect(text).not.toContain('?');
    expect(text).not.toContain('sortBy');
  });

  it('never logs the body, cookies or the authorization header', () => {
    const { finish } = request({
      route: { path: '/auth/login' },
      method: 'POST',
      body: { email: 'jane@example.com', password: 'hunter2' },
      cookies: { 'access-token': 'secret-cookie-value' },
      headers: {
        authorization: 'Bearer secret-bearer-value',
        cookie: 'access-token=secret-cookie-value',
      },
    });

    finish(200);

    const text = JSON.stringify(allCalls());
    for (const secret of [
      'jane@example.com',
      'hunter2',
      'secret-cookie-value',
      'secret-bearer-value',
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it('logs "unmatched" instead of the raw URL when no route matched', () => {
    const { finish } = request({ originalUrl: '/no-such/secret-id?x=1' });

    finish(404);

    const [message, params] = warn.mock.calls[0] as [string, object];
    expect(params).toMatchObject({ route: 'unmatched', status: 404 });
    expect(message).toContain('unmatched');
    expect(JSON.stringify(allCalls())).not.toContain('secret-id');
  });

  describe('level by status', () => {
    it.each([200, 201, 204, 302, 304])('%i is logged with log', (status) => {
      request({ route: { path: '/x' } }).finish(status);

      expect(log).toHaveBeenCalledTimes(1);
      expect(warn).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
    });

    it.each([400, 401, 403, 404, 409])('%i is logged with warn', (status) => {
      request({ route: { path: '/x' } }).finish(status);

      expect(warn).toHaveBeenCalledTimes(1);
      expect(log).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
    });

    it.each([500, 502, 503])('%i is logged with error', (status) => {
      request({ route: { path: '/x' } }).finish(status);

      expect(error).toHaveBeenCalledTimes(1);
      expect(log).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    });
  });

  describe('userId', () => {
    it('is included when the request has a session', () => {
      const { finish } = request({
        route: { path: '/user' },
        session: { id: 'user-123' },
      });

      finish(200);

      expect(log.mock.calls[0][1]).toMatchObject({ userId: 'user-123' });
    });

    it('is left out when the request has no session', () => {
      request({ route: { path: '/user' } }).finish(401);

      expect(warn.mock.calls[0][1]).not.toHaveProperty('userId');
    });

    it('is read when the response finishes, after the guard has run', () => {
      const { req, finish } = request({ route: { path: '/user' } });

      (req as FakeReq).session = { id: 'set-by-guard' };
      finish(200);

      expect(log.mock.calls[0][1]).toMatchObject({ userId: 'set-by-guard' });
    });

    it('does not log the whole session payload', () => {
      const { finish } = request({
        route: { path: '/user' },
        session: { id: 'user-123', email: 'jane@example.com' } as {
          id: string;
        },
      });

      finish(200);

      expect(JSON.stringify(allCalls())).not.toContain('jane@example.com');
    });
  });

  describe('durationMs', () => {
    it('is the time between the request and the finish', () => {
      vi.useFakeTimers();
      const { finish } = request({ route: { path: '/x' } });

      vi.advanceTimersByTime(250);
      finish(200);

      const params = log.mock.calls[0][1] as { durationMs: number };
      expect(params.durationMs).toBeGreaterThanOrEqual(250);
      expect(params.durationMs).toBeLessThan(300);
    });

    it('is a non-negative number', () => {
      request({ route: { path: '/x' } }).finish(200);

      const params = log.mock.calls[0][1] as { durationMs: number };
      expect(typeof params.durationMs).toBe('number');
      expect(params.durationMs).toBeGreaterThanOrEqual(0);
    });
  });

  describe('skipped routes', () => {
    it.each([
      '/api/docs',
      '/api/docs/',
      '/api/docs/swagger-ui-bundle.js',
      '/api/docs-yaml',
      '/api/docs-yaml?download=1',
    ])('%s is not logged', (originalUrl) => {
      request({ originalUrl }).finish(200);

      expect(allCalls()).toHaveLength(0);
    });

    it('still sets the request ID header for a skipped route', () => {
      const req = { method: 'GET', originalUrl: '/api/docs', headers: {} };
      const setHeader = vi.fn();
      const res = Object.assign(new EventEmitter(), { setHeader });

      new RequestIdMiddleware().use(
        req as unknown as Request,
        res as unknown as Response,
        (() => undefined) as NextFunction,
      );

      expect(setHeader).toHaveBeenCalledWith(
        'x-request-id',
        expect.any(String),
      );
    });

    it('does not skip a route that only looks similar', () => {
      request({
        originalUrl: '/api/documents',
        route: { path: '/api/documents' },
      }).finish(200);

      expect(log).toHaveBeenCalledTimes(1);
    });
  });
});
