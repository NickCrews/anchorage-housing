import {createReadStream, existsSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {defineConfig, type Plugin, type PreviewServer, type ViteDevServer} from 'vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';

import {siteCacheKey} from './siteCache/key.ts';

const SITE_CACHE = fileURLToPath(new URL('../../data/site-cache', import.meta.url));

/** Serves `data/site-cache/` in dev and preview. In production the Worker serves it from R2. */
function serveSiteCache(): Plugin {
  const serve = (server: ViteDevServer | PreviewServer) => {
    server.middlewares.use(`${server.config.base}site-cache`, (req, res) => {
      const file = join(SITE_CACHE, new URL(req.url ?? '/', 'http://localhost').pathname);
      if (existsSync(file)) return void createReadStream(file).pipe(res);
      res.statusCode = 404;
      res.end('Not found: run pnpm --filter @anchorage-housing/ui site-cache');
    });
  };
  return {name: 'serve-site-cache', configureServer: serve, configurePreviewServer: serve};
}

export default defineConfig({
  plugins: [react(), tailwindcss(), serveSiteCache()],
  define: {__SITE_CACHE_KEY__: JSON.stringify(siteCacheKey())},
});
