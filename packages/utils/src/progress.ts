/**
 * Periodic progress lines for a long pass, so a log read as it is written
 * (a CI job's) shows the pass moving rather than going quiet until it ends.
 */

import { log } from './log.ts';

/** Default milliseconds between progress lines. */
export const PROGRESS_INTERVAL_MS = 30_000;

export interface ProgressOptions {
  /** Items the pass will yield, or null when unknown ahead of time. */
  total: number | null;
  intervalMs?: number;
  /** Milliseconds since an arbitrary origin. Default: `Date.now`. */
  now?: () => number;
  /** Default: `log.info`. */
  write?: (message: string) => void;
}

/**
 * Counts a pass's items and writes `label: 512/2249 (23%), 3 failed, 2m 10s
 * elapsed, ~7m 15s left` at most once per interval. Writes a start line when
 * made; the caller writes the pass's summary when it ends.
 */
export class Progress {
  readonly label: string;
  readonly total: number | null;
  done = 0;
  failed = 0;
  private readonly intervalMs: number;
  private readonly now: () => number;
  private readonly write: (message: string) => void;
  private readonly startedAt: number;
  private lastWrittenAt: number;

  constructor(label: string, options: ProgressOptions) {
    this.label = label;
    this.total = options.total;
    this.intervalMs = options.intervalMs ?? PROGRESS_INTERVAL_MS;
    this.now = options.now ?? Date.now;
    this.write = options.write ?? log.info;
    this.startedAt = this.now();
    this.lastWrittenAt = this.startedAt;
    this.write(this.total === null ? `${label}: starting` : `${label}: starting, ${this.total} to fetch`);
  }

  /** Counts one item, and writes a progress line if the interval has passed. */
  tick(failed = false): void {
    this.done++;
    if (failed) this.failed++;
    const at = this.now();
    if (at - this.lastWrittenAt < this.intervalMs) return;
    this.lastWrittenAt = at;
    this.write(this.line(at));
  }

  /** Milliseconds since the pass started. */
  elapsedMs(): number {
    return this.now() - this.startedAt;
  }

  line(at: number = this.now()): string {
    const elapsed = at - this.startedAt;
    const parts: string[] = [];
    if (this.total === null) {
      parts.push(`${this.done} so far`);
    } else {
      const pct = this.total === 0 ? 100 : Math.floor((100 * this.done) / this.total);
      parts.push(`${this.done}/${this.total} (${pct}%)`);
    }
    parts.push(`${this.failed} failed`, `${formatDuration(elapsed)} elapsed`);
    if (this.total !== null && this.done > 0 && this.done < this.total) {
      const leftMs = (elapsed / this.done) * (this.total - this.done);
      parts.push(`~${formatDuration(leftMs)} left`);
    }
    return `${this.label}: ${parts.join(', ')}`;
  }
}

/** `45s`, `2m 10s`, `1h 03m`. */
export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}
