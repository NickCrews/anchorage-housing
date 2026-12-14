/**
 * Read-only DuckDB query service. It runs in a Cloudflare Container; the
 * Worker's Durable Object (packages/worker/src/sql-container.ts) is its only
 * client, and the container has no internet access.
 *
 *   GET  /health    200 once the server listens
 *   GET  /database  {"version": <id of the loaded database> | null}
 *   PUT  /database  body: the .duckdb file; header X-Database-Version: its id
 *   POST /query     {"sql": string, "maxRows": number} → QueryResult
 */

import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { openReadOnly, runQuery, type ReadOnlyDatabase } from './query.ts';

const PORT = Number(process.env.PORT ?? 8080);

let current: { version: string; db: ReadOnlyDatabase; dir: string } | null = null;
let loading: Promise<void> | null = null;

async function loadDatabase(req: IncomingMessage, version: string): Promise<void> {
  // DuckDB names the catalog after the file, so each version gets its own
  // directory and the catalog stays `anchorage_housing`.
  const dir = await mkdtemp(join(tmpdir(), 'db-'));
  const path = join(dir, 'anchorage_housing.duckdb');
  await pipeline(req, createWriteStream(path));
  const db = await openReadOnly(path);
  const previous = current;
  current = { version, db, dir };
  if (previous) {
    previous.db.close();
    await rm(previous.dir, { recursive: true, force: true });
  }
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of Readable.from(req)) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const path = new URL(req.url ?? '/', 'http://container').pathname;

  if (req.method === 'GET' && path === '/health') return send(res, 200, { ok: true });

  if (req.method === 'GET' && path === '/database') {
    return send(res, 200, { version: current?.version ?? null });
  }

  if (req.method === 'PUT' && path === '/database') {
    const version = req.headers['x-database-version'];
    if (typeof version !== 'string' || version === '') {
      return send(res, 400, { error: 'X-Database-Version header is required' });
    }
    // Concurrent loads of the same file would race on `current`.
    while (loading) await loading;
    if (current?.version === version) return send(res, 200, { version });
    loading = loadDatabase(req, version).finally(() => (loading = null));
    await loading;
    return send(res, 200, { version });
  }

  if (req.method === 'POST' && path === '/query') {
    if (!current) return send(res, 503, { error: 'No database is loaded' });
    const body = (await readJson(req)) as { sql?: unknown; maxRows?: unknown };
    if (typeof body.sql !== 'string' || typeof body.maxRows !== 'number') {
      return send(res, 400, { error: 'Expected {"sql": string, "maxRows": number}' });
    }
    try {
      return send(res, 200, await runQuery(current.db, body.sql, body.maxRows));
    } catch (err) {
      return send(res, 400, { error: err instanceof Error ? err.message : String(err) });
    }
  }

  send(res, 404, { error: 'Not found' });
}

createServer((req, res) => {
  handle(req, res).catch((err: unknown) => {
    console.error(err);
    if (!res.headersSent) send(res, 500, { error: String(err) });
  });
}).listen(PORT, () => console.log(`sql-server listening on ${PORT}`));
