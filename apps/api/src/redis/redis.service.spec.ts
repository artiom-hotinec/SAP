import { Logger } from '@nestjs/common';
import type { MockInstance } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation.js';
import { RedisService } from './redis.service.js';

const URL = 'redis://localhost:6379';

const createConfig = (values: Partial<Record<keyof Env, unknown>>) =>
  ({
    get: (key: keyof Env) => values[key],
  }) as unknown as ConfigService<Env, true>;

const createFakeClient = () => ({
  get: vi.fn(),
  set: vi.fn(),
  del: vi.fn(),
  quit: vi.fn().mockResolvedValue('OK'),
  mget: vi.fn(),
  eval: vi.fn(),
});

const createService = (
  client: ReturnType<typeof createFakeClient>,
  prefix = 'sap:',
) =>
  new RedisService(
    createConfig({ REDIS_URL: URL, REDIS_KEY_PREFIX: prefix }),
    client,
  );

describe('RedisService', () => {
  let warnLog: MockInstance<Logger['warn']>;
  let errorLog: MockInstance<Logger['error']>;

  beforeEach(() => {
    warnLog = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('without REDIS_URL', () => {
    const createDisabled = () =>
      new RedisService(createConfig({ REDIS_KEY_PREFIX: 'sap:' }));

    it('reports that it is disabled', () => {
      expect(createDisabled().isEnabled()).toBe(false);
    });

    it('get returns null', async () => {
      await expect(createDisabled().get('stats:global')).resolves.toBeNull();
    });

    it('set and del resolve without doing anything', async () => {
      const service = createDisabled();

      await expect(service.set('k', 'v', 60)).resolves.toBeUndefined();
      await expect(service.del('k')).resolves.toBeUndefined();
    });

    it('does not log anything', async () => {
      const service = createDisabled();

      await service.get('k');
      await service.set('k', 'v');
      await service.del('k');

      expect(warnLog).not.toHaveBeenCalled();
      expect(errorLog).not.toHaveBeenCalled();
    });

    it('closes without error', async () => {
      await expect(createDisabled().onModuleDestroy()).resolves.toBeUndefined();
    });
  });

  describe('with REDIS_URL', () => {
    it('reports that it is enabled', () => {
      expect(createService(createFakeClient()).isEnabled()).toBe(true);
    });

    it('get reads the prefixed key and returns the value', async () => {
      const client = createFakeClient();
      client.get.mockResolvedValue('{"patients":3}');

      const value = await createService(client).get('stats:global');

      expect(client.get).toHaveBeenCalledWith('sap:stats:global');
      expect(value).toBe('{"patients":3}');
    });

    it('get returns null for a missing key', async () => {
      const client = createFakeClient();
      client.get.mockResolvedValue(null);

      await expect(createService(client).get('missing')).resolves.toBeNull();
    });

    it('set stores the prefixed key with an expiry in seconds', async () => {
      const client = createFakeClient();
      client.set.mockResolvedValue('OK');

      await createService(client).set('stats:global', 'v', 60);

      expect(client.set).toHaveBeenCalledWith(
        'sap:stats:global',
        'v',
        'EX',
        60,
      );
    });

    it('set without a ttl stores the key without an expiry', async () => {
      const client = createFakeClient();
      client.set.mockResolvedValue('OK');

      await createService(client).set('k', 'v');

      expect(client.set).toHaveBeenCalledWith('sap:k', 'v');
    });

    it('del removes the prefixed key', async () => {
      const client = createFakeClient();
      client.del.mockResolvedValue(1);

      await createService(client).del('k');

      expect(client.del).toHaveBeenCalledWith('sap:k');
    });

    it('uses the configured prefix', async () => {
      const client = createFakeClient();
      client.get.mockResolvedValue(null);

      await createService(client, 'staging:').get('k');

      expect(client.get).toHaveBeenCalledWith('staging:k');
    });

    it('quits the client when the module is destroyed', async () => {
      const client = createFakeClient();

      await createService(client).onModuleDestroy();

      expect(client.quit).toHaveBeenCalledTimes(1);
    });

    describe('when Redis fails', () => {
      it('get returns null and logs a warning', async () => {
        const client = createFakeClient();
        client.get.mockRejectedValue(new Error('connection refused'));

        await expect(createService(client).get('k')).resolves.toBeNull();
        expect(warnLog).toHaveBeenCalledTimes(1);
      });

      it('set resolves and logs a warning', async () => {
        const client = createFakeClient();
        client.set.mockRejectedValue(new Error('connection refused'));

        await expect(
          createService(client).set('k', 'v', 60),
        ).resolves.toBeUndefined();
        expect(warnLog).toHaveBeenCalledTimes(1);
      });

      it('del resolves and logs a warning', async () => {
        const client = createFakeClient();
        client.del.mockRejectedValue(new Error('connection refused'));

        await expect(createService(client).del('k')).resolves.toBeUndefined();
        expect(warnLog).toHaveBeenCalledTimes(1);
      });

      it('never puts the key or the value in the log', async () => {
        const client = createFakeClient();
        client.set.mockRejectedValue(new Error('boom'));

        await createService(client).set('deny:user:secret-id', 'secret-value');

        const logged = JSON.stringify(warnLog.mock.calls);
        expect(logged).not.toContain('secret-id');
        expect(logged).not.toContain('secret-value');
      });

      it('close does not throw when quit fails', async () => {
        const client = createFakeClient();
        client.quit.mockRejectedValue(new Error('already closed'));

        await expect(
          createService(client).onModuleDestroy(),
        ).resolves.toBeUndefined();
      });
    });
  });

  describe('hit (fixed-window counter for the rate limits)', () => {
    it('runs one atomic script on the prefixed key with the window in ms', async () => {
      const client = createFakeClient();
      client.eval.mockResolvedValue([1, 60_000]);

      await createService(client).hit('throttle:default:198.18.0.1', 60_000);

      expect(client.eval).toHaveBeenCalledTimes(1);
      const [script, numKeys, key, ttl] = client.eval.mock
        .calls[0] as unknown[];
      expect(typeof script).toBe('string');
      expect(numKeys).toBe(1);
      expect(key).toBe('sap:throttle:default:198.18.0.1');
      expect(Number(ttl)).toBe(60_000);
    });

    it('answers the hit count and the milliseconds left', async () => {
      const client = createFakeClient();
      client.eval.mockResolvedValue([4, 41_200]);

      await expect(createService(client).hit('k', 60_000)).resolves.toEqual({
        hits: 4,
        ttlMs: 41_200,
      });
    });

    it('lets the Redis error through, so the storage can fall back', async () => {
      const client = createFakeClient();
      client.eval.mockRejectedValue(new Error('Connection is closed.'));

      await expect(createService(client).hit('k', 60_000)).rejects.toThrow(
        'Connection is closed.',
      );
    });

    it('rejects when Redis is not configured (the storage checks isEnabled first)', async () => {
      const service = new RedisService(
        createConfig({ REDIS_KEY_PREFIX: 'sap:' }),
      );

      await expect(service.hit('k', 60_000)).rejects.toThrow();
    });
  });

  describe('startup warning', () => {
    const createDisabled = () =>
      new RedisService(createConfig({ REDIS_KEY_PREFIX: 'sap:' }));

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it('warns once in production without REDIS_URL', () => {
      vi.stubEnv('NODE_ENV', 'production');

      createDisabled().onModuleInit();

      expect(warnLog).toHaveBeenCalledTimes(1);
      expect(String(warnLog.mock.calls[0][0])).toContain('REDIS_URL');
    });

    it.each(['development', 'test'])(
      'stays silent in %s without REDIS_URL',
      (nodeEnv) => {
        vi.stubEnv('NODE_ENV', nodeEnv);

        createDisabled().onModuleInit();

        expect(warnLog).not.toHaveBeenCalled();
      },
    );

    it('stays silent in production when REDIS_URL is set', () => {
      vi.stubEnv('NODE_ENV', 'production');

      createService(createFakeClient()).onModuleInit();

      expect(warnLog).not.toHaveBeenCalled();
    });
  });
});
