/** The permit scrape against fake reports. No network. */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { connectTest, createTestDatabase } from '@anchorage-housing/db/testDatabase';
import type { Database } from '@anchorage-housing/db/database';
import type { ReportedPermit, PermitReport } from '@anchorage-housing/permits-client/report';

import { scrapePermits } from '../src/scrape.ts';

const temporary: string[] = [];
const open: Database[] = [];

afterEach(async () => {
  for (const db of open.splice(0)) db.close();
  for (const dir of temporary.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function dbPath(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-permits-'));
  temporary.push(dir);
  const path = join(dir, 't.duckdb');
  await createTestDatabase(path);
  return path;
}

async function opened(path: string): Promise<Database> {
  const db = await connectTest(path);
  open.push(db);
  return db;
}

function permit(permitId: string, valuation: number, extra: Partial<ReportedPermit> = {}): ReportedPermit {
  return {
    permitId,
    application: 'Residential',
    workType: 'BldgNew',
    issuedTo: "SPINELL HOMES INC *R'28",
    address: '12011 SHORE',
    parcelId: '01910108000',
    units: 1,
    legal: 'SHORE CREST BLK 1 LT 7 G:2728',
    valuation,
    ...extra,
  };
}

/** A consistent report for `month` ('2026-11'), its totals taken from its permits. */
function monthReport(month: string, permits: ReportedPermit[]): PermitReport {
  const [year, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return {
    periodStart: `${month}-01`,
    periodEnd: `${month}-${String(last).padStart(2, '0')}`,
    totalRecords: permits.length,
    totalValuation: permits.reduce((total, p) => total + (p.valuation ?? 0), 0),
    permits,
  };
}

const URL_OCT = 'https://www.muni.org/r/2026/26OctDetailRpt.pdf?t=1';
const URL_NOV = 'https://www.muni.org/r/2026/26NovDetailRpt.pdf?t=1';

/** A fake source: the page lists `reports`' keys, newest first; each fetch is logged. */
function source(reports: Record<string, PermitReport | Error>) {
  const fetched: string[] = [];
  return {
    fetched,
    listReports: async () => Object.keys(reports),
    fetchReport: async (url: string) => {
      fetched.push(url);
      const result = reports[url];
      if (result === undefined) throw new Error(`no report at ${url}`);
      if (result instanceof Error) throw result;
      return result;
    },
  };
}

async function permitRows(path: string): Promise<unknown[]> {
  const db = await opened(path);
  return db.rows(
    "SELECT strftime(period_start, '%Y-%m') AS month, line, permit_id, valuation, report_url FROM muni_permits ORDER BY period_start, line",
  );
}

describe('scrapePermits', () => {
  it('stores every new report and logs the scrape', async () => {
    const path = await dbPath();
    const fake = source({
      [URL_NOV]: monthReport('2026-11', [permit('R26-3089', 462_939.33), permit('C26-2026', 1_249_059.05, { application: 'Commercial', units: null })]),
      [URL_OCT]: monthReport('2026-10', [permit('R26-2900', 100)]),
    });

    expect(await scrapePermits({ dbPath: path, scrapeDate: '2026-12-14', ...fake })).toBe(true);

    expect(fake.fetched).toEqual([URL_OCT, URL_NOV]);
    expect(await permitRows(path)).toEqual([
      { month: '2026-10', line: 1, permit_id: 'R26-2900', valuation: 100, report_url: URL_OCT },
      { month: '2026-11', line: 1, permit_id: 'R26-3089', valuation: 462_939.33, report_url: URL_NOV },
      { month: '2026-11', line: 2, permit_id: 'C26-2026', valuation: 1_249_059.05, report_url: URL_NOV },
    ]);
    const db = await opened(path);
    expect(await db.rows("SELECT * FROM muni_permits WHERE permit_id = 'C26-2026'")).toEqual([
      {
        period_start: '2026-11-01',
        line: 2,
        permit_id: 'C26-2026',
        application: 'Commercial',
        work_type: 'BldgNew',
        issued_to: "SPINELL HOMES INC *R'28",
        address: '12011 SHORE',
        parcel_id: '01910108000',
        units: null,
        legal: 'SHORE CREST BLK 1 LT 7 G:2728',
        valuation: 1_249_059.05,
        report_url: URL_NOV,
      },
    ]);
    expect(await db.rows('SELECT scrape_date, period_start, period_end, total_records FROM muni_permit_reports ORDER BY period_start')).toEqual([
      { scrape_date: '2026-12-14', period_start: '2026-10-01', period_end: '2026-10-31', total_records: 1 },
      { scrape_date: '2026-12-14', period_start: '2026-11-01', period_end: '2026-11-30', total_records: 2 },
    ]);
    expect(
      await db.rows('SELECT reports_listed, reports_stored, reports_failed, permits_written, error_summary FROM muni_permit_scrape_runs'),
    ).toEqual([{ reports_listed: 2, reports_stored: 2, reports_failed: 0, permits_written: 3, error_summary: null }]);
  });

  it('reads a report once', async () => {
    const path = await dbPath();
    const first = source({ [URL_NOV]: monthReport('2026-11', [permit('R26-3089', 1)]) });
    await scrapePermits({ dbPath: path, scrapeDate: '2026-12-14', ...first });

    const second = source({
      [URL_NOV]: monthReport('2026-11', [permit('R26-3089', 1)]),
      [URL_OCT]: monthReport('2026-10', [permit('R26-2900', 2)]),
    });
    expect(await scrapePermits({ dbPath: path, scrapeDate: '2026-12-15', ...second })).toBe(true);

    expect(second.fetched).toEqual([URL_OCT]);
    expect(await permitRows(path)).toHaveLength(2);
  });

  it("replaces a month's lines when its report is uploaded again", async () => {
    const path = await dbPath();
    await scrapePermits({
      dbPath: path,
      scrapeDate: '2026-12-14',
      ...source({ [URL_NOV]: monthReport('2026-11', [permit('R26-3089', 1), permit('R26-3090', 2)]) }),
    });

    const reuploaded = URL_NOV.replace('t=1', 't=2');
    await scrapePermits({
      dbPath: path,
      scrapeDate: '2026-12-15',
      ...source({ [reuploaded]: monthReport('2026-11', [permit('R26-3091', 3)]) }),
    });

    expect(await permitRows(path)).toEqual([
      { month: '2026-11', line: 1, permit_id: 'R26-3091', valuation: 3, report_url: reuploaded },
    ]);
    const db = await opened(path);
    expect(await db.count('SELECT count(*) FROM muni_permit_reports')).toBe(2);
  });

  describe('stores the other reports and fails the scrape when one', () => {
    async function afterFailure(bad: PermitReport | Error, expected: string): Promise<void> {
      const path = await dbPath();
      const fake = source({ [URL_NOV]: bad, [URL_OCT]: monthReport('2026-10', [permit('R26-2900', 2)]) });

      expect(await scrapePermits({ dbPath: path, scrapeDate: '2026-12-14', ...fake })).toBe(false);

      expect(await permitRows(path)).toEqual([
        { month: '2026-10', line: 1, permit_id: 'R26-2900', valuation: 2, report_url: URL_OCT },
      ]);
      const db = await opened(path);
      const [run] = await db.rows<{ reports_stored: number; reports_failed: number; error_summary: string }>(
        'SELECT reports_stored, reports_failed, error_summary FROM muni_permit_scrape_runs',
      );
      expect(run).toMatchObject({ reports_stored: 1, reports_failed: 1 });
      expect(run?.error_summary).toContain(URL_NOV);
      expect(run?.error_summary).toContain(expected);

      // The failed report is tried again next time.
      const retry = source({ [URL_NOV]: monthReport('2026-11', [permit('R26-3089', 1)]), [URL_OCT]: monthReport('2026-10', []) });
      expect(await scrapePermits({ dbPath: path, scrapeDate: '2026-12-15', ...retry })).toBe(true);
      expect(retry.fetched).toEqual([URL_NOV]);
    }

    it('cannot be read', () => afterFailure(new Error('HTTP 403'), 'HTTP 403'));

    it('lists fewer permits than its Total Records', () =>
      afterFailure({ ...monthReport('2026-11', [permit('R26-3089', 1)]), totalRecords: 2 }, 'Total Records is 2'));

    it("misses its Total Value by more than a dollar", () =>
      afterFailure({ ...monthReport('2026-11', [permit('R26-3089', 1)]), totalValuation: 3 }, 'Total Value is 3.00'));

    it('has a malformed parcel id', () =>
      afterFailure(monthReport('2026-11', [permit('R26-3089', 1, { parcelId: '012161530' })]), 'R26-3089: 012161530'));

    it('covers more than one month', () =>
      afterFailure({ ...monthReport('2026-11', [permit('R26-3089', 1)]), periodEnd: '2026-12-31' }, 'not one calendar month'));
  });

  it('logs a reports page it cannot read, and throws', async () => {
    const path = await dbPath();
    const listReports = async (): Promise<string[]> => {
      throw new Error('HTTP 403 for the reports page');
    };

    await expect(
      scrapePermits({ dbPath: path, scrapeDate: '2026-12-14', listReports, fetchReport: async () => monthReport('2026-11', []) }),
    ).rejects.toThrow('HTTP 403');

    const db = await opened(path);
    expect(await db.rows('SELECT reports_listed, error_summary FROM muni_permit_scrape_runs')).toEqual([
      { reports_listed: null, error_summary: 'Error: HTTP 403 for the reports page' },
    ]);
  });
});
