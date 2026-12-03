import { ConsoleLogger, Logger } from '@nestjs/common';
import { runWithRequestId } from '../request-context/request-context.js';
import { AppLogger, resolveLogLevels } from './app.logger.js';

/** Captures everything the logger writes to stdout and stderr. */
const captureOutput = () => {
  const lines: string[] = [];
  const record = (chunk: string | Uint8Array) => {
    lines.push(String(chunk));
    return true;
  };
  const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(record);
  const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(record);
  return {
    lines,
    text: () => lines.join(''),
    restore: () => {
      stdout.mockRestore();
      stderr.mockRestore();
    },
  };
};

describe('AppLogger', () => {
  let output: ReturnType<typeof captureOutput>;

  beforeEach(() => {
    output = captureOutput();
  });

  afterEach(() => {
    output.restore();
  });

  describe('json output (production)', () => {
    const logger = () => new AppLogger({ json: true });
    const parse = () =>
      output.lines.map((l) => JSON.parse(l) as Record<string, unknown>);

    it('adds requestId inside a request', () => {
      runWithRequestId('req-1', () => logger().log('hello', 'Ctx'));

      expect(parse()).toEqual([
        expect.objectContaining({
          message: 'hello',
          context: 'Ctx',
          requestId: 'req-1',
        }),
      ]);
    });

    it('adds nothing outside a request', () => {
      logger().log('hello', 'Ctx');

      const [entry] = parse();
      expect(entry.message).toBe('hello');
      expect(entry).not.toHaveProperty('requestId');
    });

    it.each(['log', 'warn', 'error', 'debug', 'verbose', 'fatal'] as const)(
      'adds requestId to %s lines',
      (level) => {
        runWithRequestId('req-2', () => logger()[level]('msg'));

        expect(parse()[0]).toMatchObject({ level, requestId: 'req-2' });
      },
    );

    it('keeps the stack of an error line and still adds requestId', () => {
      runWithRequestId('req-3', () =>
        logger().error('boom', 'Error: boom\n    at x (file.ts:1:1)', 'Ctx'),
      );

      expect(parse()[0]).toMatchObject({
        message: 'boom',
        stack: expect.stringContaining('Error: boom') as string,
        requestId: 'req-3',
      });
    });

    it('does not mix up requests that overlap in time', async () => {
      const l = logger();
      await Promise.all([
        new Promise<void>((resolve) =>
          runWithRequestId('slow', () =>
            setTimeout(() => {
              l.log('a');
              resolve();
            }, 15),
          ),
        ),
        new Promise<void>((resolve) =>
          runWithRequestId('fast', () =>
            setTimeout(() => {
              l.log('b');
              resolve();
            }, 1),
          ),
        ),
      ]);

      const byMessage: Record<string, unknown> = Object.fromEntries(
        parse().map((e): [string, unknown] => [String(e.message), e.requestId]),
      );
      expect(byMessage).toEqual({ a: 'slow', b: 'fast' });
    });

    it('does not leak the ID into a line logged after the request', () => {
      runWithRequestId('req-4', () => undefined);
      logger().log('after');

      expect(parse()[0]).not.toHaveProperty('requestId');
    });
  });

  describe('text output (development)', () => {
    const logger = () => new AppLogger({ colors: false });

    it('shows the requestId inside a request', () => {
      runWithRequestId('req-text', () => logger().log('hello', 'Ctx'));

      expect(output.text()).toContain('req-text');
      expect(output.text()).toContain('hello');
    });

    it('shows no requestId outside a request', () => {
      logger().log('hello', 'Ctx');

      expect(output.text()).toContain('hello');
      expect(output.text()).not.toMatch(/req-/);
    });
  });

  describe('log levels', () => {
    it('hides log lines but keeps warn lines when LOG_LEVEL=warn', () => {
      const l = new AppLogger({ logLevels: resolveLogLevels('warn') });

      l.log('hidden');
      l.debug('hidden too');
      l.warn('shown');
      l.error('shown too');

      expect(output.text()).not.toContain('hidden');
      expect(output.text()).toContain('shown');
      expect(output.text()).toContain('shown too');
    });
  });

  it('lets other classes keep using Nest Logger with the request ID', () => {
    Logger.overrideLogger(new AppLogger({ json: true }));
    try {
      runWithRequestId('req-nest', () =>
        new Logger('PrismaExceptionFilter').error('db failed'),
      );

      expect(JSON.parse(output.lines[0])).toMatchObject({
        context: 'PrismaExceptionFilter',
        requestId: 'req-nest',
      });
    } finally {
      Logger.overrideLogger(new ConsoleLogger());
    }
  });
});

describe('resolveLogLevels', () => {
  it.each([
    ['error', ['fatal', 'error']],
    ['warn', ['fatal', 'error', 'warn']],
    ['log', ['fatal', 'error', 'warn', 'log']],
    ['debug', ['fatal', 'error', 'warn', 'log', 'debug']],
    ['verbose', ['fatal', 'error', 'warn', 'log', 'debug', 'verbose']],
  ])('LOG_LEVEL=%s enables %j', (level, expected) => {
    expect(resolveLogLevels(level as 'error')).toEqual(expected);
  });
});
