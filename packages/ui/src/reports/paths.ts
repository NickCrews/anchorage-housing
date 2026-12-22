/** The reports' pages. */

export const STR_REPORT_PAGE = '/reports/short-term-rentals';

export const PRICES_REPORT_PAGE = '/reports/prices';

export type ReportPage = typeof STR_REPORT_PAGE | typeof PRICES_REPORT_PAGE;

/**
 * Where the page once named by the hash `old` is: `prices` for the prices
 * report, `q3` or `/reports/short-term-rentals/q3` for a question in the
 * short-term rentals report, `/about/ai` for that part of the About page and
 * `/records/<type>` for that type's table in the explorer. Null for a hash that
 * named no page.
 */
export function currentPath(old: string): string | null {
  if (old === 'prices') return PRICES_REPORT_PAGE;
  const question = /^(?:\/reports\/short-term-rentals\/)?(q\d+|top)$/.exec(old);
  if (question) return `${STR_REPORT_PAGE}#${question[1]}`;
  if (old === '/about/ai') return '/about#ai';
  if (old === '/records' || old.startsWith('/records/')) return old.replace('/records', '/explore');
  // One slash only: '//host' would name another site.
  return /^\/(?!\/)/.test(old) ? old : null;
}
