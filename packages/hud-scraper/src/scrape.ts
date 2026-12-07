/**
 * The HUD scrape: read HUD's Fair Market Rents for the Municipality of
 * Anchorage, one fiscal year per request, from the HUD User API, check them,
 * then replace those years' rows of `hud_fair_market_rents` and log the
 * scrape in one transaction.
 *
 * The API needs a free token from https://www.huduser.gov/hudapi/public/register,
 * read from `HUD_API_TOKEN`. HUD's bulk spreadsheets are behind a browser
 * challenge, so the scrape does not use them.
 *
 * TODO: the response shape follows HUD's API documentation (read
 * 2026-12-06) and is unchecked against a live answer; run with a token and
 * record one in test/ to confirm.
 */

import { connect } from '@anchorage-housing/db/connect';
import type { Database } from '@anchorage-housing/db/database';
import { hudFairMarketRents, hudScrapeRuns } from '@anchorage-housing/db/schema';
import { report, type CheckResult } from '@anchorage-housing/utils/checks';
import { toSqlTimestamp, todayUtc, type IsoDate } from '@anchorage-housing/utils/dates';
import { HttpStatusError } from '@anchorage-housing/utils/http';
import { describeError, log } from '@anchorage-housing/utils/log';

export const HUD_API = 'https://www.huduser.gov/hudapi/public/fmr/data';

/** The Municipality of Anchorage's county FIPS code with HUD's '99999' suffix. */
export const ANCHORAGE_ENTITY_ID = '0202099999';

/** The first fiscal year read; HUD's API serves FMRs from FY2017. */
export const FIRST_FISCAL_YEAR = 2017;

const BEDROOM_KEYS = ['Efficiency', 'One-Bedroom', 'Two-Bedroom', 'Three-Bedroom', 'Four-Bedroom'] as const;

export type FmrRow = typeof hudFairMarketRents.$inferInsert;

/** HUD's fiscal year for a date: FY N runs from October 1 of N-1. */
export function fiscalYear(date: IsoDate): number {
  const [year, month] = date.split('-').map(Number) as [number, number];
  return month >= 10 ? year + 1 : year;
}

/** The rows in one API answer. Exported for tests. */
export function parseFmrResponse(body: unknown, fiscalYearAsked: number, scrapeDate: IsoDate): FmrRow[] {
  const data = (body as { data?: Record<string, unknown> })?.data;
  if (!data || typeof data !== 'object') throw new Error('HUD answer has no data object');
  // A county in a metro area answers with that area's FMRs.
  const basic = (Array.isArray(data.basicdata) ? data.basicdata[0] : data.basicdata) as Record<string, unknown> | undefined;
  if (!basic) throw new Error('HUD answer has no basicdata');
  const areaName = String(data.area_name ?? data.metro_name ?? data.county_name ?? '');
  const areaCode = String(data.area_code ?? data.metro_code ?? ANCHORAGE_ENTITY_ID);
  return BEDROOM_KEYS.map((key, bedrooms) => {
    const value = Number(basic[key]);
    if (!Number.isFinite(value)) throw new Error(`HUD answer has no ${key} rent`);
    return { fiscalYear: fiscalYearAsked, areaCode, areaName, bedrooms, fairMarketRent: value, scrapeDate };
  });
}

export function checkRows(rows: readonly FmrRow[], years: readonly number[]): CheckResult[] {
  const found = new Set(rows.map((r) => r.fiscalYear));
  const missing = years.filter((y) => !found.has(y));
  const implausible = rows.filter((r) => r.fairMarketRent < 300 || r.fairMarketRent > 10_000);
  const notIncreasing = years.filter((y) => {
    const byBed = rows.filter((r) => r.fiscalYear === y).sort((a, b) => a.bedrooms - b.bedrooms);
    return byBed.some((r, i) => i > 0 && r.fairMarketRent < byBed[i - 1]!.fairMarketRent);
  });
  return [
    { name: 'hud_years_present', severity: 'warn', passed: missing.length === 0, detail: `${missing.length} fiscal years without an answer${missing.length ? `: ${missing.join(', ')}` : ''}` },
    { name: 'hud_rents_plausible', severity: 'error', passed: implausible.length === 0, detail: `${implausible.length} rents outside $300 to $10,000 a month` },
    { name: 'hud_rents_rise_with_bedrooms', severity: 'warn', passed: notIncreasing.length === 0, detail: `${notIncreasing.length} years where a larger dwelling's FMR is lower` },
  ];
}

export interface ScrapeHudOptions {
  dbPath: string;
  scrapeDate?: IsoDate;
  token?: string;
  fetch?: typeof fetch;
}

async function fetchYear(fetchFn: typeof fetch, token: string, year: number): Promise<unknown> {
  const url = `${HUD_API}/${ANCHORAGE_ENTITY_ID}?year=${year}`;
  const response = await fetchFn(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) {
    await response.text();
    throw new HttpStatusError(response.status, url);
  }
  return response.json();
}

async function replaceYears(db: Database, rows: readonly FmrRow[]): Promise<void> {
  const years = [...new Set(rows.map((r) => r.fiscalYear))];
  if (!years.length) return;
  await db.run(`DELETE FROM hud_fair_market_rents WHERE fiscal_year IN (${years.join(', ')})`);
  await db.appendRows(hudFairMarketRents, rows);
}

/** Resolves to true iff every error-severity check passed and the rows were written. */
export async function scrapeHud(options: ScrapeHudOptions): Promise<boolean> {
  const scrapeDate = options.scrapeDate ?? todayUtc();
  const startedAt = toSqlTimestamp(new Date());
  const token = options.token ?? process.env.HUD_API_TOKEN;
  const source = `fmr/data/${ANCHORAGE_ENTITY_ID}`;
  log.info(`=== anchorage-housing HUD scrape: ${scrapeDate} ===`);
  const db = await connect(options.dbPath);
  const logRun = (row: Omit<typeof hudScrapeRuns.$inferInsert, 'scrapeDate' | 'runStartedAt' | 'runFinishedAt' | 'source'>) =>
    db.appendRows(hudScrapeRuns, [{ scrapeDate, runStartedAt: startedAt, runFinishedAt: toSqlTimestamp(new Date()), source, ...row }]);
  try {
    if (!token) {
      const summary = 'HUD_API_TOKEN is not set; register at https://www.huduser.gov/hudapi/public/register';
      log.error(summary);
      await logRun({ rowsWritten: null, errorSummary: summary });
      return false;
    }
    const years: number[] = [];
    for (let y = FIRST_FISCAL_YEAR; y <= fiscalYear(scrapeDate); y++) years.push(y);
    const rows: FmrRow[] = [];
    for (const year of years) {
      try {
        rows.push(...parseFmrResponse(await fetchYear(options.fetch ?? globalThis.fetch, token, year), year, scrapeDate));
      } catch (err) {
        log.warn(`FY${year}: ${describeError(err)}`);
      }
    }
    if (!report(checkRows(rows, years))) {
      await logRun({ rowsWritten: null, errorSummary: 'the rows failed a check; hud_fair_market_rents was not changed' });
      return false;
    }
    await db.transaction(async () => {
      await replaceYears(db, rows);
      await logRun({ rowsWritten: rows.length, errorSummary: null });
    });
    log.info(`hud_fair_market_rents: ${rows.length} rows for ${new Set(rows.map((r) => r.fiscalYear)).size} fiscal years`);
    log.info(`=== HUD scrape ${scrapeDate}: PASSED ===`);
    return true;
  } catch (err) {
    log.error(`HUD scrape failed: ${describeError(err)}`);
    await logRun({ rowsWritten: null, errorSummary: describeError(err) });
    throw err;
  } finally {
    db.close();
  }
}
