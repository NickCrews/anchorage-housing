/**
 * The rows the model reads, as SQL over the published views, so Node (the
 * `Database` class) and the browser (DuckDB-WASM) run the same query.
 */

/** What an advertisement offers: a whole dwelling to rent, a room in one, or a dwelling for sale. */
export type OfferKind = 'for_rent' | 'room_for_rent' | 'for_sale';

/** One row per offer of these kinds, with the monthly rent or sale price it states. */
export const offerRowsSql = (kinds: readonly OfferKind[]) => `
SELECT
    post_occurrence_id, offer_index::INTEGER AS offer_index, offer_kind,
    strftime(coalesce(posted_at, fetched_at), '%Y-%m-%d') AS posted_on,
    normalized_text_key,
    building_kind, bedrooms, bathrooms, sqft,
    furnished, utilities_included, place_hint, group_place_hint,
    community_council, geocoded_address, parcel_id, parcel_type, parcel_appraised_total_value,
    parcel_appraised_land_value, parcel_appraised_building_value, parcel_total_living_units, parcel_year_built,
    asking_monthly_rent AS monthly_rent, asking_sale_price AS sale_price
FROM facebook_offers_located
WHERE offer_kind IN (${kinds.map((kind) => `'${kind}'`).join(', ')})
`;

/** The offers the models learn from. */
export const OFFER_ROWS_SQL = offerRowsSql(['for_rent', 'for_sale']);

export interface OfferRow {
  post_occurrence_id: string;
  offer_index: number;
  offer_kind: OfferKind;
  posted_on: string;
  normalized_text_key: string | null;
  building_kind: string | null;
  bedrooms: number | null;
  bathrooms: number | null;
  sqft: number | null;
  furnished: boolean | null;
  utilities_included: boolean | null;
  place_hint: string | null;
  group_place_hint: string | null;
  community_council: string | null;
  geocoded_address: string | null;
  parcel_id: string | null;
  parcel_type: string | null;
  parcel_appraised_total_value: number | null;
  parcel_appraised_land_value: number | null;
  parcel_appraised_building_value: number | null;
  parcel_total_living_units: number | null;
  parcel_year_built: number | null;
  monthly_rent: number | null;
  sale_price: number | null;
}

/** The Municipality of Anchorage's county FIPS code in `hud_fair_market_rents`. */
export const ANCHORAGE_COUNTY_FIPS = '02020';

/** HUD's Fair Market Rents for the Muni, latest fiscal year first. */
export const FMR_ROWS_SQL = `
SELECT fiscal_year, bedrooms, fair_market_rent FROM hud_fair_market_rents
WHERE county_fips = '${ANCHORAGE_COUNTY_FIPS}'
ORDER BY fiscal_year DESC, bedrooms
`;

export interface FmrRow {
  fiscal_year: number;
  bedrooms: number;
  fair_market_rent: number;
}
