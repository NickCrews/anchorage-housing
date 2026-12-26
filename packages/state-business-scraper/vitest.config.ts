import {defineConfig} from 'vitest/config';

import {tags} from '../../vitest.tags.ts';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    pool: 'forks',
    tags,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
