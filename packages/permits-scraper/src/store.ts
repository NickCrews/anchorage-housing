/**
 * Reads and writes for the permit scrape. The tables are defined in
 * `@anchorage-housing/db/schema`.
 */

import type { Database } from '@anchorage-housing/db/database';
import { muniPermitReports, muniPermits, muniPermitScrapeRuns } from '@anchorage-housing/db/schema';
import type { PermitReport } from '@anchorage-housing/permits-client/report';
import type { IsoDate } from '@anchorage-housing/utils/dates';

/** The URLs of every report already stored. */
export async function storedReportUrls(db: Database): Promise<Set<string>> {
  const rows = await db.rows<{ report_url: string }>('SELECT report_url FROM muni_permit_reports');
  return new Set(rows.map((row) => row.report_url));
}

/**
 * Store one report and replace its month's lines with its own. Returns how
 * many lines were written.
 */
export async function storeReport(
  db: Database,
  scrapeDate: IsoDate,
  url: string,
  report: PermitReport,
): Promise<number> {
  await db.appendRows(muniPermitReports, [
    {
      reportUrl: url,
      scrapeDate,
      periodStart: report.periodStart,
      periodEnd: report.periodEnd,
      totalRecords: report.totalRecords,
      totalValuation: report.totalValuation,
    },
  ]);
  await db.run('DELETE FROM muni_permits WHERE period_start = CAST(? AS DATE)', [report.periodStart]);
  await db.appendRows(
    muniPermits,
    report.permits.map((permit, index) => ({
      periodStart: report.periodStart,
      line: index + 1,
      permitId: permit.permitId,
      application: permit.application,
      workType: permit.workType,
      issuedTo: permit.issuedTo,
      address: permit.address,
      parcelId: permit.parcelId,
      units: permit.units,
      legal: permit.legal,
      valuation: permit.valuation,
      reportUrl: url,
    })),
  );
  return report.permits.length;
}

/** Every column, so a caller cannot leave one out by omission. */
export type RunRow = Required<typeof muniPermitScrapeRuns.$inferInsert>;

export async function logRun(db: Database, run: RunRow): Promise<void> {
  await db.orm.insert(muniPermitScrapeRuns).values(run);
}
