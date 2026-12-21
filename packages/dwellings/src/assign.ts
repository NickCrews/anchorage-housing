/**
 * The assign step: run the rules that place parcels, registrations and
 * listings in dwellings, minting an id for each home they find, and record
 * the placements in `dwelling_assignments`. It runs after each source's
 * scrape and after the dwellings files load.
 *
 * The rules, in order:
 *
 * - parcel@1: a parcel with one living unit is one dwelling. Its dwelling is
 *   minted once; the placement ends if the parcel stops having one unit.
 * - address@1: a registration joins the dwelling of its parcel when the
 *   parcel has one living unit, else the one dwelling whose street and unit
 *   are its own and whose parcel is not another, else a new dwelling for its
 *   street and unit. A registration
 *   keeps its placement after its address changes; dwelling_conflicts shows
 *   the change.
 * - printed_id@1: an active listing joins the dwelling of the registration
 *   it prints, in the registration's room.
 * - unlinked@1: an active listing that prints no placed registration and
 *   covers no other listing is a dwelling of its own.
 * - combo@1: an active listing that covers others (listing_components)
 *   covers each of their dwellings.
 *
 * The listing rules are recomputed for active listings on every run: a
 * placement they no longer make is ended. A listing that is no longer
 * active keeps the placements it had.
 */

import type { Database } from '@anchorage-housing/db/database';
import { NEW_DWELLING_ID_SQL } from '@anchorage-housing/db/dwellingViews';
import { toSqlTimestamp, type IsoDate } from '@anchorage-housing/utils/dates';
import { describeError } from '@anchorage-housing/utils/log';

export interface AssignResult {
  minted: number;
  assigned: number;
  ended: number;
}

/** The rules recomputed on every run, and the records they are recomputed for. */
const RECOMPUTED_SCOPE = `(
    (a.rule = 'parcel@1')
    OR (a.rule IN ('printed_id@1', 'unlinked@1', 'combo@1')
        AND a.source_id IN (SELECT listing_id::VARCHAR FROM listings_active))
)`;

const STEPS = String.raw`
CREATE OR REPLACE TEMP TABLE assign_minted (dwelling_id VARCHAR);

-- parcel@1
INSERT INTO dwelling_ids
SELECT ${NEW_DWELLING_ID_SQL}, $on, 'parcel@1', a.street, a.unit, p.parcel_id
FROM property_parcels p
JOIN parcel_addresses a USING (parcel_id)
WHERE p.total_living_units = 1
  AND p.parcel_id NOT IN (SELECT parcel_id FROM dwelling_ids WHERE minted_by = 'parcel@1')
RETURNING dwelling_id;

CREATE OR REPLACE TEMP TABLE assign_desired AS
SELECT 'parcel' AS source, p.parcel_id AS source_id, d.dwelling_id, 'is' AS relation,
       NULL::VARCHAR AS room, 'parcel@1' AS rule, NULL::VARCHAR AS evidence
FROM property_parcels p
JOIN dwelling_ids d ON d.minted_by = 'parcel@1' AND d.parcel_id = p.parcel_id
WHERE p.total_living_units = 1;

-- address@1: registrations not yet placed.
CREATE OR REPLACE TEMP TABLE assign_registrations AS
WITH pending AS (
    SELECT r.registration_id, a.street, a.unit, a.room, r.parcel_id
    FROM registrations r
    JOIN registration_addresses a USING (registration_id)
    WHERE r.registration_id NOT IN (
        SELECT source_id FROM dwelling_assignments
        WHERE source = 'registration' AND rule = 'address@1' AND ended_on IS NULL
    )
),
keys AS (
    SELECT street, unit, min(dwelling_id) AS dwelling_id, min(parcel_id) AS parcel_id
    FROM dwelling_identities
    WHERE street IS NOT NULL
    GROUP BY street, unit
    HAVING count(*) = 1
)
SELECT
    p.*,
    coalesce(d.dwelling_id, k.dwelling_id) AS dwelling_id,
    CASE WHEN d.dwelling_id IS NOT NULL THEN 'parcel' WHEN k.dwelling_id IS NOT NULL THEN 'address' ELSE 'new' END AS via,
    coalesce(p.street || '|' || coalesce(p.unit, ''), 'registration:' || p.registration_id) AS key
FROM pending p
LEFT JOIN assign_desired d ON d.source = 'parcel' AND d.source_id = p.parcel_id
LEFT JOIN keys k ON k.street = p.street AND k.unit IS NOT DISTINCT FROM p.unit
    AND (k.parcel_id IS NULL OR p.parcel_id IS NULL OR k.parcel_id = p.parcel_id);

CREATE OR REPLACE TEMP TABLE assign_new_keys AS
SELECT ${NEW_DWELLING_ID_SQL} AS dwelling_id, *
FROM (
    SELECT key, any_value(street) AS street, any_value(unit) AS unit, mode(parcel_id) AS parcel_id
    FROM assign_registrations
    WHERE via = 'new'
    GROUP BY key
);

INSERT INTO dwelling_ids
SELECT dwelling_id, $on, 'address@1', street, unit, parcel_id FROM assign_new_keys
RETURNING dwelling_id;

UPDATE assign_registrations r SET dwelling_id = k.dwelling_id
FROM assign_new_keys k
WHERE r.via = 'new' AND k.key = r.key;

INSERT INTO assign_desired
SELECT 'registration', registration_id, dwelling_id, 'is', room, 'address@1',
       json_object('via', via, 'street', street, 'unit', unit)::VARCHAR
FROM assign_registrations;

-- printed_id@1
CREATE OR REPLACE TEMP TABLE assign_registration_dwellings AS
SELECT
    m.source_id AS registration_id,
    min(m.dwelling_id) AS dwelling_id,
    arg_min(m.room, m.dwelling_id) AS room
FROM (
    SELECT source_id, dwelling_id, room FROM dwelling_members WHERE source = 'registration' AND relation = 'is'
    UNION ALL
    SELECT source_id, dwelling_id, room FROM assign_desired WHERE source = 'registration'
) m
GROUP BY m.source_id;

INSERT INTO assign_desired
SELECT 'listing', l.listing_id::VARCHAR, r.dwelling_id, 'is', r.room, 'printed_id@1',
       json_object('registration_id', l.registration_id)::VARCHAR
FROM listings_active l
JOIN assign_registration_dwellings r ON r.registration_id = l.registration_id;

-- unlinked@1
CREATE OR REPLACE TEMP TABLE assign_components AS SELECT * FROM listing_components;

CREATE OR REPLACE TEMP TABLE assign_unlinked AS
SELECT
    l.listing_id::VARCHAR AS source_id,
    l.registration_id,
    (SELECT max(a.dwelling_id) FROM dwelling_assignments a
     WHERE a.source = 'listing' AND a.source_id = l.listing_id::VARCHAR
       AND a.rule = 'unlinked@1' AND a.ended_on IS NULL) AS dwelling_id
FROM listings_active l
WHERE l.listing_id::VARCHAR NOT IN (SELECT source_id FROM assign_desired WHERE source = 'listing')
  AND l.listing_id NOT IN (SELECT combo_listing_id FROM assign_components);

UPDATE assign_unlinked SET dwelling_id = ${NEW_DWELLING_ID_SQL} WHERE dwelling_id IS NULL;

INSERT INTO dwelling_ids
SELECT dwelling_id, $on, 'unlinked@1', NULL, NULL, NULL
FROM assign_unlinked
WHERE dwelling_id NOT IN (SELECT dwelling_id FROM dwelling_ids)
RETURNING dwelling_id;

INSERT INTO assign_desired
SELECT 'listing', source_id, dwelling_id, 'is', NULL, 'unlinked@1',
       json_object('registration_id', registration_id)::VARCHAR
FROM assign_unlinked;

-- combo@1
INSERT INTO assign_desired
SELECT 'listing', c.combo_listing_id::VARCHAR, d.dwelling_id, 'covers', NULL, 'combo@1',
       json_object('component_listing_ids', list(c.component_listing_id::VARCHAR ORDER BY c.component_listing_id))::VARCHAR
FROM assign_components c
JOIN assign_desired d ON d.source = 'listing' AND d.relation = 'is' AND d.source_id = c.component_listing_id::VARCHAR
GROUP BY c.combo_listing_id, d.dwelling_id;
`;

/** Split `STEPS` into statements; `RETURNING` ones are counted as mints. */
function statements(): { sql: string; mints: boolean }[] {
  return STEPS.split(/;\s*\n/)
    .map((s) => s.trim())
    .filter((s) => s.replace(/--.*$/gm, '').trim() !== '')
    .map((s) => ({ sql: s, mints: /RETURNING dwelling_id$/.test(s) }));
}

const matches = (a: string, d: string) =>
  `${d}.source = ${a}.source AND ${d}.source_id = ${a}.source_id AND ${d}.dwelling_id = ${a}.dwelling_id
   AND ${d}.relation = ${a}.relation AND ${d}.rule = ${a}.rule`;

/**
 * Run the rules as of `on` and record what changed, with a row in
 * `dwelling_assign_runs`. A failed run changes nothing but its log row.
 */
export async function assignDwellings(db: Database, on: IsoDate): Promise<AssignResult> {
  const startedAt = toSqlTimestamp(new Date());
  try {
    const result = await db.transaction(async () => {
      let minted = 0;
      for (const { sql, mints } of statements()) {
        const bound = sql.replaceAll('$on', `DATE '${on}'`);
        if (mints) minted += (await db.rows(bound)).length;
        else await db.run(bound);
      }
      // A placement ended today and made again is reopened, not duplicated.
      await db.run(
        `UPDATE dwelling_assignments a SET ended_on = NULL
         WHERE a.ended_on = DATE '${on}'
           AND EXISTS (SELECT 1 FROM assign_desired d WHERE ${matches('a', 'd')})
           AND NOT EXISTS (SELECT 1 FROM dwelling_assignments o WHERE o.ended_on IS NULL AND ${matches('a', 'o')})`,
      );
      const ended = await db.count(
        `SELECT count(*) FROM dwelling_assignments a
         WHERE a.ended_on IS NULL AND ${RECOMPUTED_SCOPE}
           AND NOT EXISTS (SELECT 1 FROM assign_desired d WHERE ${matches('a', 'd')})`,
      );
      await db.run(
        `UPDATE dwelling_assignments a SET ended_on = DATE '${on}'
         WHERE a.ended_on IS NULL AND ${RECOMPUTED_SCOPE}
           AND NOT EXISTS (SELECT 1 FROM assign_desired d WHERE ${matches('a', 'd')})`,
      );
      const inserted = await db.rows(
        `INSERT INTO dwelling_assignments
         SELECT DATE '${on}', d.source, d.source_id, d.dwelling_id, d.relation, d.room, d.rule, d.evidence, NULL
         FROM assign_desired d
         WHERE NOT EXISTS (SELECT 1 FROM dwelling_assignments a WHERE a.ended_on IS NULL AND ${matches('a', 'd')})
         RETURNING dwelling_id`,
      );
      return { minted, assigned: inserted.length, ended };
    });
    await db.run('INSERT INTO dwelling_assign_runs VALUES (?, ?, ?, ?, ?, ?, NULL)', [
      on,
      startedAt,
      toSqlTimestamp(new Date()),
      result.minted,
      result.assigned,
      result.ended,
    ]);
    return result;
  } catch (err) {
    await db.run('INSERT INTO dwelling_assign_runs VALUES (?, ?, ?, NULL, NULL, NULL, ?)', [
      on,
      startedAt,
      toSqlTimestamp(new Date()),
      describeError(err),
    ]);
    throw err;
  }
}
