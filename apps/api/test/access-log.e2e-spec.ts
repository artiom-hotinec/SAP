import type { MockInstance } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, Logger } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';

/**
 * E2E contract for the access log (written by the middleware on `finish`):
 *
 * - one line per request, including 401 from AuthGuard and 404 for unknown
 *   routes, which an interceptor would miss
 * - level follows the status (2xx log, 4xx warn)
 * - only the route pattern is logged: no query string, body, cookie or
 *   authorization value, and no raw URL for an unknown route
 *
 * No data is created, so there is nothing to clean up.
 */

describe('Access log (e2e)', () => {
  let app: INestApplication<App>;
  let log: MockInstance<Logger['log']>;
  let warn: MockInstance<Logger['log']>;
  let error: MockInstance<Logger['log']>;
  const http = () => request(app.getHttpServer());
  const allCalls = () => [
    ...log.mock.calls,
    ...warn.mock.calls,
    ...error.mock.calls,
  ];
  /** The access-log entries only: those carry a numeric `status` param. */
  const accessLines = (calls: unknown[][]) =>
    calls.filter(
      (c) => typeof c[1] === 'object' && c[1] !== null && 'status' in c[1],
    );

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('logs a successful request with log', async () => {
    await http().get('/').expect(200);

    const lines = accessLines(log.mock.calls);
    expect(lines).toHaveLength(1);
    expect(lines[0][1]).toMatchObject({
      method: 'GET',
      route: '/',
      status: 200,
    });
  });

  it('logs the 401 from AuthGuard with warn and the route pattern', async () => {
    await http().get('/user').expect(401);

    const lines = accessLines(warn.mock.calls);
    expect(lines).toHaveLength(1);
    expect(lines[0][1]).toMatchObject({
      method: 'GET',
      route: '/user',
      status: 401,
    });
    expect(lines[0][1]).not.toHaveProperty('userId');
  });

  it('logs the pattern of a parametrised route, not the real ids', async () => {
    const id = '6f1c2d3e-aaaa-4bbb-8ccc-111122223333';

    await http().get(`/patients/${id}/notes`).expect(401);

    const [line] = accessLines(warn.mock.calls);
    expect(line[1]).toMatchObject({ route: '/patients/:patientId/notes' });
    expect(JSON.stringify(allCalls())).not.toContain(id);
  });

  it('logs an unknown route as "unmatched" without its URL', async () => {
    await http().get('/no-such-route/secret-id').expect(404);

    const [line] = accessLines(warn.mock.calls);
    expect(line[1]).toMatchObject({ route: 'unmatched', status: 404 });
    expect(JSON.stringify(allCalls())).not.toContain('secret-id');
    expect(JSON.stringify(allCalls())).not.toContain('no-such-route');
  });

  it('never logs the query string, body, cookie or authorization', async () => {
    await http()
      .post('/patients?q=John%20Smith')
      .set('Cookie', 'access-token=secret-cookie-value')
      .set('Authorization', 'Bearer secret-bearer-value')
      .send({ firstName: 'Jane', email: 'jane@example.com' })
      .expect(401);

    const text = JSON.stringify(allCalls());
    for (const secret of [
      'John',
      'Smith',
      'Jane',
      'jane@example.com',
      'secret-cookie-value',
      'secret-bearer-value',
    ]) {
      expect(text).not.toContain(secret);
    }
    expect(accessLines(warn.mock.calls)).toHaveLength(1);
  });

  it('writes one line per request', async () => {
    await http().get('/');
    await http().get('/');
    await http().get('/user');

    expect(accessLines(allCalls() as unknown[][])).toHaveLength(3);
  });

  it('reports a duration', async () => {
    await http().get('/').expect(200);

    const [line] = accessLines(log.mock.calls);
    const { durationMs } = line[1] as { durationMs: number };
    expect(typeof durationMs).toBe('number');
    expect(durationMs).toBeGreaterThanOrEqual(0);
  });
});
