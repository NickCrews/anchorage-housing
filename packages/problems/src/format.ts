// DATE columns arrive as epoch milliseconds. They are calendar dates, so
// format them in UTC.

export const longDate = (epochMs: number) =>
  new Date(epochMs).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** `YYYY-MM-DD`. */
export const isoDate = (epochMs: number) => new Date(epochMs).toISOString().slice(0, 10);

export const int = (n: number | null | undefined) =>
  n == null || Number.isNaN(n) ? '—' : Math.round(n).toLocaleString('en-US');
