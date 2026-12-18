/**
 * The rows the model reads, as SQL over the published views, so Node (the
 * `Database` class) and the browser (DuckDB-WASM) run the same query.
 */

/** One row per offer with a stated monthly rent or sale price. */
export const OFFER_ROWS_SQL = `
SELECT
    post_occurrence_id, offer_kind,
    strftime(coalesce(posted_at, fetched_at), '%Y-%m-%d') AS posted_on,
    normalized_text_key, housing_probability,
    building_kind, building_kind_confidence,
    bedrooms, bedrooms_confidence, bathrooms, bathrooms_confidence, sqft, sqft_confidence,
    furnished, utilities_included, place_hint, group_place_hint,
    community_council, parcel_id, parcel_type, parcel_appraised_total_value,
    (SELECT max(amount) FROM facebook_offer_prices pr
        WHERE pr.post_occurrence_id = o.post_occurrence_id AND pr.offer_index = o.offer_index
          AND pr.role = 'rent' AND pr.period = 'month') AS monthly_rent,
    (SELECT max(amount) FROM facebook_offer_prices pr
        WHERE pr.post_occurrence_id = o.post_occurrence_id AND pr.offer_index = o.offer_index
          AND pr.role = 'sale') AS sale_price
FROM facebook_offers_located o
WHERE offer_kind IN ('for_rent', 'for_sale')
`;

export interface OfferRow {
  post_occurrence_id: string;
  offer_kind: 'for_rent' | 'for_sale';
  posted_on: string;
  normalized_text_key: string | null;
  housing_probability: number | null;
  building_kind: string | null;
  building_kind_confidence: number | null;
  bedrooms: number | null;
  bedrooms_confidence: number | null;
  bathrooms: number | null;
  bathrooms_confidence: number | null;
  sqft: number | null;
  sqft_confidence: number | null;
  furnished: boolean | null;
  utilities_included: boolean | null;
  place_hint: string | null;
  group_place_hint: string | null;
  community_council: string | null;
  parcel_id: string | null;
  parcel_type: string | null;
  parcel_appraised_total_value: number | null;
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
