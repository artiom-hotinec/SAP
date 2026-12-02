import { ArgumentsHost, Logger } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaExceptionFilter } from './prisma-exception.filter.js';

const prismaError = (code: string, meta?: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError(
    'Raw Prisma message with table "User" and column "email"',
    { code, clientVersion: 'test', meta },
  );

/** A fake ArgumentsHost that records what the filter sends to the response. */
const fakeHost = () => {
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const host = {
    switchToHttp: () => ({ getResponse: () => ({ status }) }),
  } as unknown as ArgumentsHost;
  return { host, status, json };
};

describe('PrismaExceptionFilter', () => {
  let filter: PrismaExceptionFilter;
  let logError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    filter = new PrismaExceptionFilter();
    logError = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('maps P2002 to 409 unique-violation with the fields', () => {
    const { host, status, json } = fakeHost();

    filter.catch(prismaError('P2002', { target: ['email'] }), host);

    expect(status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith({
      statusCode: 409,
      type: 'unique-violation',
      fields: ['email'],
    });
  });

  it('returns empty fields for P2002 when Prisma gives no target', () => {
    // With the pg driver adapter, P2002 has no meta.target.
    const { host, json } = fakeHost();

    filter.catch(prismaError('P2002'), host);

    expect(json).toHaveBeenCalledWith({
      statusCode: 409,
      type: 'unique-violation',
      fields: [],
    });
  });

  it('maps P2025 to 404 not-found', () => {
    const { host, status, json } = fakeHost();

    filter.catch(prismaError('P2025'), host);

    expect(status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalledWith({
      statusCode: 404,
      type: 'not-found',
    });
  });

  it('maps P2003 to 409 foreign-key-violation', () => {
    const { host, status, json } = fakeHost();

    filter.catch(prismaError('P2003'), host);

    expect(status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith({
      statusCode: 409,
      type: 'foreign-key-violation',
    });
  });

  it('maps P2000 to 400 value-too-long', () => {
    const { host, status, json } = fakeHost();

    filter.catch(prismaError('P2000'), host);

    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith({
      statusCode: 400,
      type: 'value-too-long',
    });
  });

  it('maps an unknown code to a generic 500 without leaking DB details', () => {
    const { host, status, json } = fakeHost();

    filter.catch(prismaError('P9999', { table: 'User' }), host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      statusCode: 500,
      message: 'Internal server error',
    });
    const body = JSON.stringify(json.mock.calls[0][0]);
    expect(body).not.toMatch(/P9999|User|email/);
  });

  it('logs 5xx with the stack', () => {
    const { host } = fakeHost();
    const error = prismaError('P9999');

    filter.catch(error, host);

    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledWith(expect.any(String), error.stack);
  });

  it.each(['P2002', 'P2025', 'P2003', 'P2000'])(
    'does not log the 4xx mapped from %s',
    (code) => {
      const { host } = fakeHost();

      filter.catch(prismaError(code), host);

      expect(logError).not.toHaveBeenCalled();
    },
  );
});
