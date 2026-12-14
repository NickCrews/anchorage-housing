import {defineConfig} from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    pool: 'forks',
    // connect() creates every view on each open, about 2 s.
    testTimeout: 20_000,
  },
});
