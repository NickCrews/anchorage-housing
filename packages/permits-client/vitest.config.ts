import {defineConfig} from 'vitest/config';

import {tags} from '../../vitest.tags.ts';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    pool: 'forks',
    tags,
    // The tests download real reports from muni.org, paced at 1/s, and
    // parse them; a 429 waits up to a minute before its retry.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
