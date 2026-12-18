/** GET requests with Node's built-in `fetch`, for services that accept it. */

/** A non-2xx response. */
export class HttpStatusError extends Error {
  readonly status: number;
  readonly url: string;
  /** The response's `Retry-After`, in milliseconds; null when it had none. */
  readonly retryAfterMs: number | null;
  /**
   * The response was a Cloudflare challenge page (`cf-mitigated: challenge`):
   * Cloudflare wants a browser to run its JavaScript before it answers. It
   * challenges some networks and not others, so the same request can pass
   * from one machine and be challenged from another.
   */
  readonly challenged: boolean;
  /** A redirect's `Location`; null for any other response. */
  readonly location: string | null;
  /** Cloudflare's `cf-ray` id for the request, which Cloudflare's owner can look up. */
  readonly cfRay: string | null;
  /** The body's `<title>`, or its opening text when it has none; null for an empty body. */
  readonly bodyExcerpt: string | null;

  constructor(
    status: number,
    url: string,
    retryAfterMs: number | null = null,
    challenged = false,
    detail: { location?: string | null; cfRay?: string | null; bodyExcerpt?: string | null } = {},
  ) {
    const location = detail.location ?? null;
    const cfRay = detail.cfRay ?? null;
    const bodyExcerpt = detail.bodyExcerpt ?? null;
    const notes = [
      ...(challenged ? ['a Cloudflare challenge'] : []),
      ...(location === null ? [] : [`redirect to ${location}`]),
      ...(cfRay === null ? [] : [`cf-ray ${cfRay}`]),
    ];
    super(
      `HTTP ${status} for ${url}` +
        (notes.length === 0 ? '' : ` (${notes.join('; ')})`) +
        (bodyExcerpt === null ? '' : `: ${bodyExcerpt}`),
    );
    this.name = 'HttpStatusError';
    this.status = status;
    this.url = url;
    this.retryAfterMs = retryAfterMs;
    this.challenged = challenged;
    this.location = location;
    this.cfRay = cfRay;
    this.bodyExcerpt = bodyExcerpt;
  }
}

const EXCERPT_CHARS = 200;

/**
 * A short, one-line account of a response body for an error message: an
 * HTML page's `<title>`, or else the body's opening text with tags dropped
 * and whitespace collapsed. Null for an empty body.
 */
export function bodyExcerpt(body: string): string | null {
  const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();
  const title = collapse(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(body)?.[1] ?? '');
  const text = title || collapse(body.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' '));
  if (text === '') return null;
  return text.length > EXCERPT_CHARS ? `${text.slice(0, EXCERPT_CHARS)}…` : text;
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
  const challenged = response.headers.get('cf-mitigated') === 'challenge';
  const isRedirect = response.status >= 300 && response.status < 400;
  return new HttpStatusError(response.status, url, parseRetryAfter(response.headers.get('retry-after')), challenged, {
    location: isRedirect ? response.headers.get('location') : null,
    cfRay: response.headers.get('cf-ray'),
    // A challenge page's text is Cloudflare's boilerplate.
    bodyExcerpt: challenged ? null : bodyExcerpt(body),
  });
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
