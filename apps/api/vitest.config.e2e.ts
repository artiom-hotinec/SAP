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
    env: { THROTTLE_ENABLED: 'false' },
  },
});
