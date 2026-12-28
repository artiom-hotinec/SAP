import type { INestApplication } from '@nestjs/common';
import type { Redis } from 'ioredis';

/**
 * `RedisService` connects in the background (`onModuleInit` does not wait),
 * so a request sent right after `app.init()` can run before the connection
 * is ready and fall back to memory. Specs that test a real Redis wait here.
 * Does nothing when Redis is off.
 */
export async function waitForRedis(app: INestApplication, timeoutMs = 3000) {
  // Loaded here, not at the top: specs call `vi.resetModules()` before they
  // build the app, and `app.get` needs the class instance the app was built with.
  const { RedisService } = await import('../../src/redis/redis.service.js');
  const service = app.get(RedisService);
  if (!service.isEnabled()) return;

  const client = (service as unknown as { redis?: Redis }).redis;
  const deadline = Date.now() + timeoutMs;
  while (client && client.status !== 'ready') {
    if (Date.now() > deadline) throw new Error('Redis did not become ready');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
