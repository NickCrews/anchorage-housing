/**
 * Routes every anchoragehousing.info request (see wrangler.jsonc):
 *
 * - www.anchoragehousing.info redirects to the bare domain.
 * - mcp.anchoragehousing.info/ is the SQL MCP server (mcp.ts).
 * - /anchorage_housing.duckdb is served from R2, where the source workflows
 *   publish it. It is over the 25 MiB per-file limit for static assets.
 *   Any origin may read it (CORS), so notebooks running in the browser, such
 *   as marimo's WebAssembly previews, can attach it.
 * - /site-cache/ is the site's tables, built from that database and also in R2.
 * - Everything else is the site's static assets.
 */

import type { Env } from './env.ts';
import { handleMcp } from './mcp.ts';

export { SqlContainer } from './sql-container.ts';

const CANONICAL_HOST = 'anchoragehousing.info';
const MCP_HOST = `mcp.${CANONICAL_HOST}`;
const DB_KEY = 'anchorage_housing.duckdb';

// The database changes about three times a day, once per source scrape.
// Browsers revalidate with the ETag after five minutes.
const DB_CACHE_CONTROL = 'public, max-age=300';

/** A version's tables never change; `latest.json`, which names the version to read, does. */
const siteCacheControl = (path: string) => (path.endsWith('/latest.json') ? 'no-cache' : 'public, max-age=31536000, immutable');

/** The files are public; a page on any origin may read them, ranges included. */
const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Range, If-None-Match, If-Modified-Since',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, ETag',
  'Access-Control-Max-Age': '86400',
};

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);

    if (url.hostname === `www.${CANONICAL_HOST}`) {
      url.hostname = CANONICAL_HOST;
      return Response.redirect(url.toString(), 301);
    }

    if (url.hostname === MCP_HOST) {
      if (url.pathname === '/') return handleMcp(request, env);
      return new Response(
        `This is the Anchorage housing SQL MCP server. Point an MCP client at https://${MCP_HOST}; ` +
          `see https://github.com/NickCrews/anchorage-housing#query-it-from-an-ai-agent`,
        { status: 404, headers: { 'Content-Type': 'text/plain' } },
      );
    }

    if (url.pathname === `/${DB_KEY}`) {
      return serveFile(request, env, DB_KEY, DB_CACHE_CONTROL);
    }
    if (url.pathname.startsWith('/site-cache/')) {
      return serveFile(request, env, url.pathname.slice(1), siteCacheControl(url.pathname));
    }

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;

/** Serves the object `key` of the R2 bucket. */
async function serveFile(request: Request, env: Env, key: string, cacheControl: string): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD, OPTIONS' } });
  }

  const object = await env.DB_BUCKET.get(key, {
    onlyIf: request.headers,
    range: request.headers,
  });
  if (object === null) {
    return new Response(`${key} not found`, { status: 404, headers: CORS_HEADERS });
  }

  const headers = new Headers(CORS_HEADERS);
  object.writeHttpMetadata(headers);
  headers.set('ETag', object.httpEtag);
  headers.set('Cache-Control', cacheControl);
  headers.set('Accept-Ranges', 'bytes');
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/octet-stream');

  // A failed If-None-Match / If-Modified-Since precondition returns the
  // object's metadata without a body.
  if (!('body' in object)) {
    return new Response(null, { status: 304, headers });
  }

  const range = object.range;
  if (range && request.headers.has('Range')) {
    const offset =
      'offset' in range && range.offset !== undefined
        ? range.offset
        : 'suffix' in range
          ? object.size - range.suffix
          : 0;
    const length = 'length' in range && range.length !== undefined ? range.length : object.size - offset;
    headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${object.size}`);
    headers.set('Content-Length', String(length));
    return new Response(request.method === 'HEAD' ? null : object.body, { status: 206, headers });
  }

  headers.set('Content-Length', String(object.size));
  return new Response(request.method === 'HEAD' ? null : object.body, { headers });
}
