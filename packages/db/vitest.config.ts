import {defineConfig} from 'vitest/config';

import {tags} from '../../vitest.tags.ts';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    pool: 'forks',
    // Many tests build a database from every migration, a few seconds each on a CI runner.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    tags,
  },
});
