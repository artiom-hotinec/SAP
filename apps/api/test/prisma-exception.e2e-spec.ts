import { Test } from '@nestjs/testing';
import { Controller, Get, INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { Prisma } from './../src/generated/prisma/client.js';

/**
 * E2E contract for the global Prisma exception filter.
 *
 * A Prisma error that escapes a service is mapped by the filter registered
 * in AppModule (APP_FILTER), so these tests build the app from AppModule and
 * add a throwaway controller whose routes throw Prisma errors.
 *
 * -> P2025 -> 404 { statusCode, type: 'not-found' }
 * -> P2002 -> 409 { statusCode, type: 'unique-violation', fields }
 * -> unknown code -> 500, generic message, no DB details.
 */

const prismaError = (code: string, meta?: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError('Raw message about table "User"', {
    code,
    clientVersion: 'test',
    meta,
  });

@Controller('__test-prisma-errors')
class ThrowingController {
  @Get('not-found')
  notFound() {
    throw prismaError('P2025');
  }

  @Get('unique')
  unique() {
    throw prismaError('P2002', { target: ['email'] });
  }

  @Get('unknown')
  unknown() {
    throw prismaError('P9999');
  }
}

describe('Prisma exception filter (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ThrowingController],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());

  it('returns 404 not-found for P2025', async () => {
    const res = await http().get('/__test-prisma-errors/not-found').expect(404);

    expect(res.body).toEqual({ statusCode: 404, type: 'not-found' });
  });

  it('returns 409 unique-violation for P2002', async () => {
    const res = await http().get('/__test-prisma-errors/unique').expect(409);

    expect(res.body).toEqual({
      statusCode: 409,
      type: 'unique-violation',
      fields: ['email'],
    });
  });

  it('returns a generic 500 for an unknown code', async () => {
    const res = await http().get('/__test-prisma-errors/unknown').expect(500);

    expect(res.body).toEqual({
      statusCode: 500,
      message: 'Internal server error',
    });
  });
});
