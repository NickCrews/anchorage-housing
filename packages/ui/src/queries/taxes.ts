import { sqlList, sqlLiteral } from '@anchorage-housing/utils/sql';

import type { Query } from './database';
import { HOME_CLASSES, type OwnerCell } from './stock';

/** What property in the Muni is worth to the tax collector, from the `stock_*` tables (`stock.ts`). */

/** The amounts of parcels that are alike, which add up over any set of rows. */
export interface TaxCell {
  council: string | null;
  class: string;
  place: OwnerCell['place'];
  sort: OwnerCell['sort'];
  district: string | null;
  parcels: number;
  dwellings: number;
  /** What it is appraised at, what is taken off for an owner's home, for seniors and veterans, and for institutions, and what is left to tax. */
  value: number;
  homeowner: number;
  personal: number;
  institution: number;
  taxable: number;
  /** The appraised value now, last year and the year before of parcels that belong to no exempt institution, whose earlier values are not on record. */
  now: number;
  before_1: number;
  before_2: number;
  /** The part of `now` in parcels that had no value two years before, and in buildings on land that had none. */
  built: number;
}
export const TAX_CELLS_SQL: Query<TaxCell> = 'SELECT * FROM stock_tax_cells';

/** The appraisal year, or nothing if the parcels were last copied before their earlier values were. */
export const TAX_YEAR_SQL: Query<{ year: number | null }> = 'SELECT max(appraisal_year)::INTEGER AS year FROM stock_values WHERE value_2 > 0';

/** Homes that can be compared one with another: one dwelling on a parcel of its own. */
const HOME = `dwellings = 1 AND class IN ('Houses', 'Condos') AND value > 0 AND building > 0 AND NOT is_institution`;
/** Only a home that had a building two years ago says how values changed. A building being finished rises for another reason. */
const CHANGED = 'value_2 > 0 AND building_2 > 0';

/** The middle home of each class. */
export interface HomeValue {
  class: 'Houses' | 'Condos';
  homes: number;
  value: number;
  /** How much more it is appraised at than two years before, as a share, for the middle half of homes and the middle one. */
  change_low: number;
  change: number;
  change_high: number;
  land_change: number | null;
  building_change: number;
  lot: number | null;
  year: number | null;
  /** The tax district most of them are in. */
  district: string | null;
}
const homeFigures = `class, count(*)::INTEGER AS homes, median(value) AS value,
    quantile_cont(value / value_2 - 1, 0.25) FILTER (WHERE ${CHANGED}) AS change_low, median(value / value_2 - 1) FILTER (WHERE ${CHANGED}) AS change, quantile_cont(value / value_2 - 1, 0.75) FILTER (WHERE ${CHANGED}) AS change_high,
    median(land / nullif(land_2, 0) - 1) FILTER (WHERE ${CHANGED}) AS land_change, median(building / building_2 - 1) FILTER (WHERE ${CHANGED}) AS building_change,
    median(lot_size) AS lot, median(year_built) AS year, mode(district) AS district`;
export const homeValuesSql = (where: string): Query<HomeValue> => `SELECT ${homeFigures} FROM stock_values WHERE ${HOME} AND (${where}) GROUP BY class`;

/** The same in each neighborhood. */
export const COUNCIL_HOMES_SQL: Query<HomeValue & { council: string }> = `
  SELECT council, ${homeFigures} FROM stock_values WHERE ${HOME} AND council IS NOT NULL GROUP BY council, class ORDER BY council`;

/** Houses on ordinary lots, each with what the Muni's houses on lots of about its size and from about its decade have on average. */
const EXPECTED = `(
  SELECT *, avg(land) OVER (PARTITION BY floor(ln(lot_size) * 3)) AS usual_land, avg(building) OVER (PARTITION BY year_built // 10) AS usual_building
  FROM stock_values WHERE ${HOME} AND class = 'Houses' AND land > 0 AND lot_size BETWEEN 1000 AND 5 * 43560 AND year_built IS NOT NULL)`;

/** The average house of an area, beside what it would be worth if its land and building were usual for the size of the lot and the age. */
export interface AverageHouse {
  houses: number;
  value: number;
  land: number;
  usual_land: number;
  building: number;
  usual_building: number;
  lot: number;
  year: number;
}
export const averageHouseSql = (where: string): Query<AverageHouse> => `
  SELECT count(*)::INTEGER AS houses, avg(land + building) AS value, avg(land) AS land, avg(usual_land) AS usual_land, avg(building) AS building, avg(usual_building) AS usual_building, median(lot_size) AS lot, median(year_built) AS year
  FROM ${EXPECTED} WHERE ${where}`;
export const COUNCIL_AVERAGES_SQL: Query<Pick<AverageHouse, 'houses' | 'land' | 'usual_land' | 'building' | 'usual_building'> & { council: string }> = `
  SELECT council, count(*)::INTEGER AS houses, avg(land) AS land, avg(usual_land) AS usual_land, avg(building) AS building, avg(usual_building) AS usual_building
  FROM ${EXPECTED} WHERE council IS NOT NULL GROUP BY 1 ORDER BY 1`;

/** The parcels, other than homes, that an area taxes the most on, with their share of its taxable value. */
export const topParcelsSql = (where: string): Query<{ parcel_id: string; address: string | null; land_use: string | null; taxable: number; share: number }> => `
  WITH taxed AS (SELECT parcel_id, address, class, land_use, taxable, taxable / (sum(taxable) OVER ())::DOUBLE AS share FROM stock_values WHERE taxable > 0 AND (${where}))
  SELECT parcel_id, CASE WHEN address NOT LIKE '%UNKNOWN%' THEN address END AS address, land_use, taxable, share
  FROM taxed WHERE class NOT IN ${sqlList([...HOME_CLASSES])} ORDER BY taxable DESC, parcel_id LIMIT 10`;

/** One parcel, with what it is compared by. */
export interface Taxed {
  parcel_id: string;
  address: string | null;
  council: string | null;
  class: string;
  land_use: string | null;
  dwellings: number;
  value: number;
  value_1: number | null;
  value_2: number | null;
  land: number;
  building: number;
  taxable: number;
  lot_size: number | null;
  year_built: number | null;
  district: string | null;
}
/** Parcels whose address starts with `typed`, or that one by its id. */
export const findParcelsSql = (typed: string): Query<Taxed> => `
  SELECT * FROM (
    SELECT parcel_id, concat_ws(' #', address, unit) AS address, council, class, land_use, dwellings, value, value_1, value_2, land, building, taxable, lot_size, year_built, district FROM stock_values WHERE value > 0
  ) WHERE parcel_id = ${sqlLiteral(typed.trim().replaceAll('-', ''))} OR starts_with(upper(address), ${sqlLiteral(typed.trim().toUpperCase().replace(/\s+/g, ' '))})
  ORDER BY address, parcel_id LIMIT 12`;

/** What similar parcels are compared by. */
export type Alike = Pick<Taxed, 'class' | 'dwellings' | 'lot_size' | 'year_built'>;

/** How far a similar parcel's lot and age can be from the parcel's. */
export const NEAR_LOT = 0.25;
export const NEAR_YEARS = 10;

/** Parcels of the same class with as many dwellings, on a lot of about the same size and from about the same years, in each neighborhood. */
export interface SimilarHere {
  council: string;
  parcels: number;
  value_low: number;
  value: number;
  value_high: number;
  land: number;
  building: number;
  change: number | null;
}
export const similarSql = ({ class: kind, dwellings, lot_size, year_built }: Alike): Query<SimilarHere> => `
  SELECT council, count(*)::INTEGER AS parcels, quantile_cont(value, 0.25) AS value_low, median(value) AS value, quantile_cont(value, 0.75) AS value_high,
         median(land) AS land, median(building) AS building, median(value / value_2 - 1) FILTER (WHERE ${CHANGED}) AS change
  FROM stock_values
  WHERE class = ${sqlLiteral(kind)} AND dwellings = ${dwellings} AND value > 0 AND NOT is_institution AND council IS NOT NULL
    ${lot_size === null ? '' : `AND lot_size BETWEEN ${lot_size * (1 - NEAR_LOT)} AND ${lot_size * (1 + NEAR_LOT)}`}
    ${year_built === null ? '' : `AND year_built BETWEEN ${year_built - NEAR_YEARS} AND ${year_built + NEAR_YEARS}`}
  GROUP BY 1`;
