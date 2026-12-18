/** GET requests with Node's built-in `fetch`, for services that accept it. */

/** A non-2xx response. */
export class HttpStatusError extends Error {
  readonly status: number;
  readonly url: string;
  /** The response's `Retry-After`, in milliseconds; null when it had none. */
  readonly retryAfterMs: number | null;

  /** `detail` is what else the response said, for the message only. */
  constructor(status: number, url: string, retryAfterMs: number | null = null, detail: string | null = null) {
    super(`HTTP ${status} for ${url}${detail === null ? '' : `: ${detail}`}`);
    this.name = 'HttpStatusError';
    this.status = status;
    this.url = url;
    this.retryAfterMs = retryAfterMs;
  }
}

/**
 * A `Retry-After` header value (delta-seconds or an HTTP date) as
 * milliseconds after `nowMs`. Null when absent or unparseable.
 */
export function parseRetryAfter(value: string | null, nowMs = Date.now()): number | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const at = Date.parse(trimmed);
  return Number.isNaN(at) ? null : Math.max(0, at - nowMs);
}

/** The error for a non-2xx `response` to a request for `url`, whose body was `body`. */
export function statusError(response: Response, url: string, body = ''): HttpStatusError {
  return new HttpStatusError(
    response.status,
    url,
    parseRetryAfter(response.headers.get('retry-after')),
    describeResponse(response, body),
  );
}

const EXCERPT_CHARS = 200;

/**
 * What a failed response said besides its status, on one line, or null:
 * a Cloudflare challenge (`cf-mitigated: challenge`), a redirect's target,
 * Cloudflare's `cf-ray` id, which the site's owner can look up, and the
 * body's `<title>` or else its opening text. A challenge page's text is
 * Cloudflare's boilerplate, so it is left out.
 */
function describeResponse(response: Response, body: string): string | null {
  const challenged = response.headers.get('cf-mitigated') === 'challenge';
  const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null;
  const cfRay = response.headers.get('cf-ray');
  const parts = [
    challenged ? 'a Cloudflare challenge' : null,
    location === null ? null : `redirect to ${location}`,
    cfRay === null ? null : `cf-ray ${cfRay}`,
    challenged ? null : bodyExcerpt(body),
  ].filter((part) => part !== null);
  return parts.length === 0 ? null : parts.join('; ');
}

function bodyExcerpt(body: string): string | null {
  const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();
  const title = collapse(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(body)?.[1] ?? '');
  const text = title || collapse(body.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' '));
  if (text === '') return null;
  return text.length > EXCERPT_CHARS ? `${text.slice(0, EXCERPT_CHARS)}…` : text;
}

export interface FetchTextOptions {
  headers?: Record<string, string>;
  /** `manual` makes a redirect a non-2xx response, so it throws. Default `follow`. */
  redirect?: 'follow' | 'manual';
}

/** GET `url` as text, throwing `HttpStatusError` on a non-2xx response and `TimeoutError` after `timeoutMs`. */
export async function fetchText(url: string, timeoutMs: number, options: FetchTextOptions = {}): Promise<string> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: options.headers,
    redirect: options.redirect,
  });
  const text = await response.text();
  if (!response.ok) throw statusError(response, url, text);
  return text;
}

/**
 * GET `url` for the cookies it sets, as a `Cookie` request header value
 * (`name=value; name=value`), for a service that wants a session before it
 * answers. Attributes such as `Path` are dropped; a cookie set twice keeps
 * its last value. Throws as `fetchText` does.
 */
export async function fetchCookies(url: string, timeoutMs: number): Promise<string> {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  const body = await response.text();
  if (!response.ok) throw statusError(response, url, body);
  const cookies = new Map<string, string>();
  for (const header of response.headers.getSetCookie()) {
    const pair = header.split(';', 1)[0]!.trim();
    const eq = pair.indexOf('=');
    if (eq > 0) cookies.set(pair.slice(0, eq), pair.slice(eq + 1));
  }
  return [...cookies].map(([name, value]) => `${name}=${value}`).join('; ');
}
