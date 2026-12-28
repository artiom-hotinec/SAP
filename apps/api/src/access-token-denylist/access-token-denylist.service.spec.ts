import { describe, expect, it, vi } from 'vitest';
import { AccessTokenDenylistService } from './access-token-denylist.service.js';

// The fake stands in for RedisService: keys arrive without the prefix and
// MGET answers from a plain map, so a test only says which keys exist.
const setup = (
  stored: Record<string, string> = {},
  options: { enabled?: boolean; mgetError?: Error } = {},
) => {
  const mget = vi.fn((keys: string[]) =>
    options.mgetError
      ? Promise.reject(options.mgetError)
      : Promise.resolve(keys.map((key) => stored[key] ?? null)),
  );
  const redis = {
    isEnabled: vi.fn(() => options.enabled ?? true),
    mget,
    set: vi.fn().mockResolvedValue(undefined),
  };
  const config = { get: vi.fn(() => 15) };

  return {
    service: new AccessTokenDenylistService(redis as never, config as never),
    mget,
    redis,
  };
};

const token = { sid: 'family-1', userId: 'user-1', iat: 1000 };

describe('AccessTokenDenylistService.isRevoked', () => {
  it('is false when nothing is denied', async () => {
    const { service } = setup();

    await expect(service.isRevoked(token)).resolves.toBe(false);
  });

  it('reads the session key and the user key in one MGET', async () => {
    const { service, mget } = setup();

    await service.isRevoked(token);

    expect(mget).toHaveBeenCalledTimes(1);
    expect(mget).toHaveBeenCalledWith([
      'deny:sid:family-1',
      'deny:user:user-1',
    ]);
  });

  describe('session key', () => {
    it('is true when the sid of the token is denied', async () => {
      const { service } = setup({ 'deny:sid:family-1': '1' });

      await expect(service.isRevoked(token)).resolves.toBe(true);
    });

    it('is false when another session of the same user is denied', async () => {
      const { service } = setup({ 'deny:sid:family-2': '1' });

      await expect(service.isRevoked(token)).resolves.toBe(false);
    });
  });

  describe('user marker', () => {
    it('is true when the token was issued before the marker', async () => {
      const { service } = setup({ 'deny:user:user-1': '1500' });

      await expect(service.isRevoked(token)).resolves.toBe(true);
    });

    it('is true when iat equals the marker (same-second edge)', async () => {
      const { service } = setup({ 'deny:user:user-1': '1000' });

      await expect(service.isRevoked(token)).resolves.toBe(true);
    });

    it('is false for a token issued after the marker', async () => {
      const { service } = setup({ 'deny:user:user-1': '999' });

      await expect(service.isRevoked(token)).resolves.toBe(false);
    });

    it('is false when the marker belongs to another user', async () => {
      const { service } = setup({ 'deny:user:user-2': '5000' });

      await expect(service.isRevoked(token)).resolves.toBe(false);
    });

    it('ignores a marker that is not a number', async () => {
      const { service } = setup({ 'deny:user:user-1': 'oops' });

      await expect(service.isRevoked(token)).resolves.toBe(false);
    });
  });

  describe('a token without sid (issued before the deploy)', () => {
    const old = { sid: undefined, userId: 'user-1', iat: 1000 };

    it('is not rejected when only a sid key exists', async () => {
      const { service } = setup({ 'deny:sid:family-1': '1' });

      await expect(service.isRevoked(old)).resolves.toBe(false);
    });

    it('asks only for the user key', async () => {
      const { service, mget } = setup();

      await service.isRevoked(old);

      expect(mget).toHaveBeenCalledWith(['deny:user:user-1']);
    });

    it('is still rejected by the user marker', async () => {
      const { service } = setup({ 'deny:user:user-1': '1500' });

      await expect(service.isRevoked(old)).resolves.toBe(true);
    });
  });

  describe('when Redis is disabled', () => {
    it('is false and reads nothing, whatever the keys say', async () => {
      const { service, mget } = setup(
        { 'deny:sid:family-1': '1', 'deny:user:user-1': '5000' },
        { enabled: false },
      );

      await expect(service.isRevoked(token)).resolves.toBe(false);
      expect(mget).not.toHaveBeenCalled();
    });
  });
});
