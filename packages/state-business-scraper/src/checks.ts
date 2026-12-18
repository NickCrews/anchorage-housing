/**
 * Data-quality checks on the staged downloads, run before the `state_`
 * tables are replaced. Any failed error-severity check leaves every table as
 * it was and makes the scrape exit non-zero, which blocks publishing.
 */

import type { Database } from '@anchorage-housing/db/database';
import type { CheckResult, Severity } from '@anchorage-housing/utils/checks';
import { addDays, type IsoDate } from '@anchorage-housing/utils/dates';
import { sqlList } from '@anchorage-housing/utils/sql';

import {
  CSV_DATE_COLUMNS,
  DOWNLOAD_NAMES,
  NON_DATE_VALUES,
  newestLicenseIssueDate,
  rawTable,
  stagedTable,
  type DownloadName,
  type StagedRead,
} from './store.ts';

/**
 * Fewer rows than this in a download fails the scrape. On 2026-12-14 the
 * files held 99,871 licenses, 104,228 entities, 367,857 officials and
 * 101,300 agents, so a shortfall means a truncated or broken download.
 * Licenses get more room: every license expires on December 31, and a
 * third expire on 2026-12-31, so the count can dip each January
 * until renewals are entered.
 */
export const MIN_ROWS: Record<DownloadName, number> = {
  licenses: 60_000,
  entities: 85_000,
  officials: 300_000,
  agents: 85_000,
};

/**
 * A newest license issue date more than this many days before the scrape
 * date fails `state_downloads_fresh`. A warning: the files looked like a
 * nightly export, holding licenses issued through the day before, and a
 * stalled export still describes the businesses.
 */
export const MAX_SOURCE_AGE_DAYS = 7;

/**
 * More legal names than this shared by several entities fails
 * `state_entity_names_unique`. A license names its owner but no entity
 * number, so a license is linked to its entity by name. On 2026-12-14, 22
 * names (case ignored) belonged to two entities each, mostly foreign
 * companies formed in different states; 13 licenses matched two entities.
 * A warning: the tables are still right, only the name join is ambiguous.
 */
export const MAX_SHARED_ENTITY_NAMES = 100;

export async function runChecks(db: Database, read: StagedRead, scrapeDate: IsoDate): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const check = (name: string, severity: Severity, passed: boolean, detail: string): void => {
    results.push({ name, severity, passed, detail });
  };

  const missing = DOWNLOAD_NAMES.filter((name) => read.missingColumns[name].length);
  check(
    'state_csv_columns',
    'error',
    missing.length === 0,
    missing.length
      ? missing.map((name) => `${name} lacks ${read.missingColumns[name].join(', ')}`).join('; ')
      : 'every download has every column the scrape reads',
  );
  if (missing.length) return results;

  for (const name of DOWNLOAD_NAMES) {
    const rows = await db.count(`SELECT count(*) FROM ${rawTable(name)}`);
    check(`state_${name}_count`, 'error', rows >= MIN_ROWS[name], `${name} has ${rows} rows (min ${MIN_ROWS[name]})`);
  }

  for (const [table, key] of [
    ['state_business_licenses', 'license_number'],
    ['state_entities', 'entity_number'],
  ] as const) {
    const [ids] = await db.rows<{ missing: number; duplicated: number; examples: string[] }>(
      `SELECT coalesce(sum(n) FILTER (WHERE ${key} IS NULL), 0)::INTEGER AS missing, ` +
        `count(*) FILTER (WHERE ${key} IS NOT NULL AND n > 1)::INTEGER AS duplicated, ` +
        `coalesce(list(${key} ORDER BY ${key}) FILTER (WHERE ${key} IS NOT NULL AND n > 1)[1:5], []) AS examples ` +
        `FROM (SELECT ${key}, count(*) AS n FROM ${stagedTable(table)} GROUP BY ${key})`,
    );
    check(
      `${table}_key_unique`,
      'error',
      ids!.missing === 0 && ids!.duplicated === 0,
      `${ids!.duplicated} duplicated values of ${key}, ${ids!.missing} rows without one` +
        (ids!.duplicated ? `; e.g. ${ids!.examples.join(', ')}` : ''),
    );
  }

  // A date the conversion cannot read would be stored as NULL.
  const unparsed: string[] = [];
  for (const [name, columns] of Object.entries(CSV_DATE_COLUMNS) as [DownloadName, readonly string[]][]) {
    for (const column of columns) {
      const value = `nullif(trim("${column}"), '')`;
      const [row] = await db.rows<{ n: number; examples: string[] }>(
        `SELECT count(*)::INTEGER AS n, coalesce(list(DISTINCT ${value})[1:3], []) AS examples FROM ${rawTable(name)} ` +
          `WHERE ${value} IS NOT NULL AND ${value} NOT IN ${sqlList(NON_DATE_VALUES)} ` +
          `AND try_strptime(split_part(${value}, ' ', 1), '%m/%d/%Y') IS NULL`,
      );
      if (row!.n) unparsed.push(`${name}.${column}: ${row!.n} (e.g. ${row!.examples.join(', ')})`);
    }
  }
  check(
    'state_dates_parse',
    'error',
    unparsed.length === 0,
    unparsed.length ? `unreadable dates in ${unparsed.join('; ')}` : 'every date reads as M/D/YYYY',
  );

  // The file is described as active licenses only.
  const inactive = await db.count(
    `SELECT count(*) FROM ${stagedTable('state_business_licenses')} WHERE status IS DISTINCT FROM 'Active'`,
  );
  check('state_licenses_all_active', 'warn', inactive === 0, `${inactive} licenses with a status other than Active`);

  const [shared] = await db.rows<{ names: number; examples: string[] }>(
    'SELECT count(*)::INTEGER AS names, coalesce(list(name ORDER BY name)[1:3], []) AS examples ' +
      `FROM (SELECT upper(legal_name) AS name FROM ${stagedTable('state_entities')} ` +
      'WHERE legal_name IS NOT NULL GROUP BY 1 HAVING count(*) > 1)',
  );
  check(
    'state_entity_names_unique',
    'warn',
    shared!.names <= MAX_SHARED_ENTITY_NAMES,
    `${shared!.names} legal names, case ignored, belong to more than one entity (max ${MAX_SHARED_ENTITY_NAMES})` +
      (shared!.names ? `; e.g. ${shared!.examples.join(', ')}` : ''),
  );

  const newest = await newestLicenseIssueDate(db);
  const oldest = addDays(scrapeDate, -MAX_SOURCE_AGE_DAYS);
  check(
    'state_downloads_fresh',
    'warn',
    newest !== null && newest >= oldest,
    newest === null
      ? 'no license has an issue date'
      : `the newest license was issued ${newest} (oldest allowed ${oldest})`,
  );

  return results;
}
