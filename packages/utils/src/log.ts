/** Leveled logging to stderr, keeping stdout free for output. */

export type Level = 'debug' | 'info' | 'warn' | 'error';

const RANK: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

let threshold = RANK.info;

export function setLevel(level: Level): void {
  threshold = RANK[level];
}

function emit(level: Level, message: string): void {
  if (RANK[level] < threshold) return;
  const stamp = new Date().toISOString().replace('T', ' ').slice(0, 23);
  process.stderr.write(`${stamp} ${level.toUpperCase().padEnd(5)} ${message}\n`);
}

export const log = {
  debug: (message: string) => emit('debug', message),
  info: (message: string) => emit('info', message),
  warn: (message: string) => emit('warn', message),
  error: (message: string) => emit('error', message),
};

/**
 * `"HttpError: HTTP 429 for …"` — the shape the run log records. An error's
 * `cause` chain follows it, so a `RetriesExhaustedError` names the last
 * attempt's failure: `"RetriesExhaustedError: … failed after 3 attempts
 * (caused by HttpStatusError: HTTP 403 …)"`.
 */
export function describeError(err: unknown, seen = new Set<unknown>()): string {
  if (!(err instanceof Error)) return String(err);
  seen.add(err);
  const own = `${err.name}: ${err.message}`;
  if (err.cause === undefined || seen.has(err.cause)) return own;
  return `${own} (caused by ${describeError(err.cause, seen)})`;
}

/**
 * The innermost `cause`, so a failure records e.g. "HTTP 503" rather than
 * "failed after 3 attempts".
 */
export function rootCause(err: unknown): unknown {
  const seen = new Set<unknown>();
  let current = err;
  while (current instanceof Error && current.cause !== undefined && !seen.has(current.cause)) {
    seen.add(current);
    current = current.cause;
  }
  return current;
}
