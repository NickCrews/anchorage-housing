/**
 * One parcel from the Muni's records, whether or not it was ever advertised,
 * and what the models are asked about it.
 */

import type { RentQuery } from './rent.ts';
import type { SaleQuery } from './sale.ts';

/** The columns of `property_parcels` that make a `ParcelRow`. */
export const PARCEL_COLUMNS = `parcel_id, parcel_address, condo_unit_number, parcel_type, community_council, total_living_units, year_built,
    appraised_total_value, appraised_land_value, appraised_building_value`;

export interface ParcelRow {
  parcel_id: string;
  parcel_address: string | null;
  condo_unit_number: string | null;
  parcel_type: string | null;
  community_council: string | null;
  total_living_units: number | null;
  year_built: number | null;
  appraised_total_value: number | null;
  appraised_land_value: number | null;
  appraised_building_value: number | null;
}

const literal = (text: string) => `'${text.replaceAll("'", "''")}'`;

/** The parcel with an id, typed with or without its dashes. */
export function parcelByIdSql(parcelId: string): string {
  return `SELECT ${PARCEL_COLUMNS} FROM property_parcels WHERE parcel_id = ${literal(parcelId.replaceAll('-', '').trim())}`;
}

/** The parcels whose address starts with `text`, or whose id is `text`. */
export function parcelSearchSql(text: string, limit: number): string {
  const typed = text.trim().toUpperCase();
  return `SELECT ${PARCEL_COLUMNS} FROM property_parcels
    WHERE starts_with(upper(trim(parcel_address)), ${literal(typed)}) OR parcel_id = ${literal(typed.replaceAll('-', ''))}
    ORDER BY parcel_address, condo_unit_number, parcel_id LIMIT ${limit}`;
}

/** The Muni counts a dwelling on the parcel, so there is one to rent. */
export function hasDwelling(parcel: ParcelRow): boolean {
  return (parcel.total_living_units ?? 0) > 0;
}

/** The rent of one dwelling on the parcel, its size unknown. */
export function rentQueryOf(parcel: ParcelRow): RentQuery {
  return {
    bedrooms: null,
    area: parcel.community_council,
    parcelType: parcel.parcel_type,
    landValue: parcel.appraised_land_value,
    buildingValue: parcel.appraised_building_value,
    livingUnits: parcel.total_living_units,
    yearBuilt: parcel.year_built,
  };
}

/** The price of the whole parcel, or null when the Muni appraises it at nothing. */
export function saleQueryOf(parcel: ParcelRow): SaleQuery | null {
  if (!parcel.appraised_total_value) return null;
  return { appraisedValue: parcel.appraised_total_value, parcelType: parcel.parcel_type, area: parcel.community_council };
}
