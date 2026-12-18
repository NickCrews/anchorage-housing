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

it('names a Cloudflare challenge in the status error', () => {
  const url = 'https://www.muni.org/';
  const challenged = statusError(new Response('', { status: 403, headers: { 'cf-mitigated': 'challenge' } }), url);
  const refused = statusError(new Response('', { status: 403 }), url);

  expect(challenged.challenged).toBe(true);
  expect(challenged.message).toBe('HTTP 403 for https://www.muni.org/ (a Cloudflare challenge)');
  expect(refused.challenged).toBe(false);
  expect(refused.message).toBe('HTTP 403 for https://www.muni.org/');
});
