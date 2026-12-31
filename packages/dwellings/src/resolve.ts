/**
 * The resolver: which dwelling each registration and listing belongs to,
 * worked out afresh from the sources and the reviewed facts, and written over
 * `dwelling_links`. It keeps nothing between runs, so the same sources and
 * facts always give the same links and the same dwelling ids.
 *
 * A dwelling's id is the first of these that applies:
 *
 *   dwlparcel<parcel_id>_<UNIT>       its parcel and unit
 *   dwlparcel<parcel_id>              the one dwelling of its parcel
 *   dwlregistration<registration_id>  the first registration at its address
 *   dwllisting<listing_id>            its listing, with _<parcel_id> when that
 *                                     is on several parcels
 *
 * What is not a dwelling is in none, whatever a fact or rule says: a listing
 * in a lodging or of an RV, a tent or the like (`listing_non_dwellings`), and a
 * registration for one (`registration_non_dwellings`).
 *
 * For the rest, a reviewed fact outranks every rule. Without one, in order:
 *
 * - address: a registration is for the dwelling of the parcel its license
 *   names, when the Muni counts one living unit there. On any other parcel it
 *   is for the unit its address gives; without a unit, for one dwelling shared
 *   by every such registration at that street address of the parcel. When the
 *   license names no parcel, it is the only one at the address, if there is
 *   just one.
 * - matched, shown: a listing is in the dwelling of the registration a
 *   reviewer found to cover it, else of the one it shows, unless a reviewer
 *   ruled that out.
 * - combo: an active listing that covers others (`listing_components`), and
 *   that no reviewer matched to a registration, is in
 *   each of their dwellings when they are in two or more. When they are all in
 *   one, it is in the one its registration gives it, else theirs.
 * - alone: any other active listing is a dwelling of its own.
 * - parcel: a parcel with one living unit is a dwelling by itself, unless
 *   everything known there is another, labelled one.
 *
 * A fact that gives a unit says which dwelling it is. One that gives only the
 * parcel leaves the unit to the listing's registration if that is there too,
 * else to the parcel if it has one living unit; failing both, the record
 * stands for a dwelling of its own on that parcel.
 */

import type { Database } from '@anchorage-housing/db/database';
import { toSqlTimestamp } from '@anchorage-housing/utils/dates';
import { describeError } from '@anchorage-housing/utils/log';

export interface ResolveResult {
  dwellings: number;
  links: number;
}

/** A unit label that is itself an address, as where a parcel has two house numbers: '3844 W 82ND AVE STUDIO'. */
const ADDRESS_LABEL = String.raw`'^(\d+[A-Z]?(?: 1/2)? .+? (?:ST|AVE|RD|DR|LN|CIR|CT|LOOP|PL|WAY|BLVD|HWY|TER|TRL|PKWY|BAY))(?: (.+))?$'`;
const labelStreet = (label: string) => `nullif(regexp_extract(${label}, ${ADDRESS_LABEL}, 1), '')`;
const labelUnit = (label: string) =>
  `CASE WHEN regexp_matches(${label}, ${ADDRESS_LABEL}) THEN nullif(regexp_extract(${label}, ${ADDRESS_LABEL}, 2), '') ELSE ${label} END`;

const unitId = (parcelId: string, label: string) =>
  `'dwlparcel' || ${parcelId} || '_' || trim(regexp_replace(${label}, '[^A-Z0-9]+', '-', 'g'), '-')`;

const STEPS = `
CREATE OR REPLACE TEMP TABLE resolve_parcels AS
SELECT p.parcel_id, a.street, a.unit, coalesce(p.living_units, 0) = 1 AS one_unit
FROM parcel_dwellings p JOIN parcel_addresses a USING (parcel_id);

-- Where each registration is. label is what tells its dwelling from the others
-- on the parcel: its unit, and its street when the parcel is at another.
CREATE OR REPLACE TEMP TABLE resolve_places AS
WITH addressed AS (
    SELECT street, unit, one_unit, min(parcel_id) AS parcel_id
    FROM resolve_parcels
    WHERE street IS NOT NULL
    GROUP BY ALL
    HAVING count(*) = 1
)
SELECT r.registration_id, a.street, a.unit, a.room, f.registration_id IS NOT NULL AS reviewed,
       f.decided_on, f.decided_by, f.note,
       coalesce(f.parcel_id, r.parcel_id, k.parcel_id, b.parcel_id) AS parcel_id,
       CASE WHEN f.registration_id IS NOT NULL THEN f.unit
            WHEN p.street <> a.street THEN concat_ws(' ', a.street, a.unit)
            ELSE a.unit END AS label,
       r.parcel_id IS NOT NULL AS license_names_parcel
FROM registrations r
LEFT JOIN registration_addresses a USING (registration_id)
LEFT JOIN curated_registration_dwellings f USING (registration_id)
LEFT JOIN resolve_parcels p ON p.parcel_id = r.parcel_id
LEFT JOIN addressed k ON k.one_unit AND k.street = a.street AND k.unit IS NOT DISTINCT FROM a.unit
LEFT JOIN addressed b ON NOT b.one_unit AND b.street = a.street AND b.unit IS NULL
WHERE r.registration_id NOT IN (SELECT registration_id FROM registration_non_dwellings);

CREATE OR REPLACE TEMP TABLE resolve_registrations AS
WITH judged AS (
    SELECT l.*,
           coalesce(p.one_unit AND (NOT l.reviewed OR l.label IS NULL OR l.label IS NOT DISTINCT FROM p.unit), false) AS is_parcel
    FROM resolve_places l LEFT JOIN resolve_parcels p USING (parcel_id)
)
SELECT registration_id, parcel_id, room, reviewed, decided_on, decided_by, note,
       CASE WHEN is_parcel THEN 'dwlparcel' || parcel_id
            WHEN parcel_id IS NOT NULL AND label IS NOT NULL THEN ${unitId('parcel_id', 'label')}
            WHEN reviewed OR street IS NULL THEN 'dwlregistration' || registration_id
            ELSE 'dwlregistration' || min(registration_id) FILTER (WHERE NOT reviewed AND street IS NOT NULL)
                OVER (PARTITION BY parcel_id, street, label) END AS dwelling_id,
       CASE WHEN NOT reviewed THEN street ELSE ${labelStreet('label')} END AS street,
       CASE WHEN reviewed AND label IS NOT NULL THEN ${labelUnit('label')} ELSE unit END AS unit,
       json_object('via', CASE WHEN is_parcel AND license_names_parcel THEN 'parcel' ELSE 'address' END, 'street', street, 'unit', unit)::VARCHAR AS evidence
FROM judged;

-- The registration that covers each listing.
CREATE OR REPLACE TEMP TABLE resolve_covering AS
WITH matched AS (
    SELECT listing_id, max(registration_id) AS registration_id
    FROM curated_listing_registrations WHERE verdict = 'is' GROUP BY 1
)
SELECT l.listing_id, coalesce(m.registration_id, l.registration_id) AS registration_id, m.registration_id IS NOT NULL AS matched
FROM listings l
LEFT JOIN matched m USING (listing_id)
LEFT JOIN curated_listing_registrations n
    ON n.listing_id = l.listing_id AND n.registration_id = l.registration_id AND n.verdict = 'is_not'
WHERE l.valid_to IS NULL AND (m.registration_id IS NOT NULL OR n.listing_id IS NULL);

CREATE OR REPLACE TEMP TABLE resolve_non_dwellings AS
SELECT listing_id FROM listing_non_dwellings;

CREATE OR REPLACE TEMP TABLE resolve_listings AS
SELECT f.listing_id, f.parcel_id,
       CASE WHEN f.unit IS NULL AND r.parcel_id = f.parcel_id THEN r.dwelling_id
            WHEN p.one_unit AND (f.unit IS NULL OR f.unit = p.unit) THEN 'dwlparcel' || f.parcel_id
            WHEN f.unit IS NOT NULL THEN ${unitId('f.parcel_id', 'f.unit')}
            -- With facts on several parcels, each is a dwelling of its own.
            WHEN count(DISTINCT f.parcel_id) OVER (PARTITION BY f.listing_id) > 1 THEN 'dwllisting' || f.listing_id || '_' || f.parcel_id
            ELSE 'dwllisting' || f.listing_id END AS dwelling_id,
       CASE WHEN f.unit IS NULL AND r.parcel_id = f.parcel_id THEN r.street ELSE ${labelStreet('f.unit')} END AS street,
       CASE WHEN f.unit IS NULL AND r.parcel_id = f.parcel_id THEN r.unit ELSE ${labelUnit('f.unit')} END AS unit,
       CASE WHEN r.parcel_id = f.parcel_id THEN r.room END AS room,
       'reviewed' AS rule, NULL::VARCHAR AS evidence, f.decided_on, f.decided_by, f.note
FROM curated_listing_dwellings f
LEFT JOIN resolve_parcels p ON p.parcel_id = f.parcel_id
LEFT JOIN resolve_covering c ON c.listing_id = f.listing_id
LEFT JOIN resolve_registrations r ON r.registration_id = c.registration_id
WHERE f.listing_id NOT IN (SELECT listing_id FROM resolve_non_dwellings);

INSERT INTO resolve_listings
SELECT c.listing_id, r.parcel_id, r.dwelling_id, r.street, r.unit, r.room,
       CASE WHEN c.matched THEN 'matched' ELSE 'shown' END,
       json_object('registration_id', c.registration_id)::VARCHAR, NULL, NULL, NULL
FROM resolve_covering c
JOIN resolve_registrations r USING (registration_id)
WHERE c.listing_id NOT IN (SELECT listing_id FROM resolve_listings)
  AND c.listing_id NOT IN (SELECT listing_id FROM resolve_non_dwellings);

CREATE OR REPLACE TEMP TABLE resolve_components AS
SELECT combo_listing_id, component_listing_id FROM listing_components
WHERE combo_listing_id NOT IN (SELECT listing_id FROM resolve_non_dwellings);

INSERT INTO resolve_listings
SELECT listing_id, NULL, 'dwllisting' || listing_id, NULL, NULL, NULL, 'alone', NULL, NULL, NULL, NULL
FROM listings_active
WHERE listing_id NOT IN (SELECT listing_id FROM resolve_listings)
  AND listing_id NOT IN (SELECT listing_id FROM resolve_non_dwellings)
  AND listing_id NOT IN (SELECT combo_listing_id FROM resolve_components);

CREATE OR REPLACE TEMP TABLE resolve_combos AS
SELECT c.combo_listing_id AS listing_id, d.dwelling_id,
       min(d.parcel_id) AS parcel_id, min(d.street) AS street, min(d.unit) AS unit,
       json_object('component_listing_ids', list(c.component_listing_id::VARCHAR ORDER BY c.component_listing_id))::VARCHAR AS evidence,
       count(*) OVER (PARTITION BY c.combo_listing_id) AS dwellings
FROM resolve_components c
JOIN resolve_listings d ON d.listing_id = c.component_listing_id
WHERE c.combo_listing_id NOT IN (SELECT listing_id FROM resolve_listings WHERE rule IN ('reviewed', 'matched'))
GROUP BY c.combo_listing_id, d.dwelling_id;

DELETE FROM resolve_listings WHERE listing_id IN (SELECT listing_id FROM resolve_combos WHERE dwellings > 1);

INSERT INTO resolve_listings
SELECT listing_id, parcel_id, dwelling_id, street, unit, NULL, 'combo', evidence, NULL, NULL, NULL
FROM resolve_combos
WHERE listing_id NOT IN (SELECT listing_id FROM resolve_listings);

-- Dwellings a reviewer recorded, then the parcels that are one themselves.
CREATE OR REPLACE TEMP TABLE resolve_links AS
SELECT 'registration' AS source, registration_id AS source_id, dwelling_id, parcel_id, street, unit, room,
       CASE WHEN reviewed THEN 'reviewed' ELSE 'address' END AS rule,
       CASE WHEN NOT reviewed THEN evidence END AS evidence, decided_on, decided_by, note
FROM resolve_registrations
UNION ALL
SELECT 'listing', listing_id::VARCHAR, dwelling_id, parcel_id, street, unit, room, rule, evidence, decided_on, decided_by, note
FROM resolve_listings
UNION ALL
SELECT 'parcel', f.parcel_id, CASE WHEN f.unit IS NULL OR (p.one_unit AND f.unit = p.unit) THEN 'dwlparcel' || f.parcel_id
            ELSE ${unitId('f.parcel_id', 'f.unit')} END,
       f.parcel_id, ${labelStreet('f.unit')}, ${labelUnit('f.unit')}, NULL, 'reviewed', NULL, f.decided_on, f.decided_by, f.note
FROM curated_dwellings f
LEFT JOIN resolve_parcels p USING (parcel_id);

INSERT INTO resolve_links
WITH known AS (
    SELECT parcel_id, bool_or(dwelling_id = 'dwlparcel' || parcel_id) AS has_own, bool_or(source = 'parcel' AND dwelling_id = 'dwlparcel' || parcel_id) AS recorded
    FROM resolve_links WHERE parcel_id IS NOT NULL GROUP BY 1
)
SELECT 'parcel', p.parcel_id, 'dwlparcel' || p.parcel_id, p.parcel_id, NULL, NULL, NULL, 'parcel', NULL, NULL, NULL, NULL
FROM resolve_parcels p LEFT JOIN known k USING (parcel_id)
WHERE p.one_unit AND coalesce(k.has_own, true) AND NOT coalesce(k.recorded, false);

-- The one dwelling of a parcel is at the parcel's address. A condo's often
-- lacks the unit, and then its registrations give it.
UPDATE resolve_links l SET street = p.street, unit = coalesce(p.unit, r.unit)
FROM resolve_parcels p
LEFT JOIN (
    SELECT dwelling_id, min(unit) AS unit FROM resolve_registrations GROUP BY 1 HAVING count(DISTINCT unit) = 1
) r ON r.dwelling_id = 'dwlparcel' || p.parcel_id
WHERE p.parcel_id = l.parcel_id AND l.dwelling_id = 'dwlparcel' || l.parcel_id;

DELETE FROM dwelling_links;

-- Two facts about a listing can lead to one dwelling.
INSERT INTO dwelling_links
SELECT DISTINCT ON (source, source_id, dwelling_id) source, source_id, dwelling_id, parcel_id, street, unit, room, rule, evidence, decided_on, decided_by, note
FROM resolve_links
ORDER BY ALL;
`;

/**
 * Resolve every record and replace `dwelling_links`, with a row in
 * `dwelling_resolve_runs`. A failed run changes nothing but its log row.
 */
export async function resolveDwellings(db: Database): Promise<ResolveResult> {
  const startedAt = toSqlTimestamp(new Date());
  const log = (result: ResolveResult | null, error: string | null) =>
    db.run('INSERT INTO dwelling_resolve_runs VALUES (?, ?, ?, ?, ?)', [
      startedAt,
      toSqlTimestamp(new Date()),
      result?.dwellings ?? null,
      result?.links ?? null,
      error,
    ]);
  try {
    const result = await db.transaction(async () => {
      for (const step of STEPS.split(/;\s*\n/)) if (step.trim()) await db.run(step);
      return {
        dwellings: await db.count('SELECT count(DISTINCT dwelling_id) FROM dwelling_links'),
        links: await db.count('SELECT count(*) FROM dwelling_links'),
      };
    });
    await log(result, null);
    return result;
  } catch (err) {
    await log(null, describeError(err));
    throw err;
  }
}
