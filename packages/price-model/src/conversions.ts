/**
 * The dwellings listed whole as short-term rentals, as the rent model is asked
 * about them: what each would rent for long-term instead.
 */

import type { ParcelRow } from './parcel.ts';
import { hasDwelling, rentQueryOf } from './parcel.ts';
import type { Example } from './prepare.ts';
import { buildingKindOf, type RentModel, type RentQuery } from './rent.ts';

/** One row per dwelling with an active entire-home listing of it alone, on a parcel. The listing gives its size. */
export const STR_DWELLING_ROWS_SQL = `
WITH alone AS (
    SELECT dwelling_id, parcel_id, source_id::BIGINT AS listing_id
    FROM dwelling_links
    WHERE source = 'listing'
    QUALIFY count(*) OVER (PARTITION BY source_id) = 1
),
listed AS (
    SELECT alone.dwelling_id, alone.parcel_id, l.bathrooms,
        CASE WHEN l.bedrooms = 'Studio' THEN 0 ELSE try_cast(split_part(l.bedrooms, ' ', 1) AS INTEGER) END AS bedrooms
    FROM alone JOIN listings_active l USING (listing_id)
    WHERE l.listing_type = 'entire_home'
),
sizes AS (
    SELECT dwelling_id, any_value(parcel_id) AS parcel_id, mode(bedrooms ORDER BY bedrooms DESC) AS bedrooms,
        max(try_cast(regexp_extract(bathrooms, '^([0-9.]+)', 1) AS DOUBLE)) AS bathrooms
    FROM listed GROUP BY dwelling_id
)
SELECT s.dwelling_id, s.bedrooms, s.bathrooms,
    p.parcel_id, p.parcel_address, p.condo_unit_number, p.parcel_type, p.community_council, p.total_living_units, p.year_built,
    p.appraised_total_value, p.appraised_land_value, p.appraised_building_value
FROM sizes s JOIN property_parcels p USING (parcel_id)
`;

export interface StrDwellingRow extends ParcelRow {
  dwelling_id: string;
  bedrooms: number | null;
  bathrooms: number | null;
}

/** The dwelling let long-term on the usual terms: unfurnished, the tenant paying the utilities. */
export function conversionQuery(row: StrDwellingRow): RentQuery {
  return { ...rentQueryOf(row), bedrooms: row.bedrooms, bathrooms: row.bathrooms, furnished: false, utilitiesIncluded: false };
}

/** Those the Muni counts a dwelling at: elsewhere its values say nothing of one dwelling. */
export const convertible = (rows: readonly StrDwellingRow[]): StrDwellingRow[] => rows.filter(hasDwelling);

const mixKey = (q: RentQuery) => `${buildingKindOf(q)}|${q.bedrooms == null ? '' : Math.min(3, Math.max(1, q.bedrooms))}`;

/**
 * How much each offer counts for so that together they are as many houses,
 * apartments and so on of each size as `queries` are. Posts are mostly of apartments, and
 * short-term rentals mostly houses. A mix no offer has is left out.
 */
export function mixWeights(examples: readonly Example[], queries: readonly RentQuery[]): number[] {
  const count = (list: readonly RentQuery[]) => list.reduce((m, q) => m.set(mixKey(q), (m.get(mixKey(q)) ?? 0) + 1), new Map<string, number>());
  const [wanted, have] = [count(queries), count(examples)];
  return examples.map((e) => (wanted.get(mixKey(e)) ?? 0) / have.get(mixKey(e))!);
}

export interface ConversionGroup {
  name: string;
  dwellings: number;
  average: number;
  low: number;
  high: number;
}

/** The average long-term rent of the dwellings, together, in Girdwood and elsewhere, and by bedrooms. */
export function conversionRents(model: RentModel, rows: readonly StrDwellingRow[]): ConversionGroup[] {
  const usable = convertible(rows);
  const inGirdwood = (r: StrDwellingRow) => r.community_council === 'Girdwood';
  const groups: [name: string, keep: (r: StrDwellingRow) => boolean][] = [
    ['All', () => true],
    ['Girdwood', inGirdwood],
    ['Rest of the Muni', (r) => !inGirdwood(r)],
    ['Studio or 1 bedroom', (r) => r.bedrooms !== null && r.bedrooms <= 1],
    ['2 bedrooms', (r) => r.bedrooms === 2],
    ['3 bedrooms', (r) => r.bedrooms === 3],
    ['4 or more bedrooms', (r) => r.bedrooms !== null && r.bedrooms >= 4],
  ];
  return groups.flatMap(([name, keep]) => {
    const members = usable.filter(keep);
    return members.length ? [{ name, dwellings: members.length, ...model.average(members.map(conversionQuery)) }] : [];
  });
}
