import { expect, it } from 'vitest';

import { describeError, rootCause } from '../src/log.ts';

it('describes an error by name and message', () => {
  expect(describeError(new TypeError('bad'))).toBe('TypeError: bad');
});

it('describes a value that is not an error', () => {
  expect(describeError('plain')).toBe('plain');
});

it('follows the cause chain', () => {
  const inner = new Error('HTTP 403', { cause: 'challenge' });
  const outer = new Error('failed after 3 attempts', { cause: inner });
  expect(describeError(outer)).toBe(
    'Error: failed after 3 attempts (caused by Error: HTTP 403 (caused by challenge))',
  );
});

it('stops at a cause chain that loops', () => {
  const a = new Error('a');
  const b = new Error('b', { cause: a });
  a.cause = b;
  expect(describeError(a)).toBe('Error: a (caused by Error: b)');
  expect(rootCause(a)).toBe(b);
});
