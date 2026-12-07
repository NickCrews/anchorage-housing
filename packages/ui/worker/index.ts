/**
 * Worker in front of the viewer's static assets (see wrangler.jsonc).
 *
 * - Redirects www.anchoragehousing.info to the bare domain.
 * - Serves `/anchorage_housing.duckdb` from R2: at ~66 MB it is over the
 *   25 MiB per-file limit for Workers static assets. The deploy workflow
 *   uploads it after each source scrape.
 * - Passes every other request to the static assets.
 */

interface Env {
  ASSETS: Fetcher;
  DB_BUCKET: R2Bucket;
}

const CANONICAL_HOST = 'anchoragehousing.info';
const DB_KEY = 'anchorage_housing.duckdb';

// The database changes about three times a day, once per source scrape.
// Browsers revalidate with the ETag after five minutes.
const DB_CACHE_CONTROL = 'public, max-age=300';

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);

    if (url.hostname === `www.${CANONICAL_HOST}`) {
      url.hostname = CANONICAL_HOST;
      return Response.redirect(url.toString(), 301);
    }

    if (url.pathname === `/${DB_KEY}`) {
      return serveDatabase(request, env);
    }

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;

async function serveDatabase(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', {status: 405, headers: {Allow: 'GET, HEAD'}});
  }

  const object = await env.DB_BUCKET.get(DB_KEY, {
    onlyIf: request.headers,
    range: request.headers,
  });
  if (object === null) {
    return new Response(`${DB_KEY} not found`, {status: 404});
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('ETag', object.httpEtag);
  headers.set('Cache-Control', DB_CACHE_CONTROL);
  headers.set('Accept-Ranges', 'bytes');
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/octet-stream');

  // A failed If-None-Match / If-Modified-Since precondition returns the
  // object's metadata without a body.
  if (!('body' in object)) {
    return new Response(null, {status: 304, headers});
  }

  const range = object.range;
  if (range && request.headers.has('Range')) {
    const offset = 'offset' in range && range.offset !== undefined ? range.offset
      : 'suffix' in range ? object.size - range.suffix : 0;
    const length = 'length' in range && range.length !== undefined ? range.length : object.size - offset;
    headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${object.size}`);
    headers.set('Content-Length', String(length));
    return new Response(request.method === 'HEAD' ? null : object.body, {status: 206, headers});
  }

  headers.set('Content-Length', String(object.size));
  return new Response(request.method === 'HEAD' ? null : object.body, {headers});
}
