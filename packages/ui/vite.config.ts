import {createReadStream, existsSync, statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {defineConfig, type Plugin, type PreviewServer, type ViteDevServer} from 'vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';

const DB_FILE = 'anchorage_housing.duckdb';
const DB_PATH = fileURLToPath(new URL(`../../data/${DB_FILE}`, import.meta.url));
const MISSING_DB = `${DB_PATH} not found: run a scrape or download the published database into data/`;

/**
 * Serves the repo's `data/anchorage_housing.duckdb` at `<base>anchorage_housing.duckdb`
 * in dev and preview, read on every request so a reload shows the latest
 * scrape. In production the Worker serves that path from R2.
 */
function serveDatabase(): Plugin {
  const serve = (server: ViteDevServer | PreviewServer) => {
    server.middlewares.use(`${server.config.base}${DB_FILE}`, (_req, res) => {
      if (!existsSync(DB_PATH)) {
        res.statusCode = 404;
        res.end(MISSING_DB);
        return;
      }
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Length', statSync(DB_PATH).size);
      createReadStream(DB_PATH).pipe(res);
    });
  };
  return {name: 'serve-database', configureServer: serve, configurePreviewServer: serve};
}

export default defineConfig({
  plugins: [react(), tailwindcss(), serveDatabase()],
});
