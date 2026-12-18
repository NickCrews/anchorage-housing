/**
 * The HUD scrape: read HUD's Fair Market Rents for every borough and census
 * area in Alaska, one fiscal year per request, from the HUD User API, check
 * them, then replace those years' rows of `hud_fair_market_rents` and log the
 * scrape in one transaction.
 *
 * The API needs a free token from https://www.huduser.gov/hudapi/public/register,
 * read from `HUD_API_TOKEN`. `pnpm scrape` loads it from the repo's
 * git-ignored `.env`.
 */

import { connect } from '@anchorage-housing/db/connect';
import type { Database } from '@anchorage-housing/db/database';
import { hudFairMarketRents, hudScrapeRuns } from '@anchorage-housing/db/schema';
import { report, type CheckResult } from '@anchorage-housing/utils/checks';
import { toSqlTimestamp, todayUtc, type IsoDate } from '@anchorage-housing/utils/dates';
import { fetchText } from '@anchorage-housing/utils/http';
import { describeError, log } from '@anchorage-housing/utils/log';

export const HUD_FMR_API = 'https://www.huduser.gov/hudapi/public/fmr';

/** The dataset read: every FMR area and county-equivalent in Alaska. */
export const SOURCE = 'fmr/statedata/AK';

/** The first fiscal year read; HUD's API serves FMRs from FY2017. */
export const FIRST_FISCAL_YEAR = 2017;

/**
 * Alaska's boroughs and census areas in HUD's answers: 29 through FY2022,
 * 30 from FY2023, when the Valdez-Cordova Census Area became Chugach and
 * Copper River. An answer with fewer is incomplete.
 */
export const MIN_COUNTIES = 29;

const BEDROOM_KEYS = ['Efficiency', 'One-Bedroom', 'Two-Bedroom', 'Three-Bedroom', 'Four-Bedroom'] as const;

export type FmrRow = typeof hudFairMarketRents.$inferInsert;

/** Fetches one fiscal year's answer, parsed JSON. */
export type FetchYear = (year: number) => Promise<unknown>;

/** HUD's fiscal year for a date: FY N runs from October 1 of N-1. */
export function fiscalYear(date: IsoDate): number {
  const [year, month] = date.split('-').map(Number) as [number, number];
  return month >= 10 ? year + 1 : year;
}

type Rents = Record<(typeof BEDROOM_KEYS)[number], unknown>;
interface MetroArea extends Rents {
  metro_name: string;
  code: string;
}
interface County extends Rents {
  county_name: string;
  metro_name: string;
  fips_code: string;
}

function rentsOf(entry: Rents, where: string): number[] {
  return BEDROOM_KEYS.map((key) => {
    const value = entry[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${where} has no ${key} rent`);
    return value;
  });
}

/**
 * The rows in one `fmr/statedata/AK` answer: one per county-equivalent and
 * bedroom count. A county in a metro area carries that area's code and name;
 * any other county is its own FMR area, coded by HUD's county entity id.
 * Exported for tests.
 */
export function parseStateResponse(body: unknown, fiscalYearAsked: number, scrapeDate: IsoDate): FmrRow[] {
  const data = (body as { data?: { year?: unknown; metroareas?: unknown; counties?: unknown } })?.data;
  if (!data || typeof data !== 'object') throw new Error('HUD answer has no data object');
  if (String(data.year) !== String(fiscalYearAsked)) {
    throw new Error(`HUD answered for year ${String(data.year)}, not ${fiscalYearAsked}`);
  }
  if (!Array.isArray(data.counties) || !Array.isArray(data.metroareas)) {
    throw new Error('HUD answer has no counties or metroareas');
  }
  const metros = new Map((data.metroareas as MetroArea[]).map((m) => [m.metro_name, m]));
  const rows: FmrRow[] = [];
  for (const county of data.counties as County[]) {
    // HUD's entity id: the five-digit county FIPS code and '99999'.
    const match = /^(\d{5})99999$/.exec(county.fips_code);
    if (!match) throw new Error(`HUD county ${county.county_name} has entity id ${county.fips_code}`);
    const metro = metros.get(county.metro_name);
    const rents = rentsOf(county, county.county_name);
    rents.forEach((fairMarketRent, bedrooms) =>
      rows.push({
        fiscalYear: fiscalYearAsked,
        countyFips: match[1]!,
        countyName: county.county_name,
        fmrAreaCode: metro ? metro.code : county.fips_code,
        fmrAreaName: county.metro_name,
        bedrooms,
        fairMarketRent,
        scrapeDate,
      }),
    );
  }
  return rows;
}

/** The metro areas' own rents in an answer, by area code, for `checkRows`. Exported for tests. */
export function metroRents(body: unknown): Map<string, number[]> {
  const metros = ((body as { data?: { metroareas?: MetroArea[] } })?.data?.metroareas ?? []) as MetroArea[];
  return new Map(metros.map((m) => [m.code, rentsOf(m, m.metro_name)]));
}

export function checkRows(
  rows: readonly FmrRow[],
  years: readonly number[],
  metros: ReadonlyMap<number, ReadonlyMap<string, readonly number[]>> = new Map(),
): CheckResult[] {
  const found = new Set(rows.map((r) => r.fiscalYear));
  const missing = years.filter((y) => !found.has(y));
  const short = [...found].filter((y) => new Set(rows.filter((r) => r.fiscalYear === y).map((r) => r.countyFips)).size < MIN_COUNTIES);
  const implausible = rows.filter((r) => r.fairMarketRent < 300 || r.fairMarketRent > 10_000);
  const byArea = new Map<string, FmrRow[]>();
  for (const r of rows) {
    const key = `${r.fiscalYear} ${r.countyFips}`;
    byArea.set(key, [...(byArea.get(key) ?? []), r]);
  }
  const notIncreasing = [...byArea.entries()].filter(([, area]) => {
    const sorted = [...area].sort((a, b) => a.bedrooms - b.bedrooms);
    return sorted.some((r, i) => i > 0 && r.fairMarketRent < sorted[i - 1]!.fairMarketRent);
  });
  const metroMismatch = rows.filter((r) => {
    const own = metros.get(r.fiscalYear)?.get(r.fmrAreaCode);
    return own !== undefined && own[r.bedrooms] !== r.fairMarketRent;
  });
  return [
    { name: 'hud_any_year_answered', severity: 'error', passed: found.size > 0, detail: `${found.size} of ${years.length} fiscal years answered` },
    { name: 'hud_years_present', severity: 'warn', passed: missing.length === 0, detail: `${missing.length} fiscal years without an answer${missing.length ? `: ${missing.join(', ')}` : ''}` },
    { name: 'hud_counties_present', severity: 'error', passed: short.length === 0, detail: `${short.length} fiscal years with fewer than ${MIN_COUNTIES} boroughs and census areas${short.length ? `: ${short.join(', ')}` : ''}` },
    { name: 'hud_rents_plausible', severity: 'error', passed: implausible.length === 0, detail: `${implausible.length} rents outside $300 to $10,000 a month` },
    { name: 'hud_rents_rise_with_bedrooms', severity: 'warn', passed: notIncreasing.length === 0, detail: `${notIncreasing.length} county-years where a larger dwelling's FMR is lower${notIncreasing.length ? `: ${notIncreasing.slice(0, 5).map(([k]) => k).join(', ')}` : ''}` },
    { name: 'hud_metro_rents_match', severity: 'warn', passed: metroMismatch.length === 0, detail: `${metroMismatch.length} county rents that differ from their metro area's` },
  ];
}

export interface ScrapeHudOptions {
  dbPath: string;
  scrapeDate?: IsoDate;
  token?: string;
  /** Replaces the request to the HUD User API, for tests. */
  fetchYear?: FetchYear;
}

function apiFetchYear(token: string): FetchYear {
  return async (year) => {
    const url = `${HUD_FMR_API}/statedata/AK?year=${year}`;
    return JSON.parse(await fetchText(url, 30_000, { headers: { authorization: `Bearer ${token}` } })) as unknown;
  };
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
  log.info(`=== anchorage-housing HUD scrape: ${scrapeDate} ===`);
  const db = await connect(options.dbPath);
  const logRun = (row: Pick<typeof hudScrapeRuns.$inferInsert, 'rowsWritten' | 'errorSummary'>) =>
    db.appendRows(hudScrapeRuns, [{ scrapeDate, runStartedAt: startedAt, runFinishedAt: toSqlTimestamp(new Date()), source: SOURCE, ...row }]);
  try {
    const fetchYear = options.fetchYear ?? (token ? apiFetchYear(token) : null);
    if (!fetchYear) {
      const summary = 'HUD_API_TOKEN is not set; register at https://www.huduser.gov/hudapi/public/register';
      log.error(summary);
      await logRun({ rowsWritten: null, errorSummary: summary });
      return false;
    }
    const years: number[] = [];
    for (let y = FIRST_FISCAL_YEAR; y <= fiscalYear(scrapeDate); y++) years.push(y);
    const rows: FmrRow[] = [];
    const metros = new Map<number, Map<string, number[]>>();
    for (const year of years) {
      try {
        const body = await fetchYear(year);
        rows.push(...parseStateResponse(body, year, scrapeDate));
        metros.set(year, metroRents(body));
      } catch (err) {
        log.warn(`FY${year}: ${describeError(err)}`);
      }
    }
    if (!report(checkRows(rows, years, metros))) {
      await logRun({ rowsWritten: null, errorSummary: 'the rows failed a check; hud_fair_market_rents was not changed' });
      log.info(`=== HUD scrape ${scrapeDate}: FAILED ===`);
      return false;
    }
    await db.transaction(async () => {
      await replaceYears(db, rows);
      await logRun({ rowsWritten: rows.length, errorSummary: null });
    });
    const counties = new Set(rows.map((r) => r.countyFips)).size;
    log.info(`hud_fair_market_rents: ${rows.length} rows, ${counties} boroughs and census areas, ${metros.size} fiscal years`);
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
