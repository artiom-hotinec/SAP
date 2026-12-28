import { Logger } from '@nestjs/common';
import type { MockInstance } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation.js';
import { RedisService, type RedisClient } from './redis.service.js';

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
});

const createService = (
  client: ReturnType<typeof createFakeClient>,
  prefix = 'sap:',
) =>
  new RedisService(
    createConfig({ REDIS_URL: URL, REDIS_KEY_PREFIX: prefix }),
    client as unknown as RedisClient,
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
