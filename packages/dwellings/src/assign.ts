/**
 * The assign step: run the rules that place parcels, registrations and
 * listings in dwellings, minting an id for each dwelling they find, and record
 * the placements in `dwelling_assignments`. It runs after each source's
 * scrape and after the dwellings files load.
 *
 * The rules, in order:
 *
 * - parcel@2: each living unit the Muni counts on a residential parcel is a
 *   dwelling, as is the one living unit of any other parcel. The dwellings the
 *   other records name come first; an unnamed dwelling, one only the count says
 *   exists, stands for each unit left over. When the count goes down, the
 *   unnamed dwellings beyond it are retired: their placement ends. When it goes
 *   up again they come back before any is minted. A dwelling another record
 *   names is never retired, so a parcel can hold more than its count;
 *   dwelling_conflicts shows it.
 * - address@2: a registration joins the one dwelling whose street and unit are
 *   its own and whose parcel is not another; else the dwelling of its parcel
 *   when the parcel has one living unit; else it claims an unnamed dwelling of
 *   its parcel, which takes its address; else it is a new dwelling. Which
 *   unnamed dwelling it claims is arbitrary, since nothing tells them apart.
 *   A registration keeps its placement after its address changes;
 *   dwelling_conflicts shows the change.
 * - printed_id@1: an active listing joins the dwelling of the registration
 *   it prints, in the registration's room.
 * - matched_id@1: an active listing that shows no id on file joins the
 *   dwelling of the registration a decision matched it to
 *   (listing_registration_matches), in the registration's room.
 * - unlinked@1: an active listing with neither and
 *   covers no other listing is a dwelling of its own.
 * - combo@2: an active listing that covers others (listing_components)
 *   covers each of their dwellings when they are in two or more. When they are
 *   all in one, such as the rooms of a house, it is a listing of that dwelling:
 *   the one its registration gives it, else theirs.
 *
 * The listing rules are recomputed for active listings on every run: a
 * placement they no longer make is ended. A listing that is no longer
 * active keeps the placements it had.
 *
 * A dwelling's id is permanent, so a wrong count must not mint many: a run
 * where parcel@2 would add or retire more than PARCEL_CHANGE_LIMIT dwellings
 * stops and changes nothing, until it is run with allowLargeChange. The rule's
 * first run has no earlier count to differ from.
 */

import type { Database } from '@anchorage-housing/db/database';
import { NEW_DWELLING_ID_SQL, RESIDENTIAL_PARCEL_TYPES } from '@anchorage-housing/db/dwellingViews';
import { toSqlTimestamp, type IsoDate } from '@anchorage-housing/utils/dates';
import { describeError } from '@anchorage-housing/utils/log';

export interface AssignResult {
  minted: number;
  assigned: number;
  ended: number;
}

/** The most dwellings a change in the parcels' counts may add and retire in one run. Anchorage builds a few hundred dwellings a year. */
export const PARCEL_CHANGE_LIMIT = 300;

export interface AssignOptions {
  /** Add and retire dwellings even beyond PARCEL_CHANGE_LIMIT. */
  allowLargeChange?: boolean;
}

/** The rules recomputed on every run, and the records they are recomputed for. */
const RECOMPUTED_SCOPE = `(
    (a.source = 'parcel')
    OR (a.rule IN ('printed_id@1', 'matched_id@1', 'unlinked@1', 'combo@1', 'combo@2')
        AND a.source_id IN (SELECT listing_id::VARCHAR FROM listings_active))
)`;

const PARCEL_STEPS = String.raw`
-- Every dwelling before this run, with what its records say of it.
CREATE OR REPLACE TEMP TABLE assign_before AS
SELECT dwelling_id, parcel_id, street, unit, counted_only FROM dwellings;

-- The unnamed dwellings each parcel should have.
CREATE OR REPLACE TEMP TABLE assign_expected AS
SELECT p.parcel_id, p.living_units,
       greatest((CASE WHEN p.living_units = 1 OR p.parcel_type IN (${RESIDENTIAL_PARCEL_TYPES.map((t) => `'${t}'`).join(', ')})
                 THEN coalesce(p.living_units, 0) ELSE 0 END)
                - (p.dwellings - p.dwellings_counted_only), 0) AS unnamed
FROM parcel_dwellings p;

-- The ones it has, the longest standing first, then those retired from it.
CREATE OR REPLACE TEMP TABLE assign_unnamed AS
WITH candidates AS (
    SELECT dwelling_id, parcel_id, street, unit, true AS in_force FROM assign_before WHERE counted_only
    UNION ALL
    SELECT dwelling_id, parcel_id, street, unit, false FROM dwelling_ids
    WHERE minted_by IN ('parcel@1', 'parcel@2')
      AND dwelling_id NOT IN (SELECT dwelling_id FROM assign_before)
      AND dwelling_id NOT IN (SELECT dwelling_id FROM dwelling_merge_targets)
      AND dwelling_id NOT IN (SELECT dwelling_id FROM dwelling_decisions)
)
SELECT c.*, e.living_units,
       row_number() OVER (PARTITION BY c.parcel_id ORDER BY c.in_force DESC, i.minted_on, c.dwelling_id) <= coalesce(e.unnamed, 0) AS kept
FROM candidates c
JOIN dwelling_ids i USING (dwelling_id)
LEFT JOIN assign_expected e ON e.parcel_id = c.parcel_id;

CREATE OR REPLACE TEMP TABLE assign_new_unnamed AS
SELECT ${NEW_DWELLING_ID_SQL} AS dwelling_id, e.parcel_id,
       -- The address of a parcel with several is not any one dwelling's own.
       CASE WHEN e.living_units = 1 THEN a.street END AS street,
       CASE WHEN e.living_units = 1 THEN a.unit END AS unit,
       e.living_units
FROM (
    SELECT parcel_id, living_units, unnest(range(unnamed - coalesce(kept, 0))) AS n
    FROM assign_expected
    LEFT JOIN (SELECT parcel_id, count(*) FILTER (WHERE kept) AS kept FROM assign_unnamed GROUP BY 1) USING (parcel_id)
    WHERE unnamed > coalesce(kept, 0)
) e
LEFT JOIN parcel_addresses a USING (parcel_id);
`;

/** How many dwellings the parcels' counts add and retire, and the parcels it changes most. */
const PARCEL_CHANGE = `
SELECT parcel_id, living_units, sum(added)::INTEGER AS added, sum(retired)::INTEGER AS retired
FROM (
    SELECT parcel_id, living_units, 1 AS added, 0 AS retired FROM assign_new_unnamed
    UNION ALL
    SELECT parcel_id, living_units, (kept AND NOT in_force)::INTEGER, (in_force AND NOT kept)::INTEGER FROM assign_unnamed
)
GROUP BY ALL
HAVING sum(added + retired) > 0
ORDER BY sum(added + retired) DESC, parcel_id`;

const STEPS = String.raw`
-- parcel@2
INSERT INTO dwelling_ids
SELECT dwelling_id, $on, 'parcel@2', street, unit, parcel_id FROM assign_new_unnamed
RETURNING dwelling_id;

-- The unnamed dwellings of this run.
CREATE OR REPLACE TEMP TABLE assign_kept AS
SELECT dwelling_id, parcel_id, street, unit, living_units FROM assign_unnamed WHERE kept
UNION ALL
SELECT dwelling_id, parcel_id, street, unit, living_units FROM assign_new_unnamed;

-- A parcel's placement holds while its dwelling, after merges, is unnamed and
-- kept or is named by another record. It keeps the rule version that made it.
CREATE OR REPLACE TEMP TABLE assign_desired AS
WITH placed AS (
    SELECT a.source_id AS parcel_id, a.dwelling_id, arg_max(a.rule, a.assigned_on) AS rule, bool_or(a.ended_on IS NULL) AS is_open
    FROM dwelling_assignments a
    WHERE a.source = 'parcel'
    GROUP BY ALL
)
SELECT 'parcel' AS source, parcel_id AS source_id, dwelling_id, 'is' AS relation,
       NULL::VARCHAR AS room, rule, NULL::VARCHAR AS evidence
FROM placed p
LEFT JOIN dwelling_merge_targets t USING (dwelling_id)
WHERE is_open AND coalesce(t.merged_into, dwelling_id) IN (
    SELECT dwelling_id FROM assign_before WHERE NOT counted_only
    UNION ALL
    SELECT dwelling_id FROM assign_kept
)
UNION
SELECT 'parcel', k.parcel_id, k.dwelling_id, 'is', NULL, coalesce(p.rule, 'parcel@2'), NULL
FROM assign_kept k
LEFT JOIN placed p ON p.dwelling_id = k.dwelling_id AND p.parcel_id = k.parcel_id;

-- address@2: registrations not yet placed.
CREATE OR REPLACE TEMP TABLE assign_registrations AS
WITH pending AS (
    SELECT r.registration_id, a.street, a.unit, a.room, r.parcel_id
    FROM registrations r
    JOIN registration_addresses a USING (registration_id)
    WHERE r.registration_id NOT IN (
        SELECT source_id FROM dwelling_assignments
        WHERE source = 'registration' AND rule IN ('address@1', 'address@2') AND ended_on IS NULL
    )
),
-- An unnamed dwelling among several has no address to match.
places AS (
    SELECT dwelling_id, parcel_id, street, unit FROM assign_before WHERE NOT counted_only
    UNION ALL
    SELECT dwelling_id, parcel_id, street, unit FROM assign_kept WHERE living_units = 1
),
keys AS (
    SELECT street, unit, min(dwelling_id) AS dwelling_id, min(parcel_id) AS parcel_id
    FROM places
    WHERE street IS NOT NULL
    GROUP BY street, unit
    HAVING count(*) = 1
),
-- The dwelling of a parcel with one living unit: where a person has recorded
-- others there, the one the parcel's count placed.
single AS (
    SELECT p.parcel_id, coalesce(min(d.dwelling_id), min(p.dwelling_id)) AS dwelling_id
    FROM places p
    JOIN parcel_dwellings n ON n.parcel_id = p.parcel_id AND n.living_units = 1
    LEFT JOIN assign_desired d ON d.source_id = p.parcel_id AND d.dwelling_id = p.dwelling_id
    GROUP BY p.parcel_id
    HAVING count(d.dwelling_id) = 1 OR count(*) = 1
)
SELECT
    p.*,
    coalesce(k.dwelling_id, s.dwelling_id) AS dwelling_id,
    CASE WHEN k.dwelling_id IS NOT NULL THEN 'address' WHEN s.dwelling_id IS NOT NULL THEN 'parcel' ELSE 'new' END AS via,
    coalesce(p.street || '|' || coalesce(p.unit, ''), 'registration:' || p.registration_id) AS key
FROM pending p
LEFT JOIN single s ON s.parcel_id = p.parcel_id
LEFT JOIN keys k ON k.street = p.street AND k.unit IS NOT DISTINCT FROM p.unit
    AND (k.parcel_id IS NULL OR p.parcel_id IS NULL OR k.parcel_id = p.parcel_id);

-- Each address with no dwelling yet, and the unnamed dwelling it claims.
CREATE OR REPLACE TEMP TABLE assign_new_keys AS
WITH addresses AS (
    SELECT key, any_value(street) AS street, any_value(unit) AS unit, mode(parcel_id) AS parcel_id
    FROM assign_registrations
    WHERE via = 'new'
    GROUP BY key
)
SELECT a.*, u.dwelling_id IS NOT NULL AS claimed, coalesce(u.dwelling_id, ${NEW_DWELLING_ID_SQL}) AS dwelling_id
FROM (SELECT *, row_number() OVER (PARTITION BY parcel_id ORDER BY key) AS n FROM addresses) a
LEFT JOIN (SELECT *, row_number() OVER (PARTITION BY parcel_id ORDER BY dwelling_id) AS n FROM assign_kept) u
    ON u.parcel_id = a.parcel_id AND u.n = a.n;

INSERT INTO dwelling_ids
SELECT dwelling_id, $on, 'address@2', street, unit, parcel_id FROM assign_new_keys WHERE NOT claimed
RETURNING dwelling_id;

UPDATE assign_registrations r SET dwelling_id = k.dwelling_id, via = CASE WHEN k.claimed THEN 'unnamed' ELSE 'new' END
FROM assign_new_keys k
WHERE r.via = 'new' AND k.key = r.key;

INSERT INTO assign_desired
SELECT 'registration', registration_id, dwelling_id, 'is', room, 'address@2',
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

-- matched_id@1
INSERT INTO assign_desired
SELECT 'listing', l.listing_id::VARCHAR, r.dwelling_id, 'is', r.room, 'matched_id@1',
       json_object('registration_id', m.registration_id)::VARCHAR
FROM listings_active l
JOIN listing_registration_matches m USING (listing_id)
JOIN assign_registration_dwellings r ON r.registration_id = m.registration_id;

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

-- combo@2. A decision on where a component is outranks its rule.
CREATE OR REPLACE TEMP TABLE assign_covered AS
WITH decided AS (
    SELECT source_id, dwelling_id FROM dwelling_decisions WHERE source = 'listing' AND verdict = 'is'
),
component_dwellings AS (
    SELECT source_id, dwelling_id FROM decided
    UNION
    SELECT source_id, dwelling_id FROM assign_desired
    WHERE source = 'listing' AND relation = 'is' AND source_id NOT IN (SELECT source_id FROM decided)
),
covered AS (
    SELECT c.combo_listing_id::VARCHAR AS source_id, coalesce(t.merged_into, d.dwelling_id) AS dwelling_id,
           json_object('component_listing_ids', list(c.component_listing_id::VARCHAR ORDER BY c.component_listing_id))::VARCHAR AS evidence
    FROM assign_components c
    JOIN component_dwellings d ON d.source_id = c.component_listing_id::VARCHAR
    LEFT JOIN dwelling_merge_targets t ON t.dwelling_id = d.dwelling_id
    GROUP BY ALL
)
SELECT *, count(*) OVER (PARTITION BY source_id) AS dwellings FROM covered;

INSERT INTO assign_desired
SELECT 'listing', source_id, dwelling_id, CASE WHEN dwellings > 1 THEN 'covers' ELSE 'is' END, NULL, 'combo@2', evidence
FROM assign_covered
WHERE dwellings > 1 OR source_id NOT IN (SELECT source_id FROM assign_desired WHERE source = 'listing');
`;

/** Split `steps` into statements; `RETURNING` ones are counted as mints. */
function statements(steps: string): { sql: string; mints: boolean }[] {
  return steps.split(/;\s*\n/)
    .map((s) => s.trim())
    .filter((s) => s.replace(/--.*$/gm, '').trim() !== '')
    .map((s) => ({ sql: s, mints: /RETURNING dwelling_id$/.test(s) }));
}

const matches = (a: string, d: string) =>
  `${d}.source = ${a}.source AND ${d}.source_id = ${a}.source_id AND ${d}.dwelling_id = ${a}.dwelling_id
   AND ${d}.relation = ${a}.relation AND ${d}.rule = ${a}.rule`;

/** Throws if the parcels' counts change more dwellings than a run may. */
async function checkParcelChange(db: Database): Promise<void> {
  if ((await db.count("SELECT count(*) FROM dwelling_ids WHERE minted_by = 'parcel@2'")) === 0) return;
  const changes = await db.rows<{ parcel_id: string; living_units: number | null; added: number; retired: number }>(PARCEL_CHANGE);
  const total = (key: 'added' | 'retired') => changes.reduce((sum, c) => sum + c[key], 0);
  const [added, retired] = [total('added'), total('retired')];
  if (added + retired <= PARCEL_CHANGE_LIMIT) return;
  const examples = changes
    .slice(0, 5)
    .map((c) => `${c.parcel_id} (${c.living_units ?? 0} living units: ${c.added} added, ${c.retired} retired)`);
  throw new Error(
    `the parcels' living units would add ${added} dwellings and retire ${retired} on ${changes.length} parcels, more than ` +
      `${PARCEL_CHANGE_LIMIT} in one run. Nothing was changed. If the counts are right, run it with --allow-large-change. ` +
      `The most changed: ${examples.join('; ')}`,
  );
}

/**
 * Run the rules as of `on` and record what changed, with a row in
 * `dwelling_assign_runs`. A failed run changes nothing but its log row.
 */
export async function assignDwellings(db: Database, on: IsoDate, { allowLargeChange = false }: AssignOptions = {}): Promise<AssignResult> {
  const startedAt = toSqlTimestamp(new Date());
  try {
    const result = await db.transaction(async () => {
      let minted = 0;
      for (const { sql } of statements(PARCEL_STEPS)) await db.run(sql);
      if (!allowLargeChange) await checkParcelChange(db);
      for (const { sql, mints } of statements(STEPS)) {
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
