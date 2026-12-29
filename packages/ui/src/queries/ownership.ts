/** Who owns the Muni's dwellings, listed or not, from the parcels' owners of record. */
import { MUNI_CITIES } from '@anchorage-housing/booking-model/estimates';
import { claimsHomeSql } from '@anchorage-housing/booking-model/listings';
import { sqlList } from '@anchorage-housing/utils/sql';

import type { Query } from './database';
import { DWELLING_TYPE } from './records';

/** The fewest dwellings an owner in each band has. */
export const BANDS = [1, 2, 5, 20, 100] as const;
export type Band = (typeof BANDS)[number];
const bandSql = (n: string) => `CASE ${[...BANDS].reverse().map((from) => `WHEN ${n} >= ${from} THEN ${from}`).join(' ')} END`;

/** Land used for something else that has dwellings too. On other land the Muni's living units are mostly mistakes. */
const MIXED_USES = ['Mixed Resi / Com', 'Mixed Resi/Comm', 'Resi Structure on Commercial Land', '4 Living Unit Mix', 'Res Structure on Apt. Value Land'];

/** One row per parcel with dwellings and a named owner: how many, whose, and where the owner's mail goes. */
const HOMES = `(
  SELECT p.parcel_id, p.community_council AS council, ${DWELLING_TYPE} AS type, o.living_units AS homes, ${claimsHomeSql('p.exemption_types_all')}::INTEGER AS lived_in,
         o.combined_owner_id AS owner_id, o.combined_owner_name AS name, o.owner_kind AS kind, upper(trim(p.owner_name)) AS raw_name,
         upper(trim(p.owner_state)) AS state,
         CASE WHEN coalesce(trim(p.owner_state), '') = '' THEN 'unknown'
              WHEN upper(trim(p.owner_state)) <> 'AK' THEN 'outside'
              WHEN upper(trim(p.owner_city)) IN ${sqlList(MUNI_CITIES)} THEN 'muni' ELSE 'alaska' END AS mail
  FROM property_parcels p JOIN derived_combined_owners o USING (parcel_id)
  WHERE o.living_units > 0 AND coalesce(p.land_use, '') NOT ILIKE '%vacant%'
    AND (p.parcel_type IN ('RESIDENTIAL', 'CONDO', 'APARTMENT', 'MOBILE HOME') OR p.land_use IN ${sqlList(MIXED_USES)}))`;

/** Dwellings that are alike in all of these. `band` is how many their owner has anywhere in the Muni. */
export interface HomesRow {
  council: string | null;
  type: string | null;
  kind: string;
  mail: string;
  /** The state of an owner whose mail goes outside Alaska. */
  state: string | null;
  band: Band;
  homes: number;
  /** Those the owner claims as their primary residence. */
  lived_in: number;
}
export const HOMES_SQL: Query<HomesRow> = `
  SELECT h.council, h.type, h.kind, h.mail, CASE WHEN h.mail = 'outside' THEN h.state END AS state, ${bandSql('s.homes')} AS band,
         sum(h.homes)::INTEGER AS homes, sum(h.lived_in)::INTEGER AS lived_in
  FROM ${HOMES} h JOIN (SELECT owner_id, sum(homes) AS homes FROM ${HOMES} GROUP BY 1) s USING (owner_id)
  GROUP BY ALL`;

/** How many owners each band has. `matched` is false when each spelling of a name counts as an owner. */
export interface BandRow {
  matched: boolean;
  band: Band;
  owners: number;
  homes: number;
}
export const OWNER_BANDS_SQL: Query<BandRow> = `
  SELECT matched, ${bandSql('homes')} AS band, count(*)::INTEGER AS owners, sum(homes)::INTEGER AS homes
  FROM (SELECT true AS matched, owner_id AS id, sum(homes) AS homes FROM ${HOMES} GROUP BY 1, 2
        UNION ALL SELECT false, raw_name, sum(homes) FROM ${HOMES} GROUP BY 1, 2)
  GROUP BY ALL ORDER BY 1, 2`;

/** Each owner in the top band. */
export interface LargeOwner {
  id: string;
  name: string;
  kind: string;
  homes: number;
  parcels: number;
  /** How many spellings and companies the parcels name. */
  names: number;
  mail: string;
  state: string | null;
}
export const LARGE_OWNERS_SQL: Query<LargeOwner> = `
  SELECT owner_id AS id, any_value(name) AS name, arg_max(kind, homes) AS kind, sum(homes)::INTEGER AS homes, count(*)::INTEGER AS parcels,
         count(DISTINCT raw_name)::INTEGER AS names, arg_max(mail, homes) AS mail, arg_max(state, homes) AS state
  FROM ${HOMES} GROUP BY 1 HAVING sum(homes) >= ${BANDS.at(-1)} ORDER BY homes DESC, id`;
