import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

import {defineConfig} from 'vitest/config';

import {tags} from '../../vitest.tags.ts';

// HUD_API_TOKEN, as `pnpm scrape` reads it.
const envFile = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    pool: 'forks',
    // The first test to open a database applies every migration, which takes seconds on a CI runner.
    testTimeout: 30_000,
    hookTimeout: 60_000,
    tags,
  },
});
