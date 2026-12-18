import { expect, it } from 'vitest';

import { bodyExcerpt, parseRetryAfter, statusError } from '../src/http.ts';

it('reads Retry-After as seconds or an HTTP date', () => {
  const now = Date.parse('2026-11-25T12:00:00Z');

  expect(parseRetryAfter('30', now)).toBe(30_000);
  expect(parseRetryAfter('Wed, 25 Nov 2026 12:00:05 GMT', now)).toBe(5_000);
  expect(parseRetryAfter('Wed, 25 Nov 2026 11:00:00 GMT', now)).toBe(0);
  expect(parseRetryAfter(null, now)).toBeNull();
  expect(parseRetryAfter('soon', now)).toBeNull();
});

it('names a Cloudflare challenge in the status error', () => {
  const url = 'https://www.muni.org/';
  const challenged = statusError(new Response('', { status: 403, headers: { 'cf-mitigated': 'challenge' } }), url);
  const refused = statusError(new Response('', { status: 403 }), url);

  expect(challenged.challenged).toBe(true);
  expect(challenged.message).toBe('HTTP 403 for https://www.muni.org/ (a Cloudflare challenge)');
  expect(refused.challenged).toBe(false);
  expect(refused.message).toBe('HTTP 403 for https://www.muni.org/');
});

it('says where a redirect points and gives the cf-ray id', () => {
  const url = 'https://www.muni.org/CityViewPortal/License/LocatorResults';
  const response = new Response('', {
    status: 302,
    headers: { location: '/CityViewPortal/Error', 'cf-ray': 'a6bf3f594ae9d7f1-SEA' },
  });

  const err = statusError(response, url);

  expect(err.location).toBe('/CityViewPortal/Error');
  expect(err.message).toBe(`HTTP 302 for ${url} (redirect to /CityViewPortal/Error; cf-ray a6bf3f594ae9d7f1-SEA)`);
});

it('quotes the body of an error response, but not of a challenge', () => {
  const url = 'https://www.muni.org/';
  const page = '<html><head><title>Service Unavailable</title></head><body>down</body></html>';
  const failed = statusError(new Response('', { status: 503 }), url, page);
  const challenged = statusError(
    new Response('', { status: 403, headers: { 'cf-mitigated': 'challenge' } }),
    url,
    '<title>Just a moment...</title>',
  );

  expect(failed.message).toBe('HTTP 503 for https://www.muni.org/: Service Unavailable');
  expect(challenged.message).toBe('HTTP 403 for https://www.muni.org/ (a Cloudflare challenge)');
});

it('excerpts a body by its title, or else its text', () => {
  expect(bodyExcerpt('<html><title>\n  Runtime Error\n</title><p>x</p></html>')).toBe('Runtime Error');
  expect(bodyExcerpt('<title></title><style>p{}</style><p>The  session\nexpired</p>')).toBe('The session expired');
  expect(bodyExcerpt('{"error":"bad"}')).toBe('{"error":"bad"}');
  expect(bodyExcerpt('  ')).toBeNull();
  expect(bodyExcerpt('x'.repeat(300))).toBe(`${'x'.repeat(200)}…`);
});
