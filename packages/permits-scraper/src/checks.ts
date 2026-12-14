/**
 * Data-quality checks. Each report is checked against itself before it is
 * stored: a report that fails is not stored, and the scrape exits non-zero.
 * The run's checks look at the stored reports as a whole.
 *
 * The Dwelling Units Dashboard is checked the same way: its permits as read,
 * then the stored versions.
 */

import type { Database } from '@anchorage-housing/db/database';
import type { Dashboard } from '@anchorage-housing/permits-client/dashboard';
import type { PermitReport } from '@anchorage-housing/permits-client/report';
import type { CheckResult, Severity } from '@anchorage-housing/utils/checks';
import { addDays, type IsoDate } from '@anchorage-housing/utils/dates';

/**
 * The most the parsed valuations may differ from the report's `Total Value:`.
 * Excel sums unrounded valuations: the 93 reports from January 2019 to
 * November 2026 differ by at most 5 cents.
 */
export const MAX_VALUATION_GAP = 1;

/**
 * A newest stored report whose month started more than this many days
 * before the scrape date fails `permit_report_recent`. A month's report has
 * been published one to four days after the month ends.
 */
export const MAX_REPORT_AGE_DAYS = 75;

/** Why a report cannot be stored; empty when it can. */
export function reportProblems(report: PermitReport): string[] {
  const problems: string[] = [];
  const { periodStart, periodEnd, permits } = report;

  if (permits.length !== report.totalRecords) {
    problems.push(`${permits.length} permit lines, but the report's Total Records is ${report.totalRecords}`);
  }
  const sum = permits.reduce((total, permit) => total + (permit.valuation ?? 0), 0);
  if (Math.abs(sum - report.totalValuation) > MAX_VALUATION_GAP) {
    problems.push(`valuations sum to ${sum.toFixed(2)}, but the report's Total Value is ${report.totalValuation.toFixed(2)}`);
  }
  if (!periodStart.endsWith('-01') || periodEnd.slice(0, 7) !== periodStart.slice(0, 7)) {
    problems.push(`its period ${periodStart} to ${periodEnd} is not one calendar month`);
  }
  const badParcels = permits.filter((permit) => permit.parcelId !== null && !/^\d{11}$/.test(permit.parcelId));
  if (badParcels.length) {
    problems.push(
      `${badParcels.length} parcel ids are not 11 digits; e.g. ` +
        badParcels.slice(0, 3).map((permit) => `${permit.permitId}: ${permit.parcelId}`).join(', '),
    );
  }
  return problems;
}

export async function runStoredChecks(db: Database, scrapeDate: IsoDate): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const check = (name: string, severity: Severity, passed: boolean, detail: string): void => {
    results.push({ name, severity, passed, detail });
  };

  const newest = await db.value("SELECT strftime(max(period_start), '%Y-%m-%d') FROM muni_permits");
  const oldest = addDays(scrapeDate, -MAX_REPORT_AGE_DAYS);
  check(
    'permit_report_recent',
    'warn',
    typeof newest === 'string' && newest >= oldest,
    typeof newest === 'string'
      ? `the newest stored month starts ${newest} (min ${oldest}, ${MAX_REPORT_AGE_DAYS} days before ${scrapeDate})`
      : 'no report is stored',
  );

  // Each month is stored from one report.
  const mixed = await db.count(
    'SELECT count(*) FROM (SELECT period_start FROM muni_permits GROUP BY period_start HAVING count(DISTINCT report_url) > 1)',
  );
  check('permit_month_one_report', 'error', mixed === 0, `${mixed} months hold lines from more than one report`);

  return results;
}

/**
 * Fewer permits than this fails `dashboardProblems`. The dashboard listed
 * 4,203 in December 2026.
 */
export const MIN_NEW_HOUSING_PERMITS = 4_000;

/**
 * A dashboard refreshed more than this many days before the scrape date
 * fails `new_housing_refresh_recent`. The Muni refreshes it daily.
 */
export const MAX_DASHBOARD_REFRESH_AGE_DAYS = 7;

/** Why the dashboard's permits cannot be stored; empty when they can. */
export function dashboardProblems(dashboard: Dashboard): string[] {
  const problems: string[] = [];
  const { permits } = dashboard;

  if (permits.length < MIN_NEW_HOUSING_PERMITS) {
    problems.push(`${permits.length} permits, fewer than ${MIN_NEW_HOUSING_PERMITS}`);
  }
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const { permitId } of permits) (seen.has(permitId) ? repeated : seen).add(permitId);
  if (repeated.size) {
    problems.push(`${repeated.size} permit ids are listed more than once; e.g. ${[...repeated].slice(0, 3).join(', ')}`);
  }
  const badUnits = permits.filter(
    ({ dwellingUnits }) => dwellingUnits !== null && !(Number.isInteger(dwellingUnits) && dwellingUnits >= 0),
  );
  if (badUnits.length) {
    problems.push(
      `${badUnits.length} permits have dwelling units that are not whole numbers of at least 0; e.g. ` +
        badUnits.slice(0, 3).map((permit) => `${permit.permitId}: ${permit.dwellingUnits}`).join(', '),
    );
  }
  return problems;
}

export async function runNewHousingChecks(
  db: Database,
  scrapeDate: IsoDate,
  refreshedAt: string | null,
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const check = (name: string, severity: Severity, passed: boolean, detail: string): void => {
    results.push({ name, severity, passed, detail });
  };

  const oldest = addDays(scrapeDate, -MAX_DASHBOARD_REFRESH_AGE_DAYS);
  check(
    'new_housing_refresh_recent',
    'warn',
    refreshedAt !== null && refreshedAt.slice(0, 10) >= oldest,
    `the dashboard was last refreshed ${refreshedAt ?? 'at an unknown time'} (min ${oldest}, ` +
      `${MAX_DASHBOARD_REFRESH_AGE_DAYS} days before ${scrapeDate})`,
  );

  const multiple = await db.count(
    'SELECT count(*) FROM (SELECT permit_id FROM muni_permit_new_housing WHERE valid_to IS NULL ' +
      'GROUP BY permit_id HAVING count(*) > 1)',
  );
  check('new_housing_one_current_version', 'error', multiple === 0, `${multiple} permits have more than one current version`);

  const overlapping = await db.count(`
    SELECT count(*) FROM muni_permit_new_housing a
    JOIN muni_permit_new_housing b ON a.permit_id = b.permit_id AND a.valid_from < b.valid_from
    WHERE a.valid_to IS NULL OR a.valid_to > b.valid_from`);
  check('new_housing_versions_ordered', 'error', overlapping === 0, `${overlapping} pairs of a permit's versions overlap`);

  return results;
}
