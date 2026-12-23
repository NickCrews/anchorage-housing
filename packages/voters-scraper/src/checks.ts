/**
 * Data-quality checks on the voter list file, run after it is read and before
 * `state_voters` is replaced. Any failed error-severity check leaves the table
 * as it was and makes `pnpm scrape voters` exit non-zero.
 */

import type { Database } from '@anchorage-housing/db/database';
import type { CheckResult, Severity } from '@anchorage-housing/utils/checks';
import { MUNICIPALITY_ZIPS } from '@anchorage-housing/utils/municipalityZips';
import { sqlList } from '@anchorage-housing/utils/sql';

import { RAW_VOTERS, STAGED_VOTERS, type SourceRead } from './store.ts';

/**
 * Fewer voters than this fails the load. Alaska has about 590,000 registered
 * voters (593,241 on the 2026-04-08 list), so a shortfall means a truncated
 * file or a list of one district.
 */
export const MIN_VOTERS = 450_000;

/**
 * Fewer voters living in one of the Municipality's zip codes than this fails
 * `voter_municipality_count`: 219,461 on the 2026-04-08 list.
 */
export const MIN_MUNICIPALITY_VOTERS = 180_000;

export async function runSourceChecks(
  db: Database,
  source: SourceRead,
  minVoters: number = MIN_VOTERS,
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const check = (name: string, severity: Severity, passed: boolean, detail: string): void => {
    results.push({ name, severity, passed, detail });
  };

  check(
    'voter_file_header',
    'error',
    source.headerProblems.length === 0,
    source.headerProblems.length
      ? `the header differs from the Division's: ${source.headerProblems.slice(0, 5).join(', ')}`
      : 'the header has the Division of Elections columns, in order',
  );
  check(
    'voter_list_date',
    'error',
    source.listDate !== null,
    source.listDate === null
      ? `${source.sourceName} has no date in its name; pass --list-date`
      : `the list is dated ${source.listDate}`,
  );
  if (source.headerProblems.length || source.listDate === null) return results;

  const voters = await db.count(`SELECT count(*) FROM ${STAGED_VOTERS}`);
  check('voter_count', 'error', voters >= minVoters, `${voters} voters (min ${minVoters})`);

  // voter_id keys state_voters.
  const [ids] = await db.rows<{ missing: number; duplicated: number }>(
    'SELECT coalesce(sum(n) FILTER (WHERE voter_id IS NULL), 0)::INTEGER AS missing, ' +
      'count(*) FILTER (WHERE voter_id IS NOT NULL AND n > 1)::INTEGER AS duplicated ' +
      `FROM (SELECT voter_id, count(*) AS n FROM ${STAGED_VOTERS} GROUP BY voter_id)`,
  );
  check(
    'voter_id_unique',
    'error',
    ids?.missing === 0 && ids?.duplicated === 0,
    `${ids?.duplicated ?? 0} duplicated voter numbers, ${ids?.missing ?? 0} voters without one`,
  );

  const [dates] = await db.rows<{ unparsed: number; example: string | null }>(
    'SELECT count(*)::INTEGER AS unparsed, any_value(v) AS example FROM (' +
      ['REG_DATE', 'ORG_REG_DATE', 'DIST_DATE']
        .map(
          (c) =>
            `SELECT "${c}" AS v FROM ${RAW_VOTERS} ` +
            `WHERE nullif(trim("${c}"), '') IS NOT NULL AND try_strptime(trim("${c}"), '%m/%d/%Y') IS NULL`,
        )
        .join(' UNION ALL ') +
      ')',
  );
  check(
    'voter_dates_parse',
    'error',
    dates?.unparsed === 0,
    dates?.unparsed ? `${dates.unparsed} dates are not MM/DD/YYYY, e.g. '${dates.example}'` : 'every date is MM/DD/YYYY',
  );

  const [names] = await db.rows<{ unnamed: number }>(
    `SELECT count(*) FILTER (WHERE last_name IS NULL)::INTEGER AS unnamed FROM ${STAGED_VOTERS}`,
  );
  check('voter_names', 'error', names?.unnamed === 0, `${names?.unnamed ?? 0} voters without a last name`);

  // A registration after the list's date means the date is wrong.
  const latest = await db.value(`SELECT max(registration_date)::VARCHAR FROM ${STAGED_VOTERS}`);
  check(
    'voter_list_date_after_registrations',
    'error',
    latest === null || String(latest) <= source.listDate,
    `the latest registration is ${latest ?? 'none'}, the list is dated ${source.listDate}`,
  );

  // An older list must not replace a newer one.
  const loaded = await db.value('SELECT max(list_date)::VARCHAR FROM state_voters');
  check(
    'voter_list_not_older',
    'error',
    loaded === null || String(loaded) <= source.listDate,
    loaded === null
      ? 'no list loaded before'
      : `the loaded list is dated ${loaded}, this one ${source.listDate}`,
  );

  const inMunicipality = await db.count(
    `SELECT count(*) FROM ${STAGED_VOTERS} WHERE left(residence_zip, 5) IN ${sqlList(MUNICIPALITY_ZIPS)}`,
  );
  check(
    'voter_municipality_count',
    'warn',
    inMunicipality >= MIN_MUNICIPALITY_VOTERS,
    `${inMunicipality} voters live in the Municipality's zip codes (min ${MIN_MUNICIPALITY_VOTERS})`,
  );

  return results;
}
