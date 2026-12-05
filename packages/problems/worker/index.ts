/**
 * Serves `/anchorage_housing.duckdb` from the repo's `latest-data` release. The
 * file is too big to deploy as a static asset (over 50 MB, against a 25 MiB limit),
 * and GitHub's release downloads send no CORS headers, so the page fetches it
 * through this Worker. Every other path is a static asset and never reaches
 * this code (`run_worker_first` in wrangler.jsonc).
 */

const RELEASE_URL = 'https://github.com/NickCrews/anchorage-housing/releases/download/latest-data/anchorage_housing.duckdb';

/** The scrapers publish once a day, so an hour-old copy is current enough. */
const MAX_AGE_SECONDS = 3600;

export default {
  async fetch(request): Promise<Response> {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    const upstream = await fetch(RELEASE_URL, { method: request.method, redirect: 'follow' });
    if (!upstream.ok) {
      return new Response(`The latest-data release answered ${upstream.status}`, { status: 502 });
    }
    const headers = new Headers({
      'Content-Type': 'application/octet-stream',
      'Cache-Control': `public, max-age=${MAX_AGE_SECONDS}`,
    });
    for (const name of ['Content-Length', 'ETag', 'Last-Modified']) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new Response(upstream.body, { status: 200, headers });
  },
} satisfies ExportedHandler;
