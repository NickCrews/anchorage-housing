import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

import {defineConfig} from 'vitest/config';

// HUD_API_TOKEN, as `pnpm scrape` reads it.
const envFile = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    pool: 'forks',
    tags: [
      {name: 'network', description: 'Makes requests to the HUD User API.', timeout: 120_000},
      {name: 'hud-api-key', description: 'Needs a HUD User API token in HUD_API_TOKEN.'},
    ],
  },
});
