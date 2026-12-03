import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';

/**
 * E2E contract for the request-ID middleware (applied to every route in
 * AppModule):
 *
 * - every response has an `x-request-id` header: public routes, 401 from
 *   AuthGuard and 404 for unknown routes alike
 * - a valid incoming `x-request-id` is echoed back unchanged
 * - a missing or malformed one is replaced by a generated UUID
 *
 * No data is created, so there is nothing to clean up.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('Request ID (e2e)', () => {
  let app: INestApplication<App>;
  const http = () => request(app.getHttpServer());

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

  it('adds a generated x-request-id to a public route', async () => {
    const res = await http().get('/').expect(200);

    expect(res.headers['x-request-id']).toMatch(UUID);
  });

  it('adds x-request-id to an unauthenticated 401', async () => {
    const res = await http().get('/user').expect(401);

    expect(res.headers['x-request-id']).toMatch(UUID);
  });

  it('adds x-request-id to a 404 for an unknown route', async () => {
    const res = await http().get('/no-such-route').expect(404);

    expect(res.headers['x-request-id']).toMatch(UUID);
  });

  it('returns a different generated ID for each request', async () => {
    const first = await http().get('/');
    const second = await http().get('/');

    expect(first.headers['x-request-id']).not.toBe(
      second.headers['x-request-id'],
    );
  });

  it('echoes a valid incoming x-request-id', async () => {
    const res = await http()
      .get('/')
      .set('x-request-id', 'client-req-123')
      .expect(200);

    expect(res.headers['x-request-id']).toBe('client-req-123');
  });

  it('echoes a valid incoming x-request-id on a 401', async () => {
    const res = await http()
      .get('/user')
      .set('x-request-id', 'client-req-123')
      .expect(401);

    expect(res.headers['x-request-id']).toBe('client-req-123');
  });

  it.each([
    ['too long', 'a'.repeat(65)],
    ['with a space', 'abc def'],
    ['with symbols', 'abc<script>'],
  ])('replaces a malformed incoming x-request-id: %s', async (_l, bad) => {
    const res = await http().get('/').set('x-request-id', bad).expect(200);

    expect(res.headers['x-request-id']).toMatch(UUID);
    expect(res.headers['x-request-id']).not.toBe(bad);
  });
});
