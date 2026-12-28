import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Specs share one DB and some assert on global row counts.
    fileParallelism: false,
    // Rate limiting would 429 the many requests other specs send from one
    // address; test/rate-limiting.e2e-spec.ts sets its own value.
    env: {
      THROTTLE_ENABLED: 'false',
      // Specs assert on fresh counts; test/stats-cache.e2e-spec.ts turns it on.
      STATS_CACHE_TTL_SECONDS: '0',
      // Redis off, whatever the developer's .env says: no denylist or cache
      // unless a spec turns it on (stats-cache, access-token-revocation).
      REDIS_URL: '',
      // Fixed key for specs (32 bytes of 0x01, base64). Not a real secret.
      TOTP_ENCRYPTION_KEY: 'AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=',
    },
  },
});
