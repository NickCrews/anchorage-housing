import {defineConfig} from 'vitest/config';

import {tags} from '../../vitest.tags.ts';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    pool: 'forks',
    tags,
    // The address tests read the live Muni sources, paced and retried.
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
