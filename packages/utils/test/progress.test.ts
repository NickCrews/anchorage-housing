import { describe, expect, it } from 'vitest';

import { formatDuration, Progress } from '../src/progress.ts';

function fakeProgress(total: number | null) {
  let now = 0;
  const lines: string[] = [];
  const progress = new Progress('pages', { total, intervalMs: 30_000, now: () => now, write: (m) => lines.push(m) });
  return { progress, lines, advance: (ms: number) => (now += ms) };
}

describe('Progress', () => {
  it('writes a start line, then at most one line per interval', () => {
    const { progress, lines, advance } = fakeProgress(100);
    expect(lines).toEqual(['pages: starting, 100 to fetch']);
    advance(10_000);
    progress.tick();
    expect(lines).toHaveLength(1);
    advance(20_000);
    progress.tick(true);
    expect(lines.at(-1)).toBe('pages: 2/100 (2%), 1 failed, 30s elapsed, ~24m 30s left');
    advance(1_000);
    progress.tick();
    expect(lines).toHaveLength(2);
  });

  it('counts without a percentage when the total is unknown', () => {
    const { progress, lines, advance } = fakeProgress(null);
    expect(lines).toEqual(['pages: starting']);
    advance(30_000);
    progress.tick();
    expect(lines.at(-1)).toBe('pages: 1 so far, 0 failed, 30s elapsed');
  });
});

describe('formatDuration', () => {
  it('formats seconds, minutes and hours', () => {
    expect(formatDuration(45_000)).toBe('45s');
    expect(formatDuration(125_000)).toBe('2m 05s');
    expect(formatDuration(3_780_000)).toBe('1h 03m');
  });
});
