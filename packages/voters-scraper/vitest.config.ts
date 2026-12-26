import {defineConfig} from 'vitest/config';

import {tags} from '../../vitest.tags.ts';

export default defineConfig({
  test: {
    // Tests build a database from every migration, a few seconds each on a CI runner.
    testTimeout: 30_000,
    hookTimeout: 60_000,
    include: ['test/**/*.test.ts'],
    pool: 'forks',
    tags,
  },
});
