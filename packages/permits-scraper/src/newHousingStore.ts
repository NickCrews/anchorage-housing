/**
 * Reads and writes for the new-housing scrape. The tables are defined in
 * `@anchorage-housing/db/schema`.
 */

import type { Database } from '@anchorage-housing/db/database';
import { muniPermitNewHousing, muniPermitNewHousingScrapeRuns } from '@anchorage-housing/db/schema';
import type { NewHousingPermit } from '@anchorage-housing/permits-client/dashboard';
import type { IsoDate } from '@anchorage-housing/utils/dates';

/** The columns compared to decide whether a permit changed. */
const VALUE_COLUMNS = [
  'permit_name',
  'application_type',
  'work_type',
  'sub_work_type',
  'status',
  'processed_date',
  'issue_date',
  'dwelling_units',
  'proposed_use',
  'existing_use',
  'town_house',
] as const;

export interface VersionCounts {
  /** Permits with no earlier version. */
  new: number;
  /** Permits whose current version was closed for a new one. */
  changed: number;
  /** Permits whose current version was closed because they were not read. */
  removed: number;
}

/**
 * Make `permits` the current versions as of `scrapeDate`. A permit whose
 * values all match its current version is left alone.
 *
 * Idempotent per scrape date: re-running a day first undoes that day's
 * writes.
 */
export async function recordPermits(
  db: Database,
  scrapeDate: IsoDate,
  permits: readonly NewHousingPermit[],
): Promise<VersionCounts> {
  const date = [scrapeDate];
  await db.run('DELETE FROM muni_permit_new_housing WHERE valid_from = CAST(? AS DATE)', date);
  await db.run('UPDATE muni_permit_new_housing SET valid_to = NULL WHERE valid_to = CAST(? AS DATE)', date);

  await db.run('CREATE OR REPLACE TEMP TABLE stg_new_housing AS FROM muni_permit_new_housing LIMIT 0');
  await db.appendRows(
    muniPermitNewHousing,
    permits.map((permit) => ({ ...permit, validFrom: scrapeDate, validTo: null })),
    { into: 'stg_new_housing' },
  );

  const differs = VALUE_COLUMNS.map((column) => `c.${column} IS DISTINCT FROM s.${column}`).join(' OR ');
  await db.run(
    `
    UPDATE muni_permit_new_housing c SET valid_to = CAST(? AS DATE)
    WHERE c.valid_to IS NULL AND NOT EXISTS (
        SELECT 1 FROM stg_new_housing s
        WHERE s.permit_id = c.permit_id AND NOT (${differs})
    )
    `,
    date,
  );
  await db.run(
    `
    INSERT INTO muni_permit_new_housing
    SELECT s.* FROM stg_new_housing s
    WHERE NOT EXISTS (
        SELECT 1 FROM muni_permit_new_housing c
        WHERE c.permit_id = s.permit_id AND c.valid_to IS NULL
    )
    `,
  );
  await db.run('DROP TABLE stg_new_housing');

  const [counts] = await db.rows<{ new: number; changed: number; removed: number }>(
    `
    SELECT
        count(*) FILTER (WHERE opened AND NOT earlier)::INTEGER AS new,
        count(*) FILTER (WHERE opened AND earlier)::INTEGER AS changed,
        count(*) FILTER (WHERE closed AND NOT opened)::INTEGER AS removed
    FROM (
        SELECT
            permit_id,
            bool_or(valid_from = CAST(? AS DATE)) AS opened,
            bool_or(valid_from < CAST(? AS DATE)) AS earlier,
            bool_or(valid_to = CAST(? AS DATE)) AS closed
        FROM muni_permit_new_housing
        GROUP BY permit_id
    )
    `,
    [scrapeDate, scrapeDate, scrapeDate],
  );
  return counts!;
}

/** Every column, so a caller cannot leave one out by omission. */
export type NewHousingRunRow = Required<typeof muniPermitNewHousingScrapeRuns.$inferInsert>;

export async function logNewHousingRun(db: Database, run: NewHousingRunRow): Promise<void> {
  await db.orm.insert(muniPermitNewHousingScrapeRuns).values(run);
}
