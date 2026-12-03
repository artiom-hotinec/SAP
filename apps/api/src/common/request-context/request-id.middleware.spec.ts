import type { NextFunction, Request, Response } from 'express';
import { RequestIdMiddleware } from './request-id.middleware.js';
import { getRequestId } from './request-context.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Runs the middleware with a fake request and records what it did. */
const run = (incoming?: string | string[]) => {
  const req = {
    headers: incoming === undefined ? {} : { 'x-request-id': incoming },
  } as unknown as Request & { id?: string };
  const setHeader = vi.fn();
  const res = { setHeader, on: vi.fn() } as unknown as Response;
  let idInsideNext: string | undefined;
  const next = vi.fn(() => {
    idInsideNext = getRequestId();
  }) as unknown as NextFunction;

  new RequestIdMiddleware().use(req, res, next);

  return { req, setHeader, next, idInsideNext };
};

describe('RequestIdMiddleware', () => {
  it('reuses a valid incoming x-request-id', () => {
    const { req, setHeader, idInsideNext } = run('abc-123_DEF.456');

    expect(req.id).toBe('abc-123_DEF.456');
    expect(setHeader).toHaveBeenCalledWith('x-request-id', 'abc-123_DEF.456');
    expect(idInsideNext).toBe('abc-123_DEF.456');
  });

  it('accepts an ID of exactly 64 characters', () => {
    const id = 'a'.repeat(64);

    expect(run(id).req.id).toBe(id);
  });

  it('generates a UUID when the header is missing', () => {
    const { req, setHeader, idInsideNext } = run();

    expect(req.id).toMatch(UUID);
    expect(setHeader).toHaveBeenCalledWith('x-request-id', req.id);
    expect(idInsideNext).toBe(req.id);
  });

  it.each([
    ['empty', ''],
    ['too long (65 characters)', 'a'.repeat(65)],
    ['with a space', 'abc def'],
    ['with a newline (log injection)', 'abc\nfake log line'],
    ['with a comma (repeated header)', 'one, two'],
    ['with other symbols', 'abc<script>'],
  ])('replaces a malformed incoming ID: %s', (_label, bad) => {
    const { req, setHeader } = run(bad);

    expect(req.id).toMatch(UUID);
    expect(req.id).not.toBe(bad);
    expect(setHeader).toHaveBeenCalledWith('x-request-id', req.id);
  });

  it('replaces an array header value', () => {
    expect(run(['one', 'two']).req.id).toMatch(UUID);
  });

  it('generates a different ID for each request', () => {
    expect(run().req.id).not.toBe(run().req.id);
  });

  it('sets the header exactly once and calls next once', () => {
    const { setHeader, next } = run('abc');

    expect(setHeader).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('keeps concurrent requests apart', async () => {
    const seen: string[] = [];
    const handle = (id: string, delayMs: number) =>
      new Promise<void>((resolve) => {
        const req = { headers: { 'x-request-id': id } } as unknown as Request;
        const res = {
          setHeader: vi.fn(),
          on: vi.fn(),
        } as unknown as Response;
        new RequestIdMiddleware().use(req, res, () => {
          setTimeout(() => {
            seen.push(`${id}:${getRequestId()}`);
            resolve();
          }, delayMs);
        });
      });

    await Promise.all([handle('slow', 20), handle('fast', 1)]);

    expect(seen.sort()).toEqual(['fast:fast', 'slow:slow']);
  });
});

describe('getRequestId', () => {
  it('returns undefined outside a request', () => {
    expect(getRequestId()).toBeUndefined();
  });

  it('does not leak the ID after the middleware has finished', () => {
    run('abc');

    expect(getRequestId()).toBeUndefined();
  });
});
