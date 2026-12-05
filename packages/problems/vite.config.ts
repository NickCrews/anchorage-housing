import {createReadStream, existsSync, statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {defineConfig, type Plugin} from 'vite';
import react from '@vitejs/plugin-react';

const DB_FILE = 'anchorage_housing.duckdb';
const DB_PATH = fileURLToPath(new URL(`../../data/${DB_FILE}`, import.meta.url));

/**
 * Serves the repo's `data/anchorage_housing.duckdb` at `/anchorage_housing.duckdb` in
 * dev, read on every request so a reload shows the latest scrape. In
 * production the Worker serves that path from the `latest-data` release.
 */
function serveDatabase(): Plugin {
  return {
    name: 'serve-database',
    configureServer(server) {
      server.middlewares.use(`/${DB_FILE}`, (_req, res) => {
        if (!existsSync(DB_PATH)) {
          res.statusCode = 404;
          res.end(`${DB_PATH} not found: run a scrape or download the latest-data release into data/`);
          return;
        }
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Length', statSync(DB_PATH).size);
        createReadStream(DB_PATH).pipe(res);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), serveDatabase()],
});
