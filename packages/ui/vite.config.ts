import {createReadStream, existsSync, readFileSync, statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {defineConfig, type Plugin, type PreviewServer, type ViteDevServer} from 'vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';

const DB_FILE = 'anchorage_housing.duckdb';
const DB_PATH = fileURLToPath(new URL(`../../data/${DB_FILE}`, import.meta.url));
const MISSING_DB = `${DB_PATH} not found: run a scrape or download the published database into data/`;

const JOURNAL = fileURLToPath(new URL('../db/drizzle/meta/_journal.json', import.meta.url));

/** The newest migration's timestamp, which names the tables and views this build reads. */
const databaseSchema = (): string => {
  const {entries} = JSON.parse(readFileSync(JOURNAL, 'utf8')) as {entries: {when: number}[]};
  return String(Math.max(...entries.map(({when}) => when)));
};

/**
 * Serves the repo's `data/anchorage_housing.duckdb` at `<base>anchorage_housing.duckdb`
 * in dev and preview, read on every request so a reload shows the latest
 * scrape. In production the Worker serves that path from R2.
 */
function serveDatabase(): Plugin {
  const serve = (server: ViteDevServer | PreviewServer) => {
    server.middlewares.use(`${server.config.base}${DB_FILE}`, (req, res) => {
      if (!existsSync(DB_PATH)) {
        res.statusCode = 404;
        res.end(MISSING_DB);
        return;
      }
      const { size, mtimeMs } = statSync(DB_PATH);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Length', size);
      // As the Worker does, so the browser can tell whether its copy is current.
      res.setHeader('ETag', `"${size}-${Math.round(mtimeMs)}"`);
      if (req.method === 'HEAD') return void res.end();
      createReadStream(DB_PATH).pipe(res);
    });
  };
  return {name: 'serve-database', configureServer: serve, configurePreviewServer: serve};
}

export default defineConfig({
  plugins: [react(), tailwindcss(), serveDatabase()],
  define: {__DATABASE_SCHEMA__: JSON.stringify(databaseSchema())},
});
