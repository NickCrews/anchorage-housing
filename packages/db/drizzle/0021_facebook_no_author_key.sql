ALTER TABLE "facebook_post_occurrences" DROP COLUMN "author_key";
--> statement-breakpoint
CREATE OR REPLACE VIEW "facebook_offers_located" AS
WITH "addresses" AS (
SELECT
  upper(trim("x"."parcel_address")) AS "street",
  count(*) AS "parcels_at_address",
  CASE WHEN count(*) = 1 THEN any_value("x"."parcel_id") END AS "parcel_id",
  CASE WHEN count(DISTINCT "x"."parcel_type") = 1 THEN any_value("x"."parcel_type") END AS "parcel_type",
  CASE WHEN count(*) = 1 THEN any_value("x"."appraised_total_value") END AS "parcel_appraised_total_value",
  CASE WHEN count(*) = 1 THEN any_value("x"."total_living_units") END AS "parcel_total_living_units"
FROM "property_parcels" "x" WHERE "x"."parcel_address" IS NOT NULL GROUP BY upper(trim("x"."parcel_address"))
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
  "ge"."community_council" AS "community_council",
  "addresses"."parcels_at_address" AS "parcels_at_address",
  "addresses"."parcel_id" AS "parcel_id",
  "addresses"."parcel_type" AS "parcel_type",
  "addresses"."parcel_appraised_total_value" AS "parcel_appraised_total_value",
  "addresses"."parcel_total_living_units" AS "parcel_total_living_units"
FROM "facebook_offers" "o"
          JOIN "facebook_post_occurrences" "p" ON "p"."post_occurrence_id" = "o"."post_occurrence_id"
          LEFT JOIN "facebook_groups" "g" ON "g"."group_id" = "p"."group_id"
          LEFT JOIN "muni_address_geocodes" "ge" ON "ge"."address" = "o"."address" AND "ge"."matched_address" IS NOT NULL
          LEFT JOIN "addresses" ON "addresses"."street" = upper(trim(split_part("ge"."matched_address", ',', 1)));
--> statement-breakpoint
COMMENT ON VIEW "facebook_offers_located" IS 'One row per Facebook offer, with its post, group, geocode, and the parcel at its geocoded address when exactly one parcel has it.';
