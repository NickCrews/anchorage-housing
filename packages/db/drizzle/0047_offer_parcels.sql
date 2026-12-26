CREATE OR REPLACE VIEW "facebook_offers_located" AS
WITH "placed" AS (
SELECT DISTINCT
  "ge"."address" AS "address",
  nullif(regexp_replace(regexp_replace(upper(coalesce(
            nullif(regexp_extract("ge"."address", '(?i)(?:#|\b(?:unit|apt|apartment|ste|suite)\b\.?)\s*#?\s*([A-Z0-9-]+)', 1), ''),
            regexp_extract("ge"."matched_address", '#([^,]+)', 1)
          )), 'BLDG|[^A-Z0-9]', '', 'g'), '(^|[A-Z])0+([0-9])', '\1\2', 'g'), '') AS "unit",
  split_part("ge"."matched_address", ' ', 1) AS "house_number",
  upper(trim(split_part("ge"."matched_address", ',', 1))) AS "street"
FROM "muni_address_geocodes" "ge" WHERE "ge"."matched_address" IS NOT NULL AND "ge"."address" IN (SELECT "o"."address" FROM "facebook_offers" "o")
),
"candidates" AS (
SELECT
  "placed"."address" AS "address",
  "x"."parcel_id" AS "parcel_id",
  "x"."parcel_type" AS "parcel_type",
  "x"."appraised_total_value" AS "appraised_total_value",
  "x"."appraised_land_value" AS "appraised_land_value",
  "x"."appraised_building_value" AS "appraised_building_value",
  "x"."total_living_units" AS "total_living_units",
  "x"."year_built" AS "year_built",
  count(*) OVER (PARTITION BY "placed"."address") AS "at_address",
  coalesce(nullif(regexp_replace(regexp_replace(upper("x"."condo_unit_number"), 'BLDG|[^A-Z0-9]', '', 'g'), '(^|[A-Z])0+([0-9])', '\1\2', 'g'), '') IN ("placed"."unit", "placed"."house_number" || "placed"."unit"), false) AS "has_unit"
FROM "placed" JOIN "property_parcels" "x" ON upper(trim("x"."parcel_address")) = "placed"."street"
),
"judged" AS (
SELECT
  "candidates"."address" AS "address",
  "candidates"."parcel_id" AS "parcel_id",
  "candidates"."parcel_type" AS "parcel_type",
  "candidates"."appraised_total_value" AS "appraised_total_value",
  "candidates"."appraised_land_value" AS "appraised_land_value",
  "candidates"."appraised_building_value" AS "appraised_building_value",
  "candidates"."total_living_units" AS "total_living_units",
  "candidates"."year_built" AS "year_built",
  "candidates"."at_address" AS "at_address",
  "candidates"."has_unit" AS "has_unit",
  CASE WHEN "candidates"."at_address" = 1 THEN 'address'
            WHEN count(*) FILTER (WHERE "candidates"."has_unit") OVER (PARTITION BY "candidates"."address") = 1 THEN 'unit'
            ELSE 'building' END AS "parcel_match"
FROM "candidates"
),
"offer_parcels" AS (
SELECT
  "judged"."address" AS "address",
  any_value("judged"."at_address") AS "parcels_at_address",
  "judged"."parcel_match" AS "parcel_match",
  CASE WHEN count(*) = 1 THEN any_value("judged"."parcel_id") END AS "parcel_id",
  CASE WHEN count(DISTINCT "judged"."parcel_type") = 1 THEN any_value("judged"."parcel_type") END AS "parcel_type",
  median("judged"."appraised_total_value") AS "parcel_appraised_total_value",
  median("judged"."appraised_land_value") AS "parcel_appraised_land_value",
  median("judged"."appraised_building_value") AS "parcel_appraised_building_value",
  median("judged"."total_living_units")::INTEGER AS "parcel_total_living_units",
  median("judged"."year_built")::INTEGER AS "parcel_year_built"
FROM "judged" WHERE "judged"."parcel_match" <> 'unit' OR "judged"."has_unit"
          GROUP BY "judged"."address", "judged"."parcel_match"
),
"amounts" AS (
SELECT
  "pr"."post_occurrence_id" AS "post_occurrence_id",
  "pr"."offer_index" AS "offer_index",
  "pr"."role" AS "role",
  "pr"."amount" AS "amount",
  count(*) AS "times",
  min("pr"."price_index") AS "first_index",
  max("pr"."amount") OVER (PARTITION BY "pr"."post_occurrence_id", "pr"."offer_index", "pr"."role") AS "largest"
FROM "facebook_offer_prices" "pr" WHERE "pr"."role" = 'sale' OR ("pr"."role" = 'rent' AND "pr"."period" = 'month')
          GROUP BY "pr"."post_occurrence_id", "pr"."offer_index", "pr"."role", "pr"."amount"
),
"asked" AS (
SELECT
  "amounts"."post_occurrence_id" AS "post_occurrence_id",
  "amounts"."offer_index" AS "offer_index",
  first("amounts"."amount" ORDER BY "amounts"."times" DESC, "amounts"."first_index") FILTER (WHERE "amounts"."role" = 'rent') AS "asking_monthly_rent",
  first("amounts"."amount" ORDER BY "amounts"."times" DESC, "amounts"."first_index") FILTER (WHERE "amounts"."role" = 'sale') AS "asking_sale_price"
FROM "amounts" WHERE "amounts"."amount" >= 0.3 * "amounts"."largest" GROUP BY "amounts"."post_occurrence_id", "amounts"."offer_index"
)
SELECT
  "o"."post_occurrence_id" AS "post_occurrence_id",
  "o"."offer_index" AS "offer_index",
  "o"."offer_kind" AS "offer_kind",
  "o"."offer_kind_confidence" AS "offer_kind_confidence",
  "o"."building_kind" AS "building_kind",
  "o"."building_kind_confidence" AS "building_kind_confidence",
  "o"."bedrooms" AS "bedrooms",
  "o"."bedrooms_confidence" AS "bedrooms_confidence",
  "o"."bathrooms" AS "bathrooms",
  "o"."bathrooms_confidence" AS "bathrooms_confidence",
  "o"."sqft" AS "sqft",
  "o"."sqft_confidence" AS "sqft_confidence",
  "o"."address" AS "address",
  "o"."address_confidence" AS "address_confidence",
  "o"."place_hint" AS "place_hint",
  "o"."furnished" AS "furnished",
  "o"."utilities_included" AS "utilities_included",
  "p"."surface" AS "surface",
  "p"."group_id" AS "group_id",
  "g"."name" AS "group_name",
  "g"."place_hint" AS "group_place_hint",
  "p"."marketplace_query" AS "marketplace_query",
  "p"."url" AS "url",
  "p"."posted_at" AS "posted_at",
  "p"."fetched_at" AS "fetched_at",
  "p"."text_key" AS "text_key",
  "p"."normalized_text_key" AS "normalized_text_key",
  "p"."housing_probability" AS "housing_probability",
  "p"."photo_count" AS "photo_count",
  "ge"."matched_address" AS "geocoded_address",
  "ge"."lat" AS "geocoded_lat",
  "ge"."lng" AS "geocoded_lng",
  CASE WHEN "ge"."matched_address" IS NOT NULL THEN "ge"."community_council"
            WHEN lower(coalesce("o"."place_hint", "g"."place_hint")) = 'girdwood' THEN 'Girdwood' END AS "community_council",
  "offer_parcels"."parcels_at_address" AS "parcels_at_address",
  "offer_parcels"."parcel_match" AS "parcel_match",
  "offer_parcels"."parcel_id" AS "parcel_id",
  "offer_parcels"."parcel_type" AS "parcel_type",
  "offer_parcels"."parcel_appraised_total_value" AS "parcel_appraised_total_value",
  "offer_parcels"."parcel_appraised_land_value" AS "parcel_appraised_land_value",
  "offer_parcels"."parcel_appraised_building_value" AS "parcel_appraised_building_value",
  "offer_parcels"."parcel_total_living_units" AS "parcel_total_living_units",
  "offer_parcels"."parcel_year_built" AS "parcel_year_built",
  "asked"."asking_monthly_rent" AS "asking_monthly_rent",
  "asked"."asking_sale_price" AS "asking_sale_price"
FROM "facebook_offers" "o"
          JOIN "facebook_post_occurrences" "p" ON "p"."post_occurrence_id" = "o"."post_occurrence_id"
          LEFT JOIN "facebook_groups" "g" ON "g"."group_id" = "p"."group_id"
          LEFT JOIN "muni_address_geocodes" "ge" ON "ge"."address" = "o"."address" AND "ge"."matched_address" IS NOT NULL
          LEFT JOIN "offer_parcels" ON "offer_parcels"."address" = "o"."address"
          LEFT JOIN "asked" ON "asked"."post_occurrence_id" = "o"."post_occurrence_id" AND "asked"."offer_index" = "o"."offer_index";
--> statement-breakpoint
COMMENT ON VIEW "facebook_offers_located" IS 'One row per Facebook offer, with its post, group, geocode, and the parcel at its geocoded address. parcel_match says how: address (the only parcel there), unit (the one with the unit the offer names), or building (one of several, so parcel_id is NULL and the parcel columns are their medians). community_council is Girdwood for an offer in Girdwood without a geocode. asking_monthly_rent and asking_sale_price are the one amount asked: of those in facebook_offer_prices at least 30% of the largest, the most repeated, then the first.';
