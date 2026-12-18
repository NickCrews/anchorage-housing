import { expect, it } from 'vitest';

import { parseRetryAfter, statusError } from '../src/http.ts';

it('reads Retry-After as seconds or an HTTP date', () => {
  const now = Date.parse('2026-11-25T12:00:00Z');

  expect(parseRetryAfter('30', now)).toBe(30_000);
  expect(parseRetryAfter('Wed, 25 Nov 2026 12:00:05 GMT', now)).toBe(5_000);
  expect(parseRetryAfter('Wed, 25 Nov 2026 11:00:00 GMT', now)).toBe(0);
  expect(parseRetryAfter(null, now)).toBeNull();
  expect(parseRetryAfter('soon', now)).toBeNull();
});

const url = 'https://www.muni.org/';

function message(init: ResponseInit, body = ''): string {
  return statusError(new Response('', init), url, body).message;
}

it('names a Cloudflare challenge and its cf-ray id, without the page text', () => {
  const headers = { 'cf-mitigated': 'challenge', 'cf-ray': 'a6bf3f594ae9d7f1-IAD' };

  expect(message({ status: 403, headers }, '<title>Just a moment...</title>')).toBe(
    'HTTP 403 for https://www.muni.org/: a Cloudflare challenge; cf-ray a6bf3f594ae9d7f1-IAD',
  );
  expect(message({ status: 403 })).toBe('HTTP 403 for https://www.muni.org/');
});

it('says where a redirect points', () => {
  expect(message({ status: 302, headers: { location: '/CityViewPortal/Error' } })).toBe(
    'HTTP 302 for https://www.muni.org/: redirect to /CityViewPortal/Error',
  );
});

it('quotes the body by its title, or else its text', () => {
  expect(message({ status: 503 }, '<html><title>\n  Service Unavailable\n</title><p>x</p></html>')).toBe(
    'HTTP 503 for https://www.muni.org/: Service Unavailable',
  );
  expect(message({ status: 500 }, '<title></title><style>p{}</style><p>The  session\nexpired</p>')).toBe(
    'HTTP 500 for https://www.muni.org/: The session expired',
  );
  expect(message({ status: 500 }, '<!-- <b>x</b> --><p>Down</p>')).toBe('HTTP 500 for https://www.muni.org/: Down');
  expect(message({ status: 500 }, '  ')).toBe('HTTP 500 for https://www.muni.org/');
  expect(message({ status: 500 }, 'x'.repeat(300))).toBe(`HTTP 500 for https://www.muni.org/: ${'x'.repeat(200)}…`);
});
