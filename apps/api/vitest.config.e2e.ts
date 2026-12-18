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
      // Fixed key for specs (32 bytes of 0x01, base64). Not a real secret.
      TOTP_ENCRYPTION_KEY: 'AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=',
    },
  },
});
