-- Creates every view. A database last migrated through 0019 may hold these views,
-- which src/allViews.ts does not define.
DROP VIEW IF EXISTS "views_sql_hash";
--> statement-breakpoint
DROP VIEW IF EXISTS "host_portfolios";
--> statement-breakpoint
DROP VIEW IF EXISTS "license_pages_latest";
--> statement-breakpoint
DROP VIEW IF EXISTS "listings_current";
--> statement-breakpoint
DROP VIEW IF EXISTS "listings_current_with_host";
--> statement-breakpoint
DROP VIEW IF EXISTS "listings_current_with_registration";
--> statement-breakpoint
DROP VIEW IF EXISTS "registrations_current";
--> statement-breakpoint
CREATE OR REPLACE VIEW "latest_scrape_date" AS
SELECT
  max("latest"."scrape_date") AS "scrape_date"
FROM (
SELECT
  max("airbnb_listing_observations"."scrape_date") AS "scrape_date"
FROM "airbnb_listing_observations"
UNION ALL
SELECT
  max("airbnb_scrape_runs"."scrape_date") AS "scrape_date"
FROM "airbnb_scrape_runs" WHERE "airbnb_scrape_runs"."listings_seen" IS NOT NULL
) "latest";
--> statement-breakpoint
CREATE OR REPLACE VIEW "listing_activity" AS
SELECT
  "o"."listing_id" AS "listing_id",
  min("o"."scrape_date") AS "first_seen_date",
  max("o"."scrape_date") AS "last_seen_date",
  max("o"."scrape_date") FILTER (WHERE "o"."page_fetch_ok") AS "page_seen_date",
  max("o"."scrape_date") >= (SELECT "latest_scrape_date"."scrape_date" FROM "latest_scrape_date") - INTERVAL 5 DAY AS "is_active"
FROM "airbnb_listing_observations" "o" GROUP BY "o"."listing_id";
--> statement-breakpoint
CREATE OR REPLACE VIEW "calendar_current" AS
SELECT
  "c"."listing_id" AS "listing_id",
  "c"."night_date" AS "night_date",
  "c"."available" AS "available",
  "c"."min_nights" AS "min_nights",
  "c"."status_hash" AS "status_hash",
  "c"."valid_from" AS "valid_from",
  "c"."valid_to" AS "valid_to",
  "c"."is_current" AS "is_current"
FROM "airbnb_calendar_status" "c" JOIN "listing_activity" "a" ON "a"."listing_id" = "c"."listing_id"
        WHERE "c"."is_current" AND ("a"."is_active" OR "c"."night_date" <= "a"."last_seen_date");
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
  "p"."author_key" AS "author_key",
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
--> statement-breakpoint
CREATE OR REPLACE VIEW "host_activity" AS
SELECT
  "o"."host_id" AS "host_id",
  min("o"."scrape_date") AS "first_seen_date",
  max("o"."scrape_date") AS "last_seen_date",
  max("o"."scrape_date") FILTER (WHERE "o"."profile_read_ok") AS "profile_seen_date",
  min(("o"."scrape_date" - to_months(12 * "o"."time_as_host_years" + "o"."time_as_host_months"))::DATE) FILTER (WHERE "o"."profile_read_ok") AS "hosting_started_on",
  date_diff('day', min(("o"."scrape_date" - to_months(12 * "o"."time_as_host_years" + "o"."time_as_host_months"))::DATE) FILTER (WHERE "o"."profile_read_ok"), max(("o"."scrape_date" - to_months(12 * "o"."time_as_host_years" + "o"."time_as_host_months"))::DATE) FILTER (WHERE "o"."profile_read_ok"))::INTEGER AS "hosting_start_spread_days",
  arg_max("o"."time_as_host_years", "o"."scrape_date")
          FILTER (WHERE "o"."profile_read_ok" AND "o"."time_as_host_years" IS NOT NULL) AS "years_hosting",
  max("o"."scrape_date") >= (SELECT "latest_scrape_date"."scrape_date" FROM "latest_scrape_date") - INTERVAL 5 DAY AS "is_active"
FROM "airbnb_host_observations" "o" GROUP BY "o"."host_id";
--> statement-breakpoint
CREATE OR REPLACE VIEW "host_listing_portfolios" AS
WITH "held" AS (
SELECT
  "o"."listing_id" AS "listing_id",
  "o"."scrape_date" AS "scrape_date",
  last_value(CASE WHEN "o"."page_fetch_ok" THEN {'hostId': "o"."host_id"} END IGNORE NULLS) OVER (
        PARTITION BY "o"."listing_id" ORDER BY "o"."scrape_date"
      )."hostId" AS "host_id"
FROM "airbnb_listing_observations" "o"
),
"run_dates" AS (
SELECT
  "o"."scrape_date" AS "scrape_date"
FROM "airbnb_listing_observations" "o"
UNION
SELECT
  "airbnb_scrape_runs"."scrape_date" AS "scrape_date"
FROM "airbnb_scrape_runs" WHERE "airbnb_scrape_runs"."listings_seen" IS NOT NULL
),
"live" AS (
SELECT
  "run_dates"."scrape_date" AS "scrape_date",
  "held"."listing_id" AS "listing_id",
  "held"."host_id" AS "host_id"
FROM "run_dates"
          JOIN "held"
            ON "held"."scrape_date" BETWEEN "run_dates"."scrape_date" - INTERVAL 5 DAY
              AND "run_dates"."scrape_date"
          QUALIFY row_number() OVER (
            PARTITION BY "run_dates"."scrape_date", "held"."listing_id" ORDER BY "held"."scrape_date" DESC
          ) = 1
),
"live_counts" AS (
SELECT
  "live"."host_id" AS "host_id",
  "live"."scrape_date" AS "scrape_date",
  count(*) AS "listings_active"
FROM "live" WHERE "live"."host_id" IS NOT NULL GROUP BY "live"."host_id", "live"."scrape_date"
),
"first_held" AS (
SELECT
  "held"."host_id" AS "host_id",
  "held"."listing_id" AS "listing_id",
  min("held"."scrape_date") AS "scrape_date"
FROM "held" WHERE "held"."host_id" IS NOT NULL GROUP BY "held"."host_id", "held"."listing_id"
),
"newly_seen" AS (
SELECT
  "first_held"."host_id" AS "host_id",
  "first_held"."scrape_date" AS "scrape_date",
  count(*) AS "listings_new"
FROM "first_held" GROUP BY "first_held"."host_id", "first_held"."scrape_date"
),
"panel" AS (
SELECT
  "f"."host_id" AS "host_id",
  "run_dates"."scrape_date" AS "scrape_date"
FROM (
SELECT
  "first_held"."host_id" AS "host_id",
  min("first_held"."scrape_date") AS "since"
FROM "first_held" GROUP BY "first_held"."host_id"
) "f" JOIN "run_dates" ON "run_dates"."scrape_date" >= "f"."since"
)
SELECT
  "panel"."host_id" AS "host_id",
  "panel"."scrape_date" AS "scrape_date",
  coalesce("live_counts"."listings_active", 0)::INTEGER AS "listings_active",
  sum(coalesce("newly_seen"."listings_new", 0)) OVER (
            PARTITION BY "panel"."host_id" ORDER BY "panel"."scrape_date"
          )::INTEGER AS "listings_ever_seen"
FROM "panel"
          LEFT JOIN "live_counts"
            ON "live_counts"."host_id" = "panel"."host_id" AND "live_counts"."scrape_date" = "panel"."scrape_date"
          LEFT JOIN "newly_seen"
            ON "newly_seen"."host_id" = "panel"."host_id" AND "newly_seen"."scrape_date" = "panel"."scrape_date";
--> statement-breakpoint
COMMENT ON VIEW "host_listing_portfolios" IS 'Listings per Airbnb host account per scrape date: the host''s Anchorage listing portfolio. Counts only listings inside the Municipality, so a host with 2 here and 40 elsewhere reads as 2 — their true portfolio is not recoverable from this database. No threshold marking a commercial host is stored.';
--> statement-breakpoint
COMMENT ON COLUMN "host_listing_portfolios"."listings_active" IS 'Listings held by this host that were live on scrape_date (seen within the retirement grace window ending that day).';
--> statement-breakpoint
COMMENT ON COLUMN "host_listing_portfolios"."listings_ever_seen" IS 'Distinct listings observed under this host on or before scrape_date, active or inactive.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "host_versions" AS
WITH "observed" AS (
SELECT
  "o"."host_id" AS "host_id",
  "o"."scrape_date" AS "scrape_date",
  CASE WHEN "o"."profile_read_ok" THEN {'name': "o"."name", 'about': "o"."about"} END AS "profile"
FROM "airbnb_host_observations" "o"
),
"carried" AS (
SELECT
  "observed"."host_id" AS "host_id",
  "observed"."scrape_date" AS "scrape_date",
  last_value("observed"."profile" IGNORE NULLS) OVER (
              PARTITION BY "observed"."host_id" ORDER BY "observed"."scrape_date"
            ) AS "profile"
FROM "observed"
),
"marked" AS (
SELECT
  "carried"."host_id" AS "host_id",
  "carried"."scrape_date" AS "scrape_date",
  "carried"."profile" AS "profile",
  CASE WHEN {'profile': "carried"."profile"} IS DISTINCT FROM lag({'profile': "carried"."profile"}) OVER (
            PARTITION BY "carried"."host_id" ORDER BY "carried"."scrape_date"
          ) THEN 1 ELSE 0 END AS "opens_version"
FROM "carried"
),
"numbered" AS (
SELECT
  "marked"."host_id" AS "host_id",
  "marked"."scrape_date" AS "scrape_date",
  "marked"."profile" AS "profile",
  "marked"."opens_version" AS "opens_version",
  sum("marked"."opens_version") OVER (PARTITION BY "marked"."host_id" ORDER BY "marked"."scrape_date") AS "version_no"
FROM "marked"
),
"aggregated" AS (
SELECT
  "numbered"."host_id" AS "host_id",
  "numbered"."version_no" AS "version_no",
  min("numbered"."scrape_date") AS "valid_from",
  max("numbered"."scrape_date") AS "version_last_seen_date",
  any_value("numbered"."profile") AS "profile"
FROM "numbered" GROUP BY "numbered"."host_id", "numbered"."version_no"
)
SELECT
  "aggregated"."host_id" AS "host_id",
  "aggregated"."version_no" AS "version_no",
  "aggregated"."valid_from" AS "valid_from",
  "aggregated"."version_last_seen_date" AS "version_last_seen_date",
  "aggregated"."profile"."name" AS "name",
  "aggregated"."profile"."about" AS "about",
  lead("aggregated"."valid_from") OVER (PARTITION BY "aggregated"."host_id" ORDER BY "aggregated"."version_no") AS "valid_to"
FROM "aggregated";
--> statement-breakpoint
CREATE OR REPLACE VIEW "hosts" AS
SELECT
  "v"."host_id" AS "host_id",
  "v"."name" AS "name",
  "v"."about" AS "about",
  "a"."hosting_started_on" AS "hosting_started_on",
  year("a"."hosting_started_on")::INTEGER AS "hosting_started_year",
  "a"."years_hosting" AS "years_hosting",
  "a"."hosting_start_spread_days" AS "hosting_start_spread_days",
  "a"."profile_seen_date" AS "profile_seen_date",
  "a"."first_seen_date" AS "first_seen_date",
  "a"."last_seen_date" AS "last_seen_date",
  "v"."version_no" AS "version_no",
  "v"."version_last_seen_date" AS "version_last_seen_date",
  "v"."valid_from" AS "valid_from",
  "v"."valid_to" AS "valid_to",
  "v"."valid_to" IS NULL AND "a"."is_active" AS "is_active"
FROM "host_versions" "v" JOIN "host_activity" "a" ON "a"."host_id" = "v"."host_id";
--> statement-breakpoint
CREATE OR REPLACE VIEW "latest_registry_date" AS
SELECT
  max("r"."scrape_date") AS "scrape_date"
FROM "muni_license_scrape_runs" "r" WHERE "r"."error_summary" IS NULL;
--> statement-breakpoint
COMMENT ON VIEW "latest_registry_date" IS 'The latest license scrape that completed its writes (muni_license_scrape_runs with no error_summary).';
--> statement-breakpoint
CREATE OR REPLACE VIEW "licenses" AS
WITH "read_dates" AS (
SELECT
  "p"."cityview_license_id" AS "cityview_license_id",
  min("p"."scrape_date") AS "first_read_date",
  max("p"."scrape_date") AS "last_read_date"
FROM "muni_license_page_reads" "p" GROUP BY "p"."cityview_license_id"
),
"hidden_dates" AS (
SELECT
  "h"."cityview_license_id" AS "cityview_license_id",
  max("h"."scrape_date") AS "last_hidden_date"
FROM "muni_license_hidden_reads" "h" GROUP BY "h"."cityview_license_id"
),
"latest" AS (
SELECT
  "p"."cityview_license_id" AS "cityview_license_id",
  "p"."license_id" AS "license_id",
  "p"."business_name" AS "business_name",
  "p"."license_type" AS "license_type",
  "p"."status" AS "status",
  "p"."description" AS "description",
  "p"."locations" AS "locations",
  "p"."issuances" AS "issuances",
  "p"."submittals" AS "submittals"
FROM "muni_license_page_reads" "p" JOIN "read_dates"
          ON "read_dates"."cityview_license_id" = "p"."cityview_license_id" AND "read_dates"."last_read_date" = "p"."scrape_date"
),
"places" AS (
SELECT
  "latest"."cityview_license_id" AS "cityview_license_id",
  coalesce(
            [loc."value" FOR loc IN "latest"."locations" IF loc."label" = 'Address'][1],
            [loc."value" FOR loc IN "latest"."locations"
              IF loc."label" IS DISTINCT FROM 'Property'][1]
          ) AS "address",
  CASE WHEN len([loc."value" FOR loc IN "latest"."locations" IF loc."label" = 'Property']) = 1 THEN [loc."value" FOR loc IN "latest"."locations" IF loc."label" = 'Property'][1] END AS "parcel_id"
FROM "latest"
),
"latest_issuance" AS (
SELECT
  "issued"."cityview_license_id" AS "cityview_license_id",
  "issued"."issuance"."status" AS "issuance_status"
FROM (
SELECT
  "latest"."cityview_license_id" AS "cityview_license_id",
  unnest("latest"."issuances") AS "issuance",
  generate_subscripts("latest"."issuances", 1) AS "position"
FROM "latest"
) "issued" QUALIFY row_number() OVER (
          PARTITION BY "issued"."cityview_license_id"
          ORDER BY "issued"."issuance"."issued_date" DESC NULLS LAST, "issued"."position"
        ) = 1
)
SELECT
  "latest"."cityview_license_id" AS "cityview_license_id",
  "latest"."license_id" AS "license_id",
  "latest"."business_name" AS "business_name",
  "latest"."license_type" AS "license_type",
  "latest"."status" AS "status",
  "latest"."description" AS "description",
  "latest"."locations" AS "locations",
  "latest"."issuances" AS "issuances",
  "latest"."submittals" AS "submittals",
  "read_dates"."first_read_date" AS "first_read_date",
  "read_dates"."last_read_date" AS "last_read_date",
  coalesce("latest_issuance"."issuance_status" IN ('Active', 'Issued'), false) AS "is_active",
  "places"."address" AS "address",
  "places"."parcel_id" AS "parcel_id",
  "pp"."parcel_type" AS "parcel_type",
  "pp"."total_living_units" AS "parcel_living_units",
  "g"."matched_address" AS "geocoded_address",
  "g"."lat" AS "geocoded_lat",
  "g"."lng" AS "geocoded_lng",
  "g"."community_council" AS "community_council"
FROM "latest"
          JOIN "read_dates" ON "read_dates"."cityview_license_id" = "latest"."cityview_license_id"
          JOIN "places" ON "places"."cityview_license_id" = "latest"."cityview_license_id"
          LEFT JOIN "hidden_dates" ON "hidden_dates"."cityview_license_id" = "latest"."cityview_license_id"
          LEFT JOIN "latest_issuance" ON "latest_issuance"."cityview_license_id" = "latest"."cityview_license_id"
          LEFT JOIN "muni_address_geocodes" "g" ON "g"."address" = "places"."address"
          LEFT JOIN "property_parcels" "pp" ON "pp"."parcel_id" = "places"."parcel_id"
          WHERE "hidden_dates"."last_hidden_date" IS NULL OR "hidden_dates"."last_hidden_date" < "read_dates"."last_read_date";
--> statement-breakpoint
COMMENT ON VIEW "licenses" IS 'One row per CityView license with a visible page, of any type (Short-Term Rentals, Business, Alcohol): its latest page read, first_read_date and last_read_date. Licenses whose latest read found the id hidden are left out. is_active means the most recent issuance''s status is Active or Issued. parcel_type (RESIDENTIAL, CONDO, ...) and parcel_living_units are property_parcels.parcel_type and total_living_units for parcel_id. geocoded_* and community_council are the Muni geocoder''s match for address.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "listing_photos_current" AS
SELECT
  "p"."listing_id" AS "listing_id",
  "p"."photo_urls" AS "photo_urls",
  len("p"."photo_urls")::INTEGER AS "photo_count",
  "p"."valid_from" AS "photos_valid_from"
FROM "airbnb_listing_photos" "p" QUALIFY row_number() OVER (PARTITION BY "p"."listing_id" ORDER BY "p"."valid_from" DESC) = 1;
--> statement-breakpoint
CREATE OR REPLACE VIEW "listing_versions" AS
WITH "observed" AS (
SELECT
  "o"."listing_id" AS "listing_id",
  "o"."scrape_date" AS "scrape_date",
  "o"."name" AS "name",
  "o"."location_lat" AS "location_lat",
  "o"."location_lng" AS "location_lng",
  "o"."url" AS "url",
  "o"."badges" AS "badges",
  CASE WHEN "o"."page_fetch_ok" THEN {'locationIsExact': "o"."location_is_exact", 'locationExactAddress': "o"."location_exact_address", 'locationSubtitle': "o"."location_subtitle", 'locationVerified': "o"."location_verified", 'registrationId': "o"."registration_id", 'claimsExempt': coalesce("o"."registration_id" IS NULL AND trim("o"."registration_text") ILIKE 'exempt', false), 'hostId': "o"."host_id", 'listingType': "o"."listing_type", 'buildingType': "o"."building_type", 'guestCapacity': "o"."guest_capacity", 'beds': "o"."beds", 'bedrooms': "o"."bedrooms", 'bathrooms': "o"."bathrooms"} END AS "page",
  CASE WHEN "o"."page_fetch_ok" THEN "o"."registration_text" IS NOT NULL END AS "registration_text_read"
FROM "airbnb_listing_observations" "o"
),
"carried" AS (
SELECT
  "observed"."listing_id" AS "listing_id",
  "observed"."scrape_date" AS "scrape_date",
  "observed"."name" AS "name",
  "observed"."location_lat" AS "location_lat",
  "observed"."location_lng" AS "location_lng",
  "observed"."url" AS "url",
  "observed"."badges" AS "badges",
  last_value("observed"."page" IGNORE NULLS) OVER (PARTITION BY "observed"."listing_id" ORDER BY "observed"."scrape_date") AS "page",
  last_value("observed"."registration_text_read" IGNORE NULLS) OVER (PARTITION BY "observed"."listing_id" ORDER BY "observed"."scrape_date") AS "registration_text_read"
FROM "observed"
),
"keyed" AS (
SELECT
  "carried"."listing_id" AS "listing_id",
  "carried"."scrape_date" AS "scrape_date",
  "carried"."name" AS "name",
  "carried"."location_lat" AS "location_lat",
  "carried"."location_lng" AS "location_lng",
  "carried"."url" AS "url",
  "carried"."badges" AS "badges",
  "carried"."page" AS "page",
  "carried"."registration_text_read" AS "registration_text_read",
  {'name': "carried"."name", 'lat': round("carried"."location_lat", 6), 'lng': round("carried"."location_lng", 6), 'badges': list_sort("carried"."badges"), 'page': "carried"."page"} AS "version_key"
FROM "carried"
),
"marked" AS (
SELECT
  "keyed"."listing_id" AS "listing_id",
  "keyed"."scrape_date" AS "scrape_date",
  "keyed"."name" AS "name",
  "keyed"."location_lat" AS "location_lat",
  "keyed"."location_lng" AS "location_lng",
  "keyed"."url" AS "url",
  "keyed"."badges" AS "badges",
  "keyed"."page" AS "page",
  "keyed"."registration_text_read" AS "registration_text_read",
  "keyed"."version_key" AS "version_key",
  CASE WHEN "keyed"."version_key" IS DISTINCT FROM lag("keyed"."version_key") OVER (
            PARTITION BY "keyed"."listing_id" ORDER BY "keyed"."scrape_date"
          ) THEN 1 ELSE 0 END AS "opens_version"
FROM "keyed"
),
"numbered" AS (
SELECT
  "marked"."listing_id" AS "listing_id",
  "marked"."scrape_date" AS "scrape_date",
  "marked"."name" AS "name",
  "marked"."location_lat" AS "location_lat",
  "marked"."location_lng" AS "location_lng",
  "marked"."url" AS "url",
  "marked"."badges" AS "badges",
  "marked"."page" AS "page",
  "marked"."registration_text_read" AS "registration_text_read",
  "marked"."version_key" AS "version_key",
  "marked"."opens_version" AS "opens_version",
  sum("marked"."opens_version") OVER (PARTITION BY "marked"."listing_id" ORDER BY "marked"."scrape_date") AS "version_no"
FROM "marked"
),
"aggregated" AS (
SELECT
  "numbered"."listing_id" AS "listing_id",
  "numbered"."version_no" AS "version_no",
  min("numbered"."scrape_date") AS "valid_from",
  max("numbered"."scrape_date") AS "version_last_seen_date",
  any_value("numbered"."name") AS "name",
  any_value("numbered"."location_lat") AS "location_lat",
  any_value("numbered"."location_lng") AS "location_lng",
  any_value("numbered"."url") AS "url",
  any_value("numbered"."badges") AS "badges",
  any_value("numbered"."page") AS "page",
  bool_or("numbered"."registration_text_read") AS "registration_text_read"
FROM "numbered" GROUP BY "numbered"."listing_id", "numbered"."version_no"
)
SELECT
  "aggregated"."listing_id" AS "listing_id",
  "aggregated"."version_no" AS "version_no",
  "aggregated"."valid_from" AS "valid_from",
  "aggregated"."version_last_seen_date" AS "version_last_seen_date",
  "aggregated"."name" AS "name",
  "aggregated"."location_lat" AS "location_lat",
  "aggregated"."location_lng" AS "location_lng",
  "aggregated"."url" AS "url",
  "aggregated"."badges" AS "badges",
  "aggregated"."page"."locationIsExact" AS "location_is_exact",
  "aggregated"."page"."locationExactAddress" AS "location_exact_address",
  "aggregated"."page"."locationSubtitle" AS "location_subtitle",
  "aggregated"."page"."locationVerified" AS "location_verified",
  "aggregated"."page"."registrationId" AS "registration_id",
  CASE WHEN "aggregated"."registration_text_read" THEN "aggregated"."page"."claimsExempt" END AS "claims_exempt",
  "aggregated"."page"."hostId" AS "host_id",
  "aggregated"."page"."listingType" AS "listing_type",
  "aggregated"."page"."buildingType" AS "building_type",
  "aggregated"."page"."guestCapacity" AS "guest_capacity",
  "aggregated"."page"."beds" AS "beds",
  "aggregated"."page"."bedrooms" AS "bedrooms",
  "aggregated"."page"."bathrooms" AS "bathrooms",
  lead("aggregated"."valid_from") OVER (PARTITION BY "aggregated"."listing_id" ORDER BY "aggregated"."version_no") AS "valid_to"
FROM "aggregated";
--> statement-breakpoint
CREATE OR REPLACE VIEW "listings" AS
SELECT
  "v"."listing_id" AS "listing_id",
  "v"."name" AS "name",
  "v"."listing_type" AS "listing_type",
  "v"."building_type" AS "building_type",
  "v"."guest_capacity" AS "guest_capacity",
  "v"."beds" AS "beds",
  "v"."bedrooms" AS "bedrooms",
  "v"."bathrooms" AS "bathrooms",
  "v"."location_lat" AS "location_lat",
  "v"."location_lng" AS "location_lng",
  "v"."url" AS "url",
  "v"."badges" AS "badges",
  "v"."location_is_exact" AS "location_is_exact",
  "v"."location_exact_address" AS "location_exact_address",
  "v"."location_subtitle" AS "location_subtitle",
  "v"."location_verified" AS "location_verified",
  "v"."registration_id" AS "registration_id",
  "v"."claims_exempt" AS "claims_exempt",
  "v"."host_id" AS "host_id",
  "a"."page_seen_date" AS "page_seen_date",
  "a"."first_seen_date" AS "first_seen_date",
  "a"."last_seen_date" AS "last_seen_date",
  "r"."first_review_date" AS "first_review_date",
  least("r"."first_review_date", "a"."first_seen_date") AS "first_available_date_est",
  "v"."version_no" AS "version_no",
  "v"."version_last_seen_date" AS "version_last_seen_date",
  "v"."valid_from" AS "valid_from",
  "v"."valid_to" AS "valid_to",
  "v"."valid_to" IS NULL AND "a"."is_active" AS "is_active"
FROM "listing_versions" "v"
      JOIN "listing_activity" "a" ON "a"."listing_id" = "v"."listing_id"
      LEFT JOIN "airbnb_listing_first_reviews" "r" ON "r"."listing_id" = "v"."listing_id";
--> statement-breakpoint
CREATE OR REPLACE VIEW "listings_active" AS
SELECT
  "listings"."listing_id" AS "listing_id",
  "listings"."name" AS "name",
  "listings"."listing_type" AS "listing_type",
  "listings"."building_type" AS "building_type",
  "listings"."guest_capacity" AS "guest_capacity",
  "listings"."beds" AS "beds",
  "listings"."bedrooms" AS "bedrooms",
  "listings"."bathrooms" AS "bathrooms",
  "listings"."location_lat" AS "location_lat",
  "listings"."location_lng" AS "location_lng",
  "listings"."url" AS "url",
  "listings"."badges" AS "badges",
  "listings"."location_is_exact" AS "location_is_exact",
  "listings"."location_exact_address" AS "location_exact_address",
  "listings"."location_subtitle" AS "location_subtitle",
  "listings"."location_verified" AS "location_verified",
  "listings"."registration_id" AS "registration_id",
  "listings"."claims_exempt" AS "claims_exempt",
  "listings"."host_id" AS "host_id",
  "listings"."page_seen_date" AS "page_seen_date",
  "listings"."first_seen_date" AS "first_seen_date",
  "listings"."last_seen_date" AS "last_seen_date",
  "listings"."first_review_date" AS "first_review_date",
  "listings"."first_available_date_est" AS "first_available_date_est",
  "listings"."version_no" AS "version_no",
  "listings"."version_last_seen_date" AS "version_last_seen_date",
  "listings"."valid_from" AS "valid_from",
  "listings"."valid_to" AS "valid_to",
  "listings"."is_active" AS "is_active"
FROM "listings" WHERE "listings"."is_active";
--> statement-breakpoint
CREATE OR REPLACE VIEW "listings_active_with_host" AS
SELECT
  "l"."listing_id" AS "listing_id",
  "l"."name" AS "name",
  "l"."listing_type" AS "listing_type",
  "l"."building_type" AS "building_type",
  "l"."guest_capacity" AS "guest_capacity",
  "l"."beds" AS "beds",
  "l"."bedrooms" AS "bedrooms",
  "l"."bathrooms" AS "bathrooms",
  "l"."location_lat" AS "location_lat",
  "l"."location_lng" AS "location_lng",
  "l"."url" AS "url",
  "l"."badges" AS "badges",
  "l"."location_is_exact" AS "location_is_exact",
  "l"."location_exact_address" AS "location_exact_address",
  "l"."location_subtitle" AS "location_subtitle",
  "l"."location_verified" AS "location_verified",
  "l"."registration_id" AS "registration_id",
  "l"."claims_exempt" AS "claims_exempt",
  "l"."host_id" AS "host_id",
  "l"."page_seen_date" AS "page_seen_date",
  "l"."first_seen_date" AS "first_seen_date",
  "l"."last_seen_date" AS "last_seen_date",
  "l"."first_review_date" AS "first_review_date",
  "l"."first_available_date_est" AS "first_available_date_est",
  "l"."version_no" AS "version_no",
  "l"."version_last_seen_date" AS "version_last_seen_date",
  "l"."valid_from" AS "valid_from",
  "l"."valid_to" AS "valid_to",
  "l"."is_active" AS "is_active",
  "h"."name" AS "host_name",
  "h"."years_hosting" AS "host_years_hosting",
  "h"."hosting_started_on" AS "host_hosting_started_on",
  "p"."listings_active" AS "host_listings_active",
  "p"."listings_ever_seen" AS "host_listings_ever_seen"
FROM "listings_active" "l"
        LEFT JOIN "hosts" "h" ON "h"."host_id" = "l"."host_id" AND "h"."valid_to" IS NULL
        LEFT JOIN "host_listing_portfolios" "p" ON "p"."host_id" = "l"."host_id" AND "p"."scrape_date" = (SELECT "latest_scrape_date"."scrape_date" FROM "latest_scrape_date");
--> statement-breakpoint
COMMENT ON VIEW "listings_active_with_host" IS 'listings_active plus the host''s name, tenure, and host_listing_portfolios counts as of the latest run. NULL when the host is unknown. Portfolio counts cover only listings inside the Municipality.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "registrations" AS
WITH "certificates" AS (
SELECT
  "issued"."cityview_license_id" AS "cityview_license_id",
  "issued"."license_id" AS "license_id",
  "issued"."business_name" AS "business_name",
  "issued"."license_type" AS "license_type",
  "issued"."status" AS "status",
  "issued"."description" AS "description",
  "issued"."locations" AS "locations",
  "issued"."issuances" AS "issuances",
  "issued"."submittals" AS "submittals",
  "issued"."first_read_date" AS "first_read_date",
  "issued"."last_read_date" AS "last_read_date",
  "issued"."is_active" AS "is_active",
  "issued"."address" AS "address",
  "issued"."parcel_id" AS "parcel_id",
  "issued"."parcel_type" AS "parcel_type",
  "issued"."parcel_living_units" AS "parcel_living_units",
  "issued"."geocoded_address" AS "geocoded_address",
  "issued"."geocoded_lat" AS "geocoded_lat",
  "issued"."geocoded_lng" AS "geocoded_lng",
  "issued"."community_council" AS "community_council",
  "issued"."issuance"."number" AS "registration_id",
  "issued"."issuance"."status" AS "issuance_status",
  "issued"."issuance"."issued_date" AS "issuance_issued_date",
  "issued"."issuance"."expires_date" AS "issuance_expires_date"
FROM (
SELECT
  "l"."cityview_license_id" AS "cityview_license_id",
  "l"."license_id" AS "license_id",
  "l"."business_name" AS "business_name",
  "l"."license_type" AS "license_type",
  "l"."status" AS "status",
  "l"."description" AS "description",
  "l"."locations" AS "locations",
  "l"."issuances" AS "issuances",
  "l"."submittals" AS "submittals",
  "l"."first_read_date" AS "first_read_date",
  "l"."last_read_date" AS "last_read_date",
  "l"."is_active" AS "is_active",
  "l"."address" AS "address",
  "l"."parcel_id" AS "parcel_id",
  "l"."parcel_type" AS "parcel_type",
  "l"."parcel_living_units" AS "parcel_living_units",
  "l"."geocoded_address" AS "geocoded_address",
  "l"."geocoded_lat" AS "geocoded_lat",
  "l"."geocoded_lng" AS "geocoded_lng",
  "l"."community_council" AS "community_council",
  unnest("l"."issuances") AS "issuance",
  generate_subscripts("l"."issuances", 1) AS "position"
FROM "licenses" "l" WHERE "l"."license_type" = 'Short-Term Rentals'
) "issued" WHERE "issued"."issuance"."type" = 'STR Certificate' AND "issued"."issuance"."number" IS NOT NULL
          QUALIFY row_number() OVER (
            PARTITION BY "issued"."issuance"."number"
            ORDER BY "issued"."last_read_date" DESC, "issued"."issuance"."issued_date" DESC NULLS LAST,
              "issued"."position", "issued"."cityview_license_id" DESC
          ) = 1
),
"sightings" AS (
SELECT
  "read"."issuance"."number" AS "registration_id",
  min("read"."scrape_date") AS "first_seen_date",
  max("read"."scrape_date") AS "last_seen_date"
FROM (
SELECT
  "p"."scrape_date" AS "scrape_date",
  unnest("p"."issuances") AS "issuance"
FROM "muni_license_page_reads" "p" WHERE "p"."license_type" = 'Short-Term Rentals'
) "read" WHERE "read"."issuance"."type" = 'STR Certificate' AND "read"."issuance"."number" IS NOT NULL GROUP BY "read"."issuance"."number"
),
"archived" AS (
SELECT
  "o"."registration_id" AS "registration_id",
  "o"."scrape_date" AS "scrape_date",
  "o"."license_id" AS "license_id",
  "o"."submitted_date" AS "submitted_date",
  "o"."issued_date" AS "issued_date",
  "o"."expires_date" AS "expires_date",
  "o"."registered_address" AS "registered_address",
  "o"."business_name" AS "business_name",
  "o"."status" AS "status",
  "o"."status_url" AS "status_url",
  "o"."community_council" AS "community_council",
  "o"."parcel_type" AS "parcel_type",
  "o"."geocoded_address" AS "geocoded_address",
  "o"."geocoded_lat" AS "geocoded_lat",
  "o"."geocoded_lng" AS "geocoded_lng",
  "o"."published_at" AS "published_at",
  nullif(regexp_extract("o"."status_url", '[?&]licenseId=(\d+)', 1), '')::INTEGER AS "cityview_license_id"
FROM "muni_str_registration_observations" "o" QUALIFY row_number() OVER (PARTITION BY "o"."registration_id" ORDER BY "o"."scrape_date" DESC) = 1
),
"archived_dates" AS (
SELECT
  "o"."registration_id" AS "registration_id",
  min("o"."scrape_date") AS "first_seen_date",
  max("o"."scrape_date") AS "last_seen_date"
FROM "muni_str_registration_observations" "o" GROUP BY "o"."registration_id"
),
"airbnb" AS (
SELECT
  "listings_active"."registration_id" AS "registration_id",
  count(*)::INTEGER AS "listings"
FROM "listings_active" WHERE "listings_active"."registration_id" IS NOT NULL
          GROUP BY "listings_active"."registration_id"
),
"combined" AS (
SELECT
  "certificates"."registration_id" AS "registration_id",
  "certificates"."license_id" AS "license_id",
  "certificates"."cityview_license_id" AS "cityview_license_id",
  "certificates"."issuance_status" AS "status",
  "archived"."submitted_date" AS "submitted_date",
  "certificates"."issuance_issued_date" AS "issued_date",
  "certificates"."issuance_expires_date" AS "expires_date",
  "certificates"."business_name" AS "business_name",
  "certificates"."address" AS "registered_address",
  CASE WHEN "certificates"."geocoded_address" IS NOT NULL THEN "certificates"."community_council" ELSE "archived"."community_council" END AS "community_council",
  "pp"."parcel_type" AS "parcel_type",
  "archived"."parcel_type" AS "layer_parcel_type",
  coalesce("certificates"."geocoded_address", "archived"."geocoded_address") AS "geocoded_address",
  CASE WHEN "certificates"."geocoded_address" IS NOT NULL THEN "certificates"."geocoded_lat" ELSE "archived"."geocoded_lat" END AS "geocoded_lat",
  CASE WHEN "certificates"."geocoded_address" IS NOT NULL THEN "certificates"."geocoded_lng" ELSE "archived"."geocoded_lng" END AS "geocoded_lng",
  'https://www.muni.org/CityViewPortal/License/Status?licenseId='
              || "certificates"."cityview_license_id" || '&category=B' AS "status_url",
  "certificates"."last_read_date" AS "license_read_date",
  "certificates"."status" AS "license_status",
  "certificates"."license_type" AS "license_type",
  "certificates"."description" AS "license_description",
  "certificates"."business_name" AS "license_business_name",
  "certificates"."locations" AS "license_locations",
  "certificates"."issuances" AS "license_issuances",
  "sightings"."first_seen_date" AS "first_seen_date",
  "sightings"."last_seen_date" AS "last_seen_date",
  coalesce("certificates"."issuance_status" IN ('Active', 'Issued'), false) AS "is_active"
FROM "certificates"
            JOIN "sightings" ON "sightings"."registration_id" = "certificates"."registration_id"
            LEFT JOIN "archived" ON "archived"."registration_id" = "certificates"."registration_id"
            LEFT JOIN "property_parcels" "pp" ON "pp"."parcel_id" = "certificates"."parcel_id"
UNION ALL
SELECT
  "archived"."registration_id" AS "registration_id",
  "archived"."license_id" AS "license_id",
  "archived"."cityview_license_id" AS "cityview_license_id",
  "archived"."status" AS "status",
  "archived"."submitted_date" AS "submitted_date",
  "archived"."issued_date" AS "issued_date",
  "archived"."expires_date" AS "expires_date",
  "archived"."business_name" AS "business_name",
  "archived"."registered_address" AS "registered_address",
  "archived"."community_council" AS "community_council",
  NULL AS "parcel_type",
  "archived"."parcel_type" AS "layer_parcel_type",
  "archived"."geocoded_address" AS "geocoded_address",
  "archived"."geocoded_lat" AS "geocoded_lat",
  "archived"."geocoded_lng" AS "geocoded_lng",
  "archived"."status_url" AS "status_url",
  NULL AS "license_read_date",
  NULL AS "license_status",
  NULL AS "license_type",
  NULL AS "license_description",
  NULL AS "license_business_name",
  NULL AS "license_locations",
  NULL AS "license_issuances",
  "archived_dates"."first_seen_date" AS "first_seen_date",
  "archived_dates"."last_seen_date" AS "last_seen_date",
  false AS "is_active"
FROM "archived" JOIN "archived_dates" ON "archived_dates"."registration_id" = "archived"."registration_id"
            WHERE "archived"."registration_id" NOT IN (SELECT "certificates"."registration_id" FROM "certificates")
)
SELECT
  "combined"."registration_id" AS "registration_id",
  "combined"."license_id" AS "license_id",
  "combined"."cityview_license_id" AS "cityview_license_id",
  "combined"."status" AS "status",
  "combined"."submitted_date" AS "submitted_date",
  "combined"."issued_date" AS "issued_date",
  "combined"."expires_date" AS "expires_date",
  nullif("combined"."business_name", 'None') AS "business_name",
  "combined"."registered_address" AS "registered_address",
  "combined"."community_council" AS "community_council",
  "combined"."parcel_type" AS "parcel_type",
  "combined"."layer_parcel_type" AS "layer_parcel_type",
  "combined"."geocoded_address" AS "geocoded_address",
  CASE WHEN "combined"."geocoded_address" IS DISTINCT FROM 'Incomplete address provided. No Match.' THEN "combined"."geocoded_lat" END AS "geocoded_lat",
  CASE WHEN "combined"."geocoded_address" IS DISTINCT FROM 'Incomplete address provided. No Match.' THEN "combined"."geocoded_lng" END AS "geocoded_lng",
  "combined"."status_url" AS "status_url",
  "combined"."license_read_date" AS "license_read_date",
  "combined"."license_status" AS "license_status",
  "combined"."license_type" AS "license_type",
  "combined"."license_description" AS "license_description",
  "combined"."license_business_name" AS "license_business_name",
  [loc."value" FOR loc IN "combined"."license_locations" IF loc."label" = 'Property'] AS "license_parcel_ids",
  [loc."value" FOR loc IN "combined"."license_locations" IF loc."label" = 'Address'] AS "license_addresses",
  CASE WHEN len([loc."value" FOR loc IN "combined"."license_locations" IF loc."label" = 'Property']) = 1 THEN [loc."value" FOR loc IN "combined"."license_locations" IF loc."label" = 'Property'][1] END AS "parcel_id",
  "combined"."license_issuances" AS "license_issuances",
  coalesce("airbnb"."listings", 0) AS "airbnb_listings_active",
  "combined"."first_seen_date" AS "first_seen_date",
  "combined"."last_seen_date" AS "last_seen_date",
  "combined"."is_active" AS "is_active"
FROM "combined" LEFT JOIN "airbnb" ON "airbnb"."registration_id" = "combined"."registration_id";
--> statement-breakpoint
COMMENT ON VIEW "registrations" IS 'One row per STR registration: each STR Certificate number on a Short-Term Rentals license page, plus registrations only the archived registration layer holds. is_active means the STR Certificate''s status is Active or Issued; archive-only registrations are not active. geocoded_* and community_council are the license''s geocode, else the archived layer''s. parcel_type is property_parcels.parcel_type for the license''s parcel (RESIDENTIAL, CONDO, ...). layer_parcel_type is the archived layer''s ParcelType (Residential, Commercial). submitted_date comes from the archived layer.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "listings_active_with_registration" AS
SELECT
  "l"."listing_id" AS "listing_id",
  "l"."name" AS "name",
  "l"."listing_type" AS "listing_type",
  "l"."building_type" AS "building_type",
  "l"."guest_capacity" AS "guest_capacity",
  "l"."beds" AS "beds",
  "l"."bedrooms" AS "bedrooms",
  "l"."bathrooms" AS "bathrooms",
  "l"."location_lat" AS "location_lat",
  "l"."location_lng" AS "location_lng",
  "l"."url" AS "url",
  "l"."badges" AS "badges",
  "l"."location_is_exact" AS "location_is_exact",
  "l"."location_exact_address" AS "location_exact_address",
  "l"."location_subtitle" AS "location_subtitle",
  "l"."location_verified" AS "location_verified",
  "l"."registration_id" AS "registration_id",
  "l"."claims_exempt" AS "claims_exempt",
  "l"."host_id" AS "host_id",
  "l"."page_seen_date" AS "page_seen_date",
  "l"."first_seen_date" AS "first_seen_date",
  "l"."last_seen_date" AS "last_seen_date",
  "l"."first_review_date" AS "first_review_date",
  "l"."first_available_date_est" AS "first_available_date_est",
  "l"."version_no" AS "version_no",
  "l"."version_last_seen_date" AS "version_last_seen_date",
  "l"."valid_from" AS "valid_from",
  "l"."valid_to" AS "valid_to",
  "l"."is_active" AS "is_active",
  "r"."registration_id" IS NOT NULL AS "registration_found",
  "r"."is_active" AS "registration_is_active",
  "r"."business_name" AS "registration_business_name",
  "r"."registered_address" AS "registration_address",
  "r"."parcel_id" AS "registration_parcel_id",
  "r"."parcel_type" AS "registration_parcel_type",
  "r"."community_council" AS "registration_community_council",
  "r"."issued_date" AS "registration_issued_date",
  "r"."expires_date" AS "registration_expires_date",
  "r"."license_description" AS "registration_license_description",
  "r"."airbnb_listings_active" AS "registration_airbnb_listings_active"
FROM "listings_active" "l" LEFT JOIN "registrations" "r" ON "r"."registration_id" = "l"."registration_id";
--> statement-breakpoint
COMMENT ON VIEW "listings_active_with_registration" IS 'listings_active plus the Municipal registration matching registration_id. Registration columns are NULL when there is no match.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "registrations_active" AS
SELECT
  "registrations"."registration_id" AS "registration_id",
  "registrations"."license_id" AS "license_id",
  "registrations"."cityview_license_id" AS "cityview_license_id",
  "registrations"."status" AS "status",
  "registrations"."submitted_date" AS "submitted_date",
  "registrations"."issued_date" AS "issued_date",
  "registrations"."expires_date" AS "expires_date",
  "registrations"."business_name" AS "business_name",
  "registrations"."registered_address" AS "registered_address",
  "registrations"."community_council" AS "community_council",
  "registrations"."parcel_type" AS "parcel_type",
  "registrations"."layer_parcel_type" AS "layer_parcel_type",
  "registrations"."geocoded_address" AS "geocoded_address",
  "registrations"."geocoded_lat" AS "geocoded_lat",
  "registrations"."geocoded_lng" AS "geocoded_lng",
  "registrations"."status_url" AS "status_url",
  "registrations"."license_read_date" AS "license_read_date",
  "registrations"."license_status" AS "license_status",
  "registrations"."license_type" AS "license_type",
  "registrations"."license_description" AS "license_description",
  "registrations"."license_business_name" AS "license_business_name",
  "registrations"."license_parcel_ids" AS "license_parcel_ids",
  "registrations"."license_addresses" AS "license_addresses",
  "registrations"."parcel_id" AS "parcel_id",
  "registrations"."license_issuances" AS "license_issuances",
  "registrations"."airbnb_listings_active" AS "airbnb_listings_active",
  "registrations"."first_seen_date" AS "first_seen_date",
  "registrations"."last_seen_date" AS "last_seen_date",
  "registrations"."is_active" AS "is_active"
FROM "registrations" WHERE "registrations"."is_active";
--> statement-breakpoint
CREATE OR REPLACE VIEW "source_freshness" AS
SELECT
  'airbnb' AS "source",
  max("airbnb_scrape_runs"."scrape_date") AS "last_success_date",
  max("airbnb_scrape_runs"."run_finished_at") AS "last_success_finished_at"
FROM "airbnb_scrape_runs" WHERE "airbnb_scrape_runs"."error_summary" IS NULL
UNION ALL
SELECT
  'muni_licenses' AS "source",
  max("muni_license_scrape_runs"."scrape_date") AS "last_success_date",
  max("muni_license_scrape_runs"."run_finished_at") AS "last_success_finished_at"
FROM "muni_license_scrape_runs" WHERE "muni_license_scrape_runs"."error_summary" IS NULL
UNION ALL
SELECT
  'property_parcels' AS "source",
  max("property_parcel_scrape_runs"."scrape_date") AS "last_success_date",
  max("property_parcel_scrape_runs"."run_finished_at") AS "last_success_finished_at"
FROM "property_parcel_scrape_runs" WHERE "property_parcel_scrape_runs"."error_summary" IS NULL
UNION ALL
SELECT
  'state_business' AS "source",
  max("state_scrape_runs"."scrape_date") AS "last_success_date",
  max("state_scrape_runs"."run_finished_at") AS "last_success_finished_at"
FROM "state_scrape_runs" WHERE "state_scrape_runs"."error_summary" IS NULL
UNION ALL
SELECT
  'muni_permits' AS "source",
  max("muni_permit_scrape_runs"."scrape_date") AS "last_success_date",
  max("muni_permit_scrape_runs"."run_finished_at") AS "last_success_finished_at"
FROM "muni_permit_scrape_runs" WHERE "muni_permit_scrape_runs"."error_summary" IS NULL
UNION ALL
SELECT
  'state_voters' AS "source",
  max("state_voter_list_loads"."list_date") AS "last_success_date",
  max("state_voter_list_loads"."run_finished_at") AS "last_success_finished_at"
FROM "state_voter_list_loads" WHERE "state_voter_list_loads"."error_summary" IS NULL
UNION ALL
SELECT
  'facebook' AS "source",
  max("facebook_import_runs"."import_date") AS "last_success_date",
  max("facebook_import_runs"."run_finished_at") AS "last_success_finished_at"
FROM "facebook_import_runs" WHERE "facebook_import_runs"."error_summary" IS NULL
UNION ALL
SELECT
  'hud' AS "source",
  max("hud_scrape_runs"."scrape_date") AS "last_success_date",
  max("hud_scrape_runs"."run_finished_at") AS "last_success_finished_at"
FROM "hud_scrape_runs" WHERE "hud_scrape_runs"."error_summary" IS NULL;
--> statement-breakpoint
COMMENT ON VIEW "source_freshness" IS 'One row per upstream source (airbnb, facebook, hud, muni_licenses, muni_permits, property_parcels, state_business, state_voters): the latest date and finish time among its runs with no error_summary, NULL when it has none. For state_voters the date is the latest list''s.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "entity_mentions" AS
WITH "str_parcels" AS (
SELECT
  "r"."parcel_id" AS "parcel_id",
  min("r"."community_council") AS "community_council"
FROM "registrations_active" "r" WHERE "r"."parcel_id" IS NOT NULL GROUP BY "r"."parcel_id"
),
"host_councils" AS (
SELECT
  "l"."host_id" AS "host_id",
  min("l"."registration_community_council") AS "community_council"
FROM "listings_active_with_registration" "l" WHERE "l"."host_id" IS NOT NULL GROUP BY "l"."host_id"
),
"raw" AS (
SELECT
  'property_parcels' AS "source",
  "p"."parcel_id" AS "record_key",
  'owner' AS "role",
  "p"."owner_name" AS "name",
  concat_ws(', ', "p"."owner_address", "p"."owner_city", concat_ws(' ', "p"."owner_state", "p"."owner_zip")) AS "address",
  "p"."owner_city" AS "city",
  "p"."owner_state" AS "state",
  CASE WHEN "nk"."name" IS NULL THEN nullif(array_to_string(list_sort(list_distinct(string_split(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("p"."owner_name"), '[''’]', '', 'g'), '\d+(\.\d+)?\s*%\s*(EACH\b|EA\b)?', ' ', 'g'), '%.*$', '', 'g'), '\bPMB\s*#?\s*\S+', ' ', 'g'), '\(TOD\)', ' ', 'g'), '[^A-Z0-9& ]', ' ', 'g'), '\bL L C\b|\bLIMITED LIABILITY (COMPANY|CO)\b|\bLTD LIABILITY (COMPANY|CO)\b', 'LLC', 'g'), '\bINCORPORATED\b', 'INC', 'g'), '\bCORPORATION\b', 'CORP', 'g'), '\bCOMPANY\b', 'CO', 'g'), '\b(THE|AND)\b|&', ' ', 'g'), '\s+', ' ', 'g')), ' '))), ' '), '') ELSE "nk"."name_key" END AS "name_key",
  CASE WHEN "ak"."line" IS NULL THEN CASE WHEN nullif(trim("p"."owner_address"), '') IS NULL THEN ''
    ELSE trim(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("p"."owner_address"), '[.,#]', ' ', 'g'), '\bP\s*O\s*BOX\b|\bPOST OFFICE BOX\b', 'PO BOX', 'g'), '\bAVENUE\b', 'AVE', 'g'), '\bSTREET\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bCIRCLE\b', 'CIR', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bLANE\b', 'LN', 'g'), '\bCOURT\b', 'CT', 'g'), '\bPLACE\b', 'PL', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\bTERRACE\b', 'TER', 'g'), '\bNORTHEAST\b', 'NE', 'g'), '\bNORTHWEST\b', 'NW', 'g'), '\bSOUTHEAST\b', 'SE', 'g'), '\bSOUTHWEST\b', 'SW', 'g'), '\bNORTH\b', 'N', 'g'), '\bSOUTH\b', 'S', 'g'), '\bEAST\b', 'E', 'g'), '\bWEST\b', 'W', 'g'), '\b(SUITE|STE|UNIT|APT|APARTMENT|NO)\b', ' ', 'g'), '\s+', ' ', 'g')) || ' ' || coalesce(left(regexp_replace("p"."owner_zip", '[^0-9]', '', 'g'), 5), '') || coalesce(' PMB ' || nullif(regexp_extract(upper("p"."owner_name"), '\bPMB\s*#?\s*(\S+)', 1), ''), '')) END ELSE "ak"."address_key" END AS "address_key",
  "str_parcels"."parcel_id" IS NOT NULL AS "str_active",
  "str_parcels"."community_council" AS "community_council",
  "p"."parcel_id" AS "parcel_id"
FROM "property_parcels" "p" LEFT JOIN "str_parcels" ON "str_parcels"."parcel_id" = "p"."parcel_id"
      LEFT JOIN "derived_name_keys" "nk" ON "nk"."name" = "p"."owner_name"
      LEFT JOIN "derived_address_keys" "ak" ON "ak"."line" = coalesce("p"."owner_address", '') AND "ak"."zip" = coalesce("p"."owner_zip", '')
        AND "ak"."pmb" = coalesce(nullif(regexp_extract(upper("p"."owner_name"), '\bPMB\s*#?\s*(\S+)', 1), ''), '')
      WHERE "p"."owner_name" IS NOT NULL AND upper("p"."owner_name") <> 'PROPERTY OWNER OF RECORD'
UNION ALL
SELECT
  'registrations' AS "source",
  "r"."registration_id" AS "record_key",
  'registrant' AS "role",
  "r"."business_name" AS "name",
  "r"."registered_address" AS "address",
  NULL AS "city",
  NULL AS "state",
  CASE WHEN "nk"."name" IS NULL THEN nullif(array_to_string(list_sort(list_distinct(string_split(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("r"."business_name"), '[''’]', '', 'g'), '\d+(\.\d+)?\s*%\s*(EACH\b|EA\b)?', ' ', 'g'), '%.*$', '', 'g'), '\bPMB\s*#?\s*\S+', ' ', 'g'), '\(TOD\)', ' ', 'g'), '[^A-Z0-9& ]', ' ', 'g'), '\bL L C\b|\bLIMITED LIABILITY (COMPANY|CO)\b|\bLTD LIABILITY (COMPANY|CO)\b', 'LLC', 'g'), '\bINCORPORATED\b', 'INC', 'g'), '\bCORPORATION\b', 'CORP', 'g'), '\bCOMPANY\b', 'CO', 'g'), '\b(THE|AND)\b|&', ' ', 'g'), '\s+', ' ', 'g')), ' '))), ' '), '') ELSE "nk"."name_key" END AS "name_key",
  CASE WHEN "ak"."line" IS NULL THEN CASE WHEN nullif(trim(NULL), '') IS NULL THEN ''
    ELSE trim(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper(NULL), '[.,#]', ' ', 'g'), '\bP\s*O\s*BOX\b|\bPOST OFFICE BOX\b', 'PO BOX', 'g'), '\bAVENUE\b', 'AVE', 'g'), '\bSTREET\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bCIRCLE\b', 'CIR', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bLANE\b', 'LN', 'g'), '\bCOURT\b', 'CT', 'g'), '\bPLACE\b', 'PL', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\bTERRACE\b', 'TER', 'g'), '\bNORTHEAST\b', 'NE', 'g'), '\bNORTHWEST\b', 'NW', 'g'), '\bSOUTHEAST\b', 'SE', 'g'), '\bSOUTHWEST\b', 'SW', 'g'), '\bNORTH\b', 'N', 'g'), '\bSOUTH\b', 'S', 'g'), '\bEAST\b', 'E', 'g'), '\bWEST\b', 'W', 'g'), '\b(SUITE|STE|UNIT|APT|APARTMENT|NO)\b', ' ', 'g'), '\s+', ' ', 'g')) || ' ' || coalesce(left(regexp_replace(NULL, '[^0-9]', '', 'g'), 5), '') || coalesce(' PMB ' || NULL, '')) END ELSE "ak"."address_key" END AS "address_key",
  coalesce("r"."is_active", false) AS "str_active",
  "r"."community_council" AS "community_council",
  "r"."parcel_id" AS "parcel_id"
FROM "registrations" "r"
      LEFT JOIN "derived_name_keys" "nk" ON "nk"."name" = "r"."business_name"
      LEFT JOIN "derived_address_keys" "ak" ON "ak"."line" = coalesce(NULL, '') AND "ak"."zip" = coalesce(NULL, '')
        AND "ak"."pmb" = coalesce(NULL, '')
      WHERE "r"."business_name" IS NOT NULL
UNION ALL
SELECT
  'licenses' AS "source",
  "l"."cityview_license_id"::VARCHAR AS "record_key",
  'licensee' AS "role",
  "l"."business_name" AS "name",
  "l"."address" AS "address",
  NULL AS "city",
  NULL AS "state",
  CASE WHEN "nk"."name" IS NULL THEN nullif(array_to_string(list_sort(list_distinct(string_split(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("l"."business_name"), '[''’]', '', 'g'), '\d+(\.\d+)?\s*%\s*(EACH\b|EA\b)?', ' ', 'g'), '%.*$', '', 'g'), '\bPMB\s*#?\s*\S+', ' ', 'g'), '\(TOD\)', ' ', 'g'), '[^A-Z0-9& ]', ' ', 'g'), '\bL L C\b|\bLIMITED LIABILITY (COMPANY|CO)\b|\bLTD LIABILITY (COMPANY|CO)\b', 'LLC', 'g'), '\bINCORPORATED\b', 'INC', 'g'), '\bCORPORATION\b', 'CORP', 'g'), '\bCOMPANY\b', 'CO', 'g'), '\b(THE|AND)\b|&', ' ', 'g'), '\s+', ' ', 'g')), ' '))), ' '), '') ELSE "nk"."name_key" END AS "name_key",
  CASE WHEN "ak"."line" IS NULL THEN CASE WHEN nullif(trim(split_part("l"."address", ',', 1)), '') IS NULL THEN ''
    ELSE trim(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper(split_part("l"."address", ',', 1)), '[.,#]', ' ', 'g'), '\bP\s*O\s*BOX\b|\bPOST OFFICE BOX\b', 'PO BOX', 'g'), '\bAVENUE\b', 'AVE', 'g'), '\bSTREET\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bCIRCLE\b', 'CIR', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bLANE\b', 'LN', 'g'), '\bCOURT\b', 'CT', 'g'), '\bPLACE\b', 'PL', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\bTERRACE\b', 'TER', 'g'), '\bNORTHEAST\b', 'NE', 'g'), '\bNORTHWEST\b', 'NW', 'g'), '\bSOUTHEAST\b', 'SE', 'g'), '\bSOUTHWEST\b', 'SW', 'g'), '\bNORTH\b', 'N', 'g'), '\bSOUTH\b', 'S', 'g'), '\bEAST\b', 'E', 'g'), '\bWEST\b', 'W', 'g'), '\b(SUITE|STE|UNIT|APT|APARTMENT|NO)\b', ' ', 'g'), '\s+', ' ', 'g')) || ' ' || coalesce(left(regexp_replace(regexp_extract("l"."address", '(\d{5})(-\d{4})?\s*$', 1), '[^0-9]', '', 'g'), 5), '') || coalesce(' PMB ' || NULL, '')) END ELSE "ak"."address_key" END AS "address_key",
  false AS "str_active",
  "l"."community_council" AS "community_council",
  "l"."parcel_id" AS "parcel_id"
FROM "licenses" "l"
      LEFT JOIN "derived_name_keys" "nk" ON "nk"."name" = "l"."business_name"
      LEFT JOIN "derived_address_keys" "ak" ON "ak"."line" = coalesce(split_part("l"."address", ',', 1), '') AND "ak"."zip" = coalesce(regexp_extract("l"."address", '(\d{5})(-\d{4})?\s*$', 1), '')
        AND "ak"."pmb" = coalesce(NULL, '')
      WHERE "l"."business_name" IS NOT NULL AND "l"."license_type" IS DISTINCT FROM 'Short-Term Rentals'
UNION ALL
SELECT
  'state_business_licenses' AS "source",
  "s"."license_number" AS "record_key",
  'licensee' AS "role",
  "s"."owners" AS "name",
  concat_ws(', ', "s"."mailing_line1", "s"."mailing_city", concat_ws(' ', "s"."mailing_state", "s"."mailing_zip")) AS "address",
  "s"."mailing_city" AS "city",
  "s"."mailing_state" AS "state",
  CASE WHEN "nk"."name" IS NULL THEN nullif(array_to_string(list_sort(list_distinct(string_split(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("s"."owners"), '[''’]', '', 'g'), '\d+(\.\d+)?\s*%\s*(EACH\b|EA\b)?', ' ', 'g'), '%.*$', '', 'g'), '\bPMB\s*#?\s*\S+', ' ', 'g'), '\(TOD\)', ' ', 'g'), '[^A-Z0-9& ]', ' ', 'g'), '\bL L C\b|\bLIMITED LIABILITY (COMPANY|CO)\b|\bLTD LIABILITY (COMPANY|CO)\b', 'LLC', 'g'), '\bINCORPORATED\b', 'INC', 'g'), '\bCORPORATION\b', 'CORP', 'g'), '\bCOMPANY\b', 'CO', 'g'), '\b(THE|AND)\b|&', ' ', 'g'), '\s+', ' ', 'g')), ' '))), ' '), '') ELSE "nk"."name_key" END AS "name_key",
  CASE WHEN "ak"."line" IS NULL THEN CASE WHEN nullif(trim("s"."mailing_line1"), '') IS NULL THEN ''
    ELSE trim(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("s"."mailing_line1"), '[.,#]', ' ', 'g'), '\bP\s*O\s*BOX\b|\bPOST OFFICE BOX\b', 'PO BOX', 'g'), '\bAVENUE\b', 'AVE', 'g'), '\bSTREET\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bCIRCLE\b', 'CIR', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bLANE\b', 'LN', 'g'), '\bCOURT\b', 'CT', 'g'), '\bPLACE\b', 'PL', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\bTERRACE\b', 'TER', 'g'), '\bNORTHEAST\b', 'NE', 'g'), '\bNORTHWEST\b', 'NW', 'g'), '\bSOUTHEAST\b', 'SE', 'g'), '\bSOUTHWEST\b', 'SW', 'g'), '\bNORTH\b', 'N', 'g'), '\bSOUTH\b', 'S', 'g'), '\bEAST\b', 'E', 'g'), '\bWEST\b', 'W', 'g'), '\b(SUITE|STE|UNIT|APT|APARTMENT|NO)\b', ' ', 'g'), '\s+', ' ', 'g')) || ' ' || coalesce(left(regexp_replace("s"."mailing_zip", '[^0-9]', '', 'g'), 5), '') || coalesce(' PMB ' || NULL, '')) END ELSE "ak"."address_key" END AS "address_key",
  false AS "str_active",
  NULL AS "community_council",
  NULL AS "parcel_id"
FROM "state_business_licenses" "s"
      LEFT JOIN "derived_name_keys" "nk" ON "nk"."name" = "s"."owners"
      LEFT JOIN "derived_address_keys" "ak" ON "ak"."line" = coalesce("s"."mailing_line1", '') AND "ak"."zip" = coalesce("s"."mailing_zip", '')
        AND "ak"."pmb" = coalesce(NULL, '')
      WHERE "s"."owners" IS NOT NULL
UNION ALL
SELECT
  'state_business_licenses' AS "source",
  "s"."license_number" AS "record_key",
  'trade_name' AS "role",
  "s"."business_name" AS "name",
  concat_ws(', ', "s"."mailing_line1", "s"."mailing_city", concat_ws(' ', "s"."mailing_state", "s"."mailing_zip")) AS "address",
  "s"."mailing_city" AS "city",
  "s"."mailing_state" AS "state",
  CASE WHEN "nk"."name" IS NULL THEN nullif(array_to_string(list_sort(list_distinct(string_split(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("s"."business_name"), '[''’]', '', 'g'), '\d+(\.\d+)?\s*%\s*(EACH\b|EA\b)?', ' ', 'g'), '%.*$', '', 'g'), '\bPMB\s*#?\s*\S+', ' ', 'g'), '\(TOD\)', ' ', 'g'), '[^A-Z0-9& ]', ' ', 'g'), '\bL L C\b|\bLIMITED LIABILITY (COMPANY|CO)\b|\bLTD LIABILITY (COMPANY|CO)\b', 'LLC', 'g'), '\bINCORPORATED\b', 'INC', 'g'), '\bCORPORATION\b', 'CORP', 'g'), '\bCOMPANY\b', 'CO', 'g'), '\b(THE|AND)\b|&', ' ', 'g'), '\s+', ' ', 'g')), ' '))), ' '), '') ELSE "nk"."name_key" END AS "name_key",
  CASE WHEN "ak"."line" IS NULL THEN CASE WHEN nullif(trim("s"."mailing_line1"), '') IS NULL THEN ''
    ELSE trim(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("s"."mailing_line1"), '[.,#]', ' ', 'g'), '\bP\s*O\s*BOX\b|\bPOST OFFICE BOX\b', 'PO BOX', 'g'), '\bAVENUE\b', 'AVE', 'g'), '\bSTREET\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bCIRCLE\b', 'CIR', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bLANE\b', 'LN', 'g'), '\bCOURT\b', 'CT', 'g'), '\bPLACE\b', 'PL', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\bTERRACE\b', 'TER', 'g'), '\bNORTHEAST\b', 'NE', 'g'), '\bNORTHWEST\b', 'NW', 'g'), '\bSOUTHEAST\b', 'SE', 'g'), '\bSOUTHWEST\b', 'SW', 'g'), '\bNORTH\b', 'N', 'g'), '\bSOUTH\b', 'S', 'g'), '\bEAST\b', 'E', 'g'), '\bWEST\b', 'W', 'g'), '\b(SUITE|STE|UNIT|APT|APARTMENT|NO)\b', ' ', 'g'), '\s+', ' ', 'g')) || ' ' || coalesce(left(regexp_replace("s"."mailing_zip", '[^0-9]', '', 'g'), 5), '') || coalesce(' PMB ' || NULL, '')) END ELSE "ak"."address_key" END AS "address_key",
  false AS "str_active",
  NULL AS "community_council",
  NULL AS "parcel_id"
FROM "state_business_licenses" "s"
      LEFT JOIN "derived_name_keys" "nk" ON "nk"."name" = "s"."business_name"
      LEFT JOIN "derived_address_keys" "ak" ON "ak"."line" = coalesce("s"."mailing_line1", '') AND "ak"."zip" = coalesce("s"."mailing_zip", '')
        AND "ak"."pmb" = coalesce(NULL, '')
      WHERE "s"."business_name" IS NOT NULL
UNION ALL
SELECT
  'hosts' AS "source",
  "h"."host_id"::VARCHAR AS "record_key",
  'host' AS "role",
  "h"."name" AS "name",
  NULL AS "address",
  NULL AS "city",
  NULL AS "state",
  ('AIRBNB HOST ' || "h"."host_id"::VARCHAR) AS "name_key",
  '' AS "address_key",
  "h"."is_active" AND "host_councils"."host_id" IS NOT NULL AS "str_active",
  "host_councils"."community_council" AS "community_council",
  NULL AS "parcel_id"
FROM "hosts" "h" LEFT JOIN "host_councils" ON "host_councils"."host_id" = "h"."host_id" WHERE "h"."valid_to" IS NULL
)
SELECT
  "raw"."source" AS "source",
  "raw"."record_key" AS "record_key",
  "raw"."role" AS "role",
  "raw"."name" AS "name",
  "raw"."address" AS "address",
  "raw"."city" AS "city",
  "raw"."state" AS "state",
  "raw"."name_key" AS "name_key",
  "raw"."address_key" AS "address_key",
  "raw"."str_active" AS "str_active",
  "raw"."community_council" AS "community_council",
  "raw"."parcel_id" AS "parcel_id"
FROM "raw" WHERE "raw"."name_key" IS NOT NULL
          QUALIFY NOT ("raw"."role" = 'trade_name' AND bool_or("raw"."role" = 'licensee') OVER (
            PARTITION BY "raw"."source", "raw"."record_key", "raw"."name_key"
          ));
--> statement-breakpoint
COMMENT ON VIEW "entity_mentions" IS 'One row per appearance of a person or organization in a source (owner of record, registrant, licensee, Airbnb host, state business licensee or trade name), with its evidence key (name_key, address_key).';
--> statement-breakpoint
CREATE OR REPLACE VIEW "entity_decisions" AS
SELECT
  "d"."seq" AS "seq",
  "d"."decided_on" AS "decided_on",
  "d"."decided_by" AS "decided_by",
  "d"."name_key" AS "name_key",
  "d"."address_key" AS "address_key",
  "d"."verdict" AS "verdict",
  "d"."entity_id" AS "entity_id",
  "d"."example_name" AS "example_name",
  "d"."example_address" AS "example_address",
  "d"."note" AS "note"
FROM "curated_entity_decisions" "d" QUALIFY row_number() OVER (
      PARTITION BY "d"."name_key", "d"."address_key", "d"."entity_id" ORDER BY "d"."seq" DESC
    ) = 1;
--> statement-breakpoint
CREATE OR REPLACE VIEW "entity_mentions_resolved" AS
WITH "m" AS (
SELECT
  "entity_mentions"."source" AS "source",
  "entity_mentions"."record_key" AS "record_key",
  "entity_mentions"."role" AS "role",
  "entity_mentions"."name" AS "name",
  "entity_mentions"."address" AS "address",
  "entity_mentions"."city" AS "city",
  "entity_mentions"."state" AS "state",
  "entity_mentions"."name_key" AS "name_key",
  "entity_mentions"."address_key" AS "address_key",
  "entity_mentions"."str_active" AS "str_active",
  "entity_mentions"."community_council" AS "community_council",
  "entity_mentions"."parcel_id" AS "parcel_id"
FROM "entity_mentions"
),
"keys" AS (
SELECT DISTINCT
  "m"."name_key" AS "name_key",
  "m"."address_key" AS "address_key"
FROM "m"
),
"candidates" AS (
SELECT
  "keys"."name_key" AS "name_key",
  "keys"."address_key" AS "address_key",
  "d"."entity_id" AS "entity_id",
  "d"."verdict" AS "verdict",
  "d"."seq" AS "seq",
  CASE WHEN "d"."address_key" = "keys"."address_key" THEN 2 ELSE 1 END AS "specificity"
FROM "keys" JOIN "entity_decisions" "d"
          ON "d"."name_key" = "keys"."name_key" AND ("d"."address_key" = "keys"."address_key" OR "d"."address_key" = '')
),
"per_entity" AS (
SELECT
  "candidates"."name_key" AS "name_key",
  "candidates"."address_key" AS "address_key",
  "candidates"."entity_id" AS "entity_id",
  "candidates"."verdict" AS "verdict",
  "candidates"."seq" AS "seq",
  "candidates"."specificity" AS "specificity"
FROM "candidates" QUALIFY row_number() OVER (
          PARTITION BY "candidates"."name_key", "candidates"."address_key", "candidates"."entity_id" ORDER BY "candidates"."specificity" DESC, "candidates"."seq" DESC
        ) = 1
),
"linked" AS (
SELECT
  "per_entity"."name_key" AS "name_key",
  "per_entity"."address_key" AS "address_key",
  "per_entity"."entity_id" AS "entity_id",
  "per_entity"."verdict" AS "verdict",
  "per_entity"."seq" AS "seq",
  "per_entity"."specificity" AS "specificity"
FROM "per_entity" WHERE "per_entity"."verdict" IN ('is', 'includes')
          QUALIFY "per_entity"."specificity" = max("per_entity"."specificity") OVER (
            PARTITION BY "per_entity"."name_key", "per_entity"."address_key"
          )
),
"links" AS (
SELECT
  "linked"."name_key" AS "name_key",
  "linked"."address_key" AS "address_key",
  list("linked"."entity_id" ORDER BY "linked"."entity_id") AS "entity_ids",
  CASE
            WHEN count(*) FILTER ("linked"."verdict" = 'is') = 1 AND count(*) = 1 THEN
              CASE WHEN min("linked"."entity_id") = 'E000000' THEN 'not_an_entity' ELSE 'linked' END
            WHEN count(*) FILTER ("linked"."verdict" = 'is') = 0 THEN 'linked'
            ELSE 'conflict'
          END AS "status",
  CASE max("linked"."specificity") WHEN 2 THEN 'name_and_address' ELSE 'name' END AS "linked_by"
FROM "linked" GROUP BY "linked"."name_key", "linked"."address_key"
)
SELECT
  "m"."source" AS "source",
  "m"."record_key" AS "record_key",
  "m"."role" AS "role",
  "m"."name" AS "name",
  "m"."address" AS "address",
  "m"."city" AS "city",
  "m"."state" AS "state",
  "m"."name_key" AS "name_key",
  "m"."address_key" AS "address_key",
  "m"."str_active" AS "str_active",
  "m"."community_council" AS "community_council",
  "m"."parcel_id" AS "parcel_id",
  CASE WHEN "links"."status" = 'linked' THEN "links"."entity_ids" END AS "entity_ids",
  CASE WHEN "links"."status" = 'conflict' THEN "links"."entity_ids" END AS "conflict_entity_ids",
  "links"."linked_by" AS "linked_by",
  coalesce("links"."status", 'unlinked') AS "status"
FROM "m" LEFT JOIN "links" ON "links"."name_key" = "m"."name_key" AND "links"."address_key" = "m"."address_key";
--> statement-breakpoint
COMMENT ON VIEW "entity_mentions_resolved" IS 'entity_mentions with the entities the decisions in entities/decisions.csv link its evidence key to (entity_ids), and status: linked, conflict, not_an_entity or unlinked.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "entity_mention_links" AS
SELECT
  "m"."source" AS "source",
  "m"."record_key" AS "record_key",
  "m"."role" AS "role",
  "m"."name" AS "name",
  "m"."address" AS "address",
  "m"."city" AS "city",
  "m"."state" AS "state",
  "m"."name_key" AS "name_key",
  "m"."address_key" AS "address_key",
  "m"."str_active" AS "str_active",
  "m"."community_council" AS "community_council",
  "m"."parcel_id" AS "parcel_id",
  "m"."linked_by" AS "linked_by",
  unnest("m"."entity_ids") AS "entity_id",
  len("m"."entity_ids")::INTEGER AS "entities_named"
FROM "entity_mentions_resolved" "m" WHERE "m"."status" = 'linked';
--> statement-breakpoint
COMMENT ON VIEW "entity_mention_links" IS 'One row per linked mention and entity: a name listing two people, linked to both, is two rows.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "entity_relations" AS
SELECT
  "r"."entity_id" AS "entity_id",
  "r"."relation" AS "relation",
  "r"."other_entity_id" AS "other_entity_id",
  "r"."decided_on" AS "decided_on",
  "r"."decided_by" AS "decided_by",
  "r"."note" AS "note"
FROM "curated_entity_relations" "r" QUALIFY row_number() OVER (
        PARTITION BY "r"."entity_id", "r"."relation", "r"."other_entity_id" ORDER BY "r"."seq" DESC
      ) = 1 AND "r"."verdict" = 'is';
--> statement-breakpoint
CREATE OR REPLACE VIEW "entity_groups" AS
WITH RECURSIVE "edges" AS (
SELECT
  "r"."entity_id" AS "a",
  "r"."other_entity_id" AS "b"
FROM "entity_relations" "r" WHERE "r"."relation" IN ('member_of', 'trustee_of')
UNION
SELECT
  "r"."other_entity_id" AS "a",
  "r"."entity_id" AS "b"
FROM "entity_relations" "r" WHERE "r"."relation" IN ('member_of', 'trustee_of')
),
"reach" AS (
SELECT
  "c"."entity_id" AS "entity_id",
  "c"."entity_id" AS "reached"
FROM "curated_entities" "c"
UNION
SELECT
  "reach"."entity_id" AS "entity_id",
  "edges"."b" AS "reached"
FROM "reach" JOIN "edges" ON "edges"."a" = "reach"."reached"
)
SELECT
  "reach"."entity_id" AS "entity_id",
  min("reach"."reached") AS "group_id"
FROM "reach" GROUP BY "reach"."entity_id";
--> statement-breakpoint
CREATE OR REPLACE VIEW "entities" AS
WITH "m" AS (
SELECT
  "entity_mention_links"."source" AS "source",
  "entity_mention_links"."record_key" AS "record_key",
  "entity_mention_links"."role" AS "role",
  "entity_mention_links"."name" AS "name",
  "entity_mention_links"."address" AS "address",
  "entity_mention_links"."city" AS "city",
  "entity_mention_links"."state" AS "state",
  "entity_mention_links"."name_key" AS "name_key",
  "entity_mention_links"."address_key" AS "address_key",
  "entity_mention_links"."str_active" AS "str_active",
  "entity_mention_links"."community_council" AS "community_council",
  "entity_mention_links"."parcel_id" AS "parcel_id",
  "entity_mention_links"."linked_by" AS "linked_by",
  "entity_mention_links"."entity_id" AS "entity_id",
  "entity_mention_links"."entities_named" AS "entities_named"
FROM "entity_mention_links"
),
"mentions" AS (
SELECT
  "m"."entity_id" AS "entity_id",
  count(*)::INTEGER AS "mentions",
  list(DISTINCT "m"."role" ORDER BY "m"."role") AS "roles",
  count(DISTINCT "m"."name_key")::INTEGER AS "name_keys",
  count(DISTINCT "m"."address_key") FILTER (WHERE "m"."address_key" <> '')::INTEGER AS "address_keys",
  list(DISTINCT "m"."name" ORDER BY "m"."name")[1:5] AS "example_names",
  list(DISTINCT concat_ws(', ', nullif(array_to_string(list_transform(list_filter(string_split_regex(lower("m"."city"), '\s+'), lambda w: w <> ''), lambda w: CASE
      WHEN w IN ('apo', 'fpo', 'dpo', 'jber') THEN upper(w)
      WHEN regexp_matches(w, '^mc[a-z]{3}') THEN 'Mc' || upper(w[3]) || w[4:]
      ELSE upper(w[1]) || w[2:]
    END), ' '), ''),
    upper(trim("m"."state"))) ORDER BY concat_ws(', ', nullif(array_to_string(list_transform(list_filter(string_split_regex(lower("m"."city"), '\s+'), lambda w: w <> ''), lambda w: CASE
      WHEN w IN ('apo', 'fpo', 'dpo', 'jber') THEN upper(w)
      WHEN regexp_matches(w, '^mc[a-z]{3}') THEN 'Mc' || upper(w[3]) || w[4:]
      ELSE upper(w[1]) || w[2:]
    END), ' '), ''),
    upper(trim("m"."state")))) FILTER (WHERE "m"."state" IS NOT NULL) AS "mailing_places",
  bool_or("m"."state" IS NOT NULL AND upper("m"."state") <> 'AK') AS "mail_outside_alaska",
  count(*) FILTER (
            WHERE "m"."source" = 'state_business_licenses' AND "m"."role" = 'licensee'
          )::INTEGER AS "state_business_licenses"
FROM "m" GROUP BY "m"."entity_id"
),
"owned" AS (
SELECT
  "m"."entity_id" AS "entity_id",
  count(*)::INTEGER AS "parcels",
  sum(coalesce("p"."total_living_units", 0))::INTEGER AS "living_units",
  count(*) FILTER (WHERE "m"."str_active")::INTEGER AS "str_parcels",
  list("p"."parcel_address" ORDER BY "p"."parcel_address")
      FILTER (WHERE "p"."exemption_types_all" ILIKE '%PRIMARY RES%') AS "homeowner_exemption_addresses"
FROM "m" JOIN "property_parcels" "p" ON "p"."parcel_id" = "m"."record_key"
          WHERE "m"."source" = 'property_parcels' GROUP BY "m"."entity_id"
),
"active_listings" AS (
SELECT
  "l"."listing_id" AS "listing_id",
  "l"."host_id" AS "host_id",
  "l"."registration_parcel_id" AS "registration_parcel_id"
FROM "listings_active_with_registration" "l"
),
"listing_links" AS (
SELECT
  "active_listings"."listing_id" AS "listing_id",
  'host' AS "role",
  "m"."entity_id" AS "entity_id"
FROM "active_listings" JOIN "m"
          ON "m"."source" = 'hosts' AND "m"."record_key" = "active_listings"."host_id"::VARCHAR
UNION ALL
SELECT
  "active_listings"."listing_id" AS "listing_id",
  'owner' AS "role",
  "m"."entity_id" AS "entity_id"
FROM "active_listings" JOIN "m"
          ON "m"."source" = 'property_parcels' AND "m"."record_key" = "active_listings"."registration_parcel_id"
),
"hosted" AS (
SELECT
  "h"."entity_id" AS "entity_id",
  count(DISTINCT "h"."listing_id")::INTEGER AS "listings_hosted",
  count(DISTINCT "o"."entity_id")
            FILTER (WHERE "o"."entity_id" <> "h"."entity_id")::INTEGER AS "owner_entities_hosted_for"
FROM "listing_links" "h" LEFT JOIN "listing_links" "o" ON "o"."listing_id" = "h"."listing_id" AND "o"."role" = 'owner'
          WHERE "h"."role" = 'host' GROUP BY "h"."entity_id"
),
"listed" AS (
SELECT
  "o"."entity_id" AS "entity_id",
  count(DISTINCT "o"."listing_id")::INTEGER AS "listings_of_owned_parcels"
FROM "listing_links" "o" WHERE "o"."role" = 'owner' GROUP BY "o"."entity_id"
),
"registered" AS (
SELECT
  "m"."entity_id" AS "entity_id",
  count(*)::INTEGER AS "registrations_active"
FROM "m" WHERE "m"."source" = 'registrations' AND "m"."str_active" GROUP BY "m"."entity_id"
)
SELECT
  "c"."entity_id" AS "entity_id",
  "g"."group_id" AS "group_id",
  "c"."kind" AS "kind",
  "c"."name" AS "name",
  "c"."note" AS "note",
  coalesce("mentions"."mentions", 0) AS "mentions",
  "mentions"."roles" AS "roles",
  coalesce("mentions"."name_keys", 0) AS "name_keys",
  coalesce("mentions"."address_keys", 0) AS "address_keys",
  "mentions"."example_names" AS "example_names",
  "mentions"."mailing_places" AS "mailing_places",
  coalesce("mentions"."mail_outside_alaska", false) AS "mail_outside_alaska",
  coalesce("owned"."parcels", 0) AS "parcels",
  coalesce("owned"."living_units", 0) AS "living_units",
  coalesce("owned"."str_parcels", 0) AS "str_parcels",
  "owned"."homeowner_exemption_addresses" AS "homeowner_exemption_addresses",
  coalesce("listed"."listings_of_owned_parcels", 0) AS "listings_of_owned_parcels",
  coalesce("hosted"."listings_hosted", 0) AS "listings_hosted",
  coalesce("hosted"."owner_entities_hosted_for", 0) AS "owner_entities_hosted_for",
  coalesce("registered"."registrations_active", 0) AS "registrations_active",
  coalesce("mentions"."state_business_licenses", 0) AS "state_business_licenses"
FROM "curated_entities" "c"
          LEFT JOIN "entity_groups" "g" ON "g"."entity_id" = "c"."entity_id"
          LEFT JOIN "mentions" ON "mentions"."entity_id" = "c"."entity_id"
          LEFT JOIN "owned" ON "owned"."entity_id" = "c"."entity_id"
          LEFT JOIN "hosted" ON "hosted"."entity_id" = "c"."entity_id"
          LEFT JOIN "listed" ON "listed"."entity_id" = "c"."entity_id"
          LEFT JOIN "registered" ON "registered"."entity_id" = "c"."entity_id"
          WHERE "c"."entity_id" <> 'E000000';
--> statement-breakpoint
COMMENT ON VIEW "entities" IS 'One row per entity in entities/entities.csv, with what its linked mentions hold: parcels, living units, homeowner-exempt addresses, listings hosted, owner entities hosted for, registrations, mailing places.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "entity_decisions_unmatched" AS
WITH "unmatched" AS (
SELECT
  "d"."seq" AS "seq",
  "d"."decided_on" AS "decided_on",
  "d"."decided_by" AS "decided_by",
  "d"."name_key" AS "name_key",
  "d"."address_key" AS "address_key",
  "d"."verdict" AS "verdict",
  "d"."entity_id" AS "entity_id",
  "d"."example_name" AS "example_name",
  "d"."example_address" AS "example_address",
  "d"."note" AS "note"
FROM "entity_decisions" "d" WHERE NOT EXISTS (
        SELECT 1 FROM "entity_mentions" "m"
        WHERE "m"."name_key" = "d"."name_key" AND ("d"."address_key" = '' OR "m"."address_key" = "d"."address_key")
      )
),
"voters" AS (
SELECT
  "v"."voter_id" AS "voter_id",
  "v"."un" AS "un",
  "v"."party" AS "party",
  "v"."district_precinct" AS "district_precinct",
  "v"."last_name" AS "last_name",
  "v"."first_name" AS "first_name",
  "v"."middle_name" AS "middle_name",
  "v"."suffix_name" AS "suffix_name",
  "v"."registration_date" AS "registration_date",
  "v"."original_registration_date" AS "original_registration_date",
  "v"."district_date" AS "district_date",
  "v"."residence_address" AS "residence_address",
  "v"."residence_city" AS "residence_city",
  "v"."residence_zip" AS "residence_zip",
  "v"."mailing_address1" AS "mailing_address1",
  "v"."mailing_address2" AS "mailing_address2",
  "v"."mailing_address3" AS "mailing_address3",
  "v"."mailing_city" AS "mailing_city",
  "v"."mailing_state" AS "mailing_state",
  "v"."mailing_zip" AS "mailing_zip",
  "v"."mailing_country" AS "mailing_country",
  "v"."gender" AS "gender",
  "v"."vote_history" AS "vote_history",
  "v"."list_date" AS "list_date",
  nullif(array_to_string(list_sort(list_distinct(string_split(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper(concat_ws(' ', "v"."first_name", "v"."middle_name", "v"."last_name", "v"."suffix_name")), '[''’]', '', 'g'), '\d+(\.\d+)?\s*%\s*(EACH\b|EA\b)?', ' ', 'g'), '%.*$', '', 'g'), '\bPMB\s*#?\s*\S+', ' ', 'g'), '\(TOD\)', ' ', 'g'), '[^A-Z0-9& ]', ' ', 'g'), '\bL L C\b|\bLIMITED LIABILITY (COMPANY|CO)\b|\bLTD LIABILITY (COMPANY|CO)\b', 'LLC', 'g'), '\bINCORPORATED\b', 'INC', 'g'), '\bCORPORATION\b', 'CORP', 'g'), '\bCOMPANY\b', 'CO', 'g'), '\b(THE|AND)\b|&', ' ', 'g'), '\s+', ' ', 'g')), ' '))), ' '), '') AS "name_key",
  CASE WHEN upper("v"."residence_address") = 'PRIVATE' OR nullif(trim("v"."residence_address"), '') IS NULL
    THEN CASE WHEN nullif(trim("v"."mailing_address1"), '') IS NULL THEN ''
    ELSE trim(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("v"."mailing_address1"), '[.,#]', ' ', 'g'), '\bP\s*O\s*BOX\b|\bPOST OFFICE BOX\b', 'PO BOX', 'g'), '\bAVENUE\b', 'AVE', 'g'), '\bSTREET\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bCIRCLE\b', 'CIR', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bLANE\b', 'LN', 'g'), '\bCOURT\b', 'CT', 'g'), '\bPLACE\b', 'PL', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\bTERRACE\b', 'TER', 'g'), '\bNORTHEAST\b', 'NE', 'g'), '\bNORTHWEST\b', 'NW', 'g'), '\bSOUTHEAST\b', 'SE', 'g'), '\bSOUTHWEST\b', 'SW', 'g'), '\bNORTH\b', 'N', 'g'), '\bSOUTH\b', 'S', 'g'), '\bEAST\b', 'E', 'g'), '\bWEST\b', 'W', 'g'), '\b(SUITE|STE|UNIT|APT|APARTMENT|NO)\b', ' ', 'g'), '\s+', ' ', 'g')) || ' ' || coalesce(left(regexp_replace("v"."mailing_zip", '[^0-9]', '', 'g'), 5), '') || coalesce(' PMB ' || NULL, '')) END
    ELSE CASE WHEN nullif(trim(regexp_replace(regexp_replace(upper("v"."residence_address"), '\bLP\b', 'LOOP', 'g'), '\bWY\b', 'WAY', 'g')), '') IS NULL THEN ''
    ELSE trim(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper(regexp_replace(regexp_replace(upper("v"."residence_address"), '\bLP\b', 'LOOP', 'g'), '\bWY\b', 'WAY', 'g')), '[.,#]', ' ', 'g'), '\bP\s*O\s*BOX\b|\bPOST OFFICE BOX\b', 'PO BOX', 'g'), '\bAVENUE\b', 'AVE', 'g'), '\bSTREET\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bCIRCLE\b', 'CIR', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bLANE\b', 'LN', 'g'), '\bCOURT\b', 'CT', 'g'), '\bPLACE\b', 'PL', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\bTERRACE\b', 'TER', 'g'), '\bNORTHEAST\b', 'NE', 'g'), '\bNORTHWEST\b', 'NW', 'g'), '\bSOUTHEAST\b', 'SE', 'g'), '\bSOUTHWEST\b', 'SW', 'g'), '\bNORTH\b', 'N', 'g'), '\bSOUTH\b', 'S', 'g'), '\bEAST\b', 'E', 'g'), '\bWEST\b', 'W', 'g'), '\b(SUITE|STE|UNIT|APT|APARTMENT|NO)\b', ' ', 'g'), '\s+', ' ', 'g')) || ' ' || coalesce(left(regexp_replace("v"."residence_zip", '[^0-9]', '', 'g'), 5), '') || coalesce(' PMB ' || NULL, '')) END END AS "address_key"
FROM "state_voters" "v" WHERE string_split(trim(regexp_replace(regexp_replace(upper(coalesce("v"."last_name", '')), '[''’]', '', 'g'), '[^A-Z0-9]+', ' ', 'g')), ' ')[1] IN (SELECT DISTINCT unnest(string_split("unmatched"."name_key", ' ')) FROM "unmatched")
)
SELECT
  "unmatched"."seq" AS "seq",
  "unmatched"."decided_on" AS "decided_on",
  "unmatched"."decided_by" AS "decided_by",
  "unmatched"."name_key" AS "name_key",
  "unmatched"."address_key" AS "address_key",
  "unmatched"."verdict" AS "verdict",
  "unmatched"."entity_id" AS "entity_id",
  "unmatched"."example_name" AS "example_name",
  "unmatched"."example_address" AS "example_address",
  "unmatched"."note" AS "note"
FROM "unmatched" WHERE NOT EXISTS (
        SELECT 1 FROM "voters" WHERE "voters"."name_key" = "unmatched"."name_key" AND "voters"."address_key" = "unmatched"."address_key"
      );
--> statement-breakpoint
CREATE OR REPLACE VIEW "entity_group_holdings" AS
WITH "m" AS (
SELECT
  "entity_mention_links"."source" AS "source",
  "entity_mention_links"."record_key" AS "record_key",
  "entity_mention_links"."role" AS "role",
  "entity_mention_links"."name" AS "name",
  "entity_mention_links"."address" AS "address",
  "entity_mention_links"."city" AS "city",
  "entity_mention_links"."state" AS "state",
  "entity_mention_links"."name_key" AS "name_key",
  "entity_mention_links"."address_key" AS "address_key",
  "entity_mention_links"."str_active" AS "str_active",
  "entity_mention_links"."community_council" AS "community_council",
  "entity_mention_links"."parcel_id" AS "parcel_id",
  "entity_mention_links"."linked_by" AS "linked_by",
  "entity_mention_links"."entity_id" AS "entity_id",
  "entity_mention_links"."entities_named" AS "entities_named"
FROM "entity_mention_links"
),
"groups" AS (
SELECT
  "entity_groups"."entity_id" AS "entity_id",
  "entity_groups"."group_id" AS "group_id"
FROM "entity_groups"
),
"members" AS (
SELECT
  "groups"."group_id" AS "group_id",
  "c"."entity_id" AS "entity_id",
  "c"."name" AS "name",
  "c"."kind" AS "kind"
FROM "curated_entities" "c" JOIN "groups" ON "groups"."entity_id" = "c"."entity_id" WHERE "c"."entity_id" <> 'E000000'
),
"member_lists" AS (
SELECT
  "members"."group_id" AS "group_id",
  count(*)::INTEGER AS "entities",
  list("members"."name" ORDER BY "members"."entity_id") AS "entity_names",
  list(DISTINCT "members"."kind" ORDER BY "members"."kind") AS "kinds"
FROM "members" GROUP BY "members"."group_id"
),
"mail" AS (
SELECT
  "groups"."group_id" AS "group_id",
  list(DISTINCT concat_ws(', ', nullif(array_to_string(list_transform(list_filter(string_split_regex(lower("m"."city"), '\s+'), lambda w: w <> ''), lambda w: CASE
      WHEN w IN ('apo', 'fpo', 'dpo', 'jber') THEN upper(w)
      WHEN regexp_matches(w, '^mc[a-z]{3}') THEN 'Mc' || upper(w[3]) || w[4:]
      ELSE upper(w[1]) || w[2:]
    END), ' '), ''),
    upper(trim("m"."state"))) ORDER BY concat_ws(', ', nullif(array_to_string(list_transform(list_filter(string_split_regex(lower("m"."city"), '\s+'), lambda w: w <> ''), lambda w: CASE
      WHEN w IN ('apo', 'fpo', 'dpo', 'jber') THEN upper(w)
      WHEN regexp_matches(w, '^mc[a-z]{3}') THEN 'Mc' || upper(w[3]) || w[4:]
      ELSE upper(w[1]) || w[2:]
    END), ' '), ''),
    upper(trim("m"."state")))) FILTER (WHERE "m"."state" IS NOT NULL) AS "mailing_places",
  bool_or("m"."state" IS NOT NULL AND upper("m"."state") <> 'AK') AS "mail_outside_alaska"
FROM "m" JOIN "groups" ON "groups"."entity_id" = "m"."entity_id" GROUP BY "groups"."group_id"
),
"owned" AS (
SELECT DISTINCT
  "groups"."group_id" AS "group_id",
  "m"."record_key" AS "parcel_id",
  "m"."str_active" AS "str_active"
FROM "m" JOIN "groups" ON "groups"."entity_id" = "m"."entity_id" WHERE "m"."source" = 'property_parcels'
),
"parcels" AS (
SELECT
  "owned"."group_id" AS "group_id",
  count(*)::INTEGER AS "parcels",
  sum(coalesce("p"."total_living_units", 0))::INTEGER AS "living_units",
  count(*) FILTER (WHERE "owned"."str_active")::INTEGER AS "str_parcels",
  list("p"."parcel_address" ORDER BY "p"."parcel_address")
      FILTER (WHERE "p"."exemption_types_all" ILIKE '%PRIMARY RES%') AS "homeowner_exemption_addresses"
FROM "owned" JOIN "property_parcels" "p" ON "p"."parcel_id" = "owned"."parcel_id" GROUP BY "owned"."group_id"
),
"active_listings" AS (
SELECT
  "l"."listing_id" AS "listing_id",
  "l"."host_id" AS "host_id",
  "l"."registration_parcel_id" AS "registration_parcel_id"
FROM "listings_active_with_registration" "l"
),
"listing_links" AS (
SELECT
  "active_listings"."listing_id" AS "listing_id",
  'host' AS "role",
  "m"."entity_id" AS "entity_id"
FROM "active_listings" JOIN "m"
          ON "m"."source" = 'hosts' AND "m"."record_key" = "active_listings"."host_id"::VARCHAR
UNION ALL
SELECT
  "active_listings"."listing_id" AS "listing_id",
  'owner' AS "role",
  "m"."entity_id" AS "entity_id"
FROM "active_listings" JOIN "m"
          ON "m"."source" = 'property_parcels' AND "m"."record_key" = "active_listings"."registration_parcel_id"
),
"group_listings" AS (
SELECT
  "groups"."group_id" AS "group_id",
  count(DISTINCT "listing_links"."listing_id")
            FILTER (WHERE "listing_links"."role" = 'owner')::INTEGER AS "listings_of_owned_parcels",
  count(DISTINCT "listing_links"."listing_id")
            FILTER (WHERE "listing_links"."role" = 'host')::INTEGER AS "listings_hosted"
FROM "listing_links" JOIN "groups" ON "groups"."entity_id" = "listing_links"."entity_id" GROUP BY "groups"."group_id"
)
SELECT
  "member_lists"."group_id" AS "group_id",
  "member_lists"."entities" AS "entities",
  "member_lists"."entity_names" AS "entity_names",
  "member_lists"."kinds" AS "kinds",
  coalesce("parcels"."parcels", 0) AS "parcels",
  coalesce("parcels"."living_units", 0) AS "living_units",
  coalesce("parcels"."str_parcels", 0) AS "str_parcels",
  coalesce("group_listings"."listings_of_owned_parcels", 0) AS "listings_of_owned_parcels",
  coalesce("group_listings"."listings_hosted", 0) AS "listings_hosted",
  "parcels"."homeowner_exemption_addresses" AS "homeowner_exemption_addresses",
  "mail"."mailing_places" AS "mailing_places",
  coalesce("mail"."mail_outside_alaska", false) AS "mail_outside_alaska"
FROM "member_lists"
          LEFT JOIN "parcels" ON "parcels"."group_id" = "member_lists"."group_id"
          LEFT JOIN "group_listings" ON "group_listings"."group_id" = "member_lists"."group_id"
          LEFT JOIN "mail" ON "mail"."group_id" = "member_lists"."group_id";
--> statement-breakpoint
CREATE OR REPLACE VIEW "entity_link_proposals" AS
WITH "r" AS (
SELECT
  "entity_mentions_resolved"."source" AS "source",
  "entity_mentions_resolved"."record_key" AS "record_key",
  "entity_mentions_resolved"."role" AS "role",
  "entity_mentions_resolved"."name" AS "name",
  "entity_mentions_resolved"."address" AS "address",
  "entity_mentions_resolved"."city" AS "city",
  "entity_mentions_resolved"."state" AS "state",
  "entity_mentions_resolved"."name_key" AS "name_key",
  "entity_mentions_resolved"."address_key" AS "address_key",
  "entity_mentions_resolved"."str_active" AS "str_active",
  "entity_mentions_resolved"."community_council" AS "community_council",
  "entity_mentions_resolved"."parcel_id" AS "parcel_id",
  "entity_mentions_resolved"."entity_ids" AS "entity_ids",
  "entity_mentions_resolved"."conflict_entity_ids" AS "conflict_entity_ids",
  "entity_mentions_resolved"."linked_by" AS "linked_by",
  "entity_mentions_resolved"."status" AS "status"
FROM "entity_mentions_resolved"
),
"u" AS (
SELECT
  "r"."name_key" AS "name_key",
  "r"."address_key" AS "address_key",
  min("r"."name") AS "example_name",
  min("r"."address") AS "example_address",
  list(DISTINCT "r"."source" ORDER BY "r"."source") AS "sources",
  list(DISTINCT "r"."role" ORDER BY "r"."role") AS "roles",
  count(*)::INTEGER AS "mentions",
  count(*) FILTER (WHERE "r"."str_active")::INTEGER AS "str_mentions",
  list(DISTINCT "r"."community_council" ORDER BY "r"."community_council")
        FILTER (WHERE "r"."community_council" IS NOT NULL AND "r"."str_active") AS "str_community_councils",
  trim(regexp_replace(regexp_replace("r"."name_key", '\b(LLC|INC|CORP|CO|LP|LLP|LTD|TRUST|TRUSTEE|TRUSTEES|REVOCABLE|IRREVOCABLE|LIVING|FAMILY|ESTATE|PROPERTIES|PROPERTY|RENTALS|RENTAL|HOLDINGS|INVESTMENTS|GROUP|MANAGEMENT|ALASKA|AK|ANCHORAGE|GIRDWOOD|JR|SR|II|III|[A-Z0-9])\b', ' ', 'g'), '\s+', ' ', 'g')) AS "significant_words",
  count(*) FILTER (WHERE "r"."str_active") * 1000 + count(*) AS "priority"
FROM "r" WHERE "r"."status" = 'unlinked' GROUP BY "r"."name_key", "r"."address_key"
),
"mention_links" AS (
SELECT
  "r"."source" AS "source",
  "r"."record_key" AS "record_key",
  "r"."name_key" AS "name_key",
  "r"."address_key" AS "address_key",
  unnest("r"."entity_ids") AS "entity_id"
FROM "r" WHERE "r"."status" = 'linked'
),
"linked" AS (
SELECT DISTINCT
  "mention_links"."name_key" AS "name_key",
  "mention_links"."address_key" AS "address_key",
  "mention_links"."entity_id" AS "entity_id",
  trim(regexp_replace(regexp_replace("mention_links"."name_key", '\b(LLC|INC|CORP|CO|LP|LLP|LTD|TRUST|TRUSTEE|TRUSTEES|REVOCABLE|IRREVOCABLE|LIVING|FAMILY|ESTATE|PROPERTIES|PROPERTY|RENTALS|RENTAL|HOLDINGS|INVESTMENTS|GROUP|MANAGEMENT|ALASKA|AK|ANCHORAGE|GIRDWOOD|JR|SR|II|III|[A-Z0-9])\b', ' ', 'g'), '\s+', ' ', 'g')) AS "significant_words"
FROM "mention_links"
),
"same_name" AS (
SELECT
  "u"."name_key" AS "name_key",
  "u"."address_key" AS "address_key",
  "linked"."entity_id" AS "entity_id",
  'same_name' AS "rule",
  true AS "shares_word"
FROM "u" JOIN "linked" ON "linked"."name_key" = "u"."name_key" AND "linked"."address_key" <> "u"."address_key"
),
"same_address" AS (
SELECT
  "u"."name_key" AS "name_key",
  "u"."address_key" AS "address_key",
  "linked"."entity_id" AS "entity_id",
  'same_address' AS "rule",
  ("u"."significant_words" <> '' AND "linked"."significant_words" <> '' AND len(list_intersect(string_split("u"."significant_words", ' '), string_split("linked"."significant_words", ' '))) > 0) AS "shares_word"
FROM "u" JOIN "linked" ON "linked"."address_key" = "u"."address_key" AND "linked"."name_key" <> "u"."name_key"
          WHERE "u"."address_key" <> '' AND "u"."address_key" NOT IN (SELECT "curated_mail_drops"."address_key" FROM "curated_mail_drops")
),
"host_listings" AS (
SELECT DISTINCT
  ('AIRBNB HOST ' || "l"."host_id"::VARCHAR) AS "name_key",
  "mention_links"."entity_id" AS "entity_id"
FROM "listings_active_with_registration" "l" JOIN "mention_links"
          ON "mention_links"."source" = 'property_parcels' AND "mention_links"."record_key" = "l"."registration_parcel_id"
),
"host_words" AS (
SELECT DISTINCT
  "r"."name_key" AS "name_key",
  trim(regexp_replace(regexp_replace(nullif(array_to_string(list_sort(list_distinct(string_split(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("r"."name"), '[''’]', '', 'g'), '\d+(\.\d+)?\s*%\s*(EACH\b|EA\b)?', ' ', 'g'), '%.*$', '', 'g'), '\bPMB\s*#?\s*\S+', ' ', 'g'), '\(TOD\)', ' ', 'g'), '[^A-Z0-9& ]', ' ', 'g'), '\bL L C\b|\bLIMITED LIABILITY (COMPANY|CO)\b|\bLTD LIABILITY (COMPANY|CO)\b', 'LLC', 'g'), '\bINCORPORATED\b', 'INC', 'g'), '\bCORPORATION\b', 'CORP', 'g'), '\bCOMPANY\b', 'CO', 'g'), '\b(THE|AND)\b|&', ' ', 'g'), '\s+', ' ', 'g')), ' '))), ' '), ''), '\b(LLC|INC|CORP|CO|LP|LLP|LTD|TRUST|TRUSTEE|TRUSTEES|REVOCABLE|IRREVOCABLE|LIVING|FAMILY|ESTATE|PROPERTIES|PROPERTY|RENTALS|RENTAL|HOLDINGS|INVESTMENTS|GROUP|MANAGEMENT|ALASKA|AK|ANCHORAGE|GIRDWOOD|JR|SR|II|III|[A-Z0-9])\b', ' ', 'g'), '\s+', ' ', 'g')) AS "words"
FROM "r" WHERE "r"."source" = 'hosts'
),
"owner_words" AS (
SELECT
  "linked"."entity_id" AS "entity_id",
  string_agg(DISTINCT "linked"."significant_words", ' ') AS "words"
FROM "linked" GROUP BY "linked"."entity_id"
),
"owner_of_hosted" AS (
SELECT DISTINCT
  "u"."name_key" AS "name_key",
  "u"."address_key" AS "address_key",
  "host_listings"."entity_id" AS "entity_id",
  'owner_of_hosted' AS "rule",
  (coalesce("host_words"."words", '') <> '' AND coalesce("owner_words"."words", '') <> '' AND len(list_intersect(string_split(coalesce("host_words"."words", ''), ' '), string_split(coalesce("owner_words"."words", ''), ' '))) > 0) AS "shares_word"
FROM "u"
          JOIN "host_listings" ON "host_listings"."name_key" = "u"."name_key"
          LEFT JOIN "host_words" ON "host_words"."name_key" = "u"."name_key"
          LEFT JOIN "owner_words" ON "owner_words"."entity_id" = "host_listings"."entity_id"
),
"candidates" AS (
SELECT
  "same_name"."name_key" AS "name_key",
  "same_name"."address_key" AS "address_key",
  "same_name"."entity_id" AS "entity_id",
  "same_name"."rule" AS "rule",
  "same_name"."shares_word" AS "shares_word"
FROM "same_name"
UNION ALL
SELECT
  "same_address"."name_key" AS "name_key",
  "same_address"."address_key" AS "address_key",
  "same_address"."entity_id" AS "entity_id",
  "same_address"."rule" AS "rule",
  "same_address"."shares_word" AS "shares_word"
FROM "same_address"
UNION ALL
SELECT
  "owner_of_hosted"."name_key" AS "name_key",
  "owner_of_hosted"."address_key" AS "address_key",
  "owner_of_hosted"."entity_id" AS "entity_id",
  "owner_of_hosted"."rule" AS "rule",
  "owner_of_hosted"."shares_word" AS "shares_word"
FROM "owner_of_hosted"
),
"rejected" AS (
SELECT
  "d"."name_key" AS "name_key",
  "d"."address_key" AS "address_key",
  "d"."entity_id" AS "entity_id"
FROM "entity_decisions" "d" WHERE "d"."verdict" = 'is_not'
),
"kept" AS (
SELECT
  "candidates"."name_key" AS "name_key",
  "candidates"."address_key" AS "address_key",
  "candidates"."entity_id" AS "entity_id",
  "candidates"."rule" AS "rule",
  "candidates"."shares_word" AS "shares_word"
FROM "candidates" WHERE NOT EXISTS (
            SELECT 1 FROM "rejected"
            WHERE "rejected"."name_key" = "candidates"."name_key" AND "rejected"."entity_id" = "candidates"."entity_id"
              AND ("rejected"."address_key" = "candidates"."address_key" OR "rejected"."address_key" = '')
          )
          QUALIFY row_number() OVER (
            PARTITION BY "candidates"."name_key", "candidates"."address_key", "candidates"."entity_id" ORDER BY "candidates"."shares_word" DESC, "candidates"."rule"
          ) = 1
),
"related_pairs" AS (
SELECT
  "u"."name_key" AS "name_key",
  "u"."address_key" AS "address_key",
  "other"."example_name" AS "example_name",
  "other"."example_address" AS "example_address"
FROM "u" JOIN "u" "other" ON "other"."name_key" = "u"."name_key" AND "other"."address_key" <> "u"."address_key"
UNION
SELECT
  "u"."name_key" AS "name_key",
  "u"."address_key" AS "address_key",
  "other"."example_name" AS "example_name",
  "other"."example_address" AS "example_address"
FROM "u" JOIN "u" "other" ON "other"."address_key" = "u"."address_key" AND "other"."name_key" <> "u"."name_key"
            WHERE "u"."address_key" <> '' AND "u"."address_key" NOT IN (SELECT "curated_mail_drops"."address_key" FROM "curated_mail_drops")
),
"related" AS (
SELECT
  "related_pairs"."name_key" AS "name_key",
  "related_pairs"."address_key" AS "address_key",
  list("related_pairs"."example_name" || ' | ' || coalesce("related_pairs"."example_address", '') ORDER BY "related_pairs"."example_name" || ' | ' || coalesce("related_pairs"."example_address", ''))[1:10] AS "related_keys"
FROM "related_pairs" GROUP BY "related_pairs"."name_key", "related_pairs"."address_key"
)
SELECT
  "u"."name_key" AS "name_key",
  "u"."address_key" AS "address_key",
  "u"."example_name" AS "example_name",
  "u"."example_address" AS "example_address",
  "u"."sources" AS "sources",
  "u"."roles" AS "roles",
  "u"."mentions" AS "mentions",
  "u"."str_mentions" AS "str_mentions",
  "u"."str_community_councils" AS "str_community_councils",
  "u"."priority" AS "priority",
  coalesce("kept"."rule", 'new') AS "rule",
  "kept"."entity_id" AS "entity_id",
  "e"."name" AS "entity_name",
  "e"."kind" AS "entity_kind",
  "kept"."shares_word" AS "shares_word",
  "related"."related_keys" AS "related_keys"
FROM "u"
          LEFT JOIN "kept" ON "kept"."name_key" = "u"."name_key" AND "kept"."address_key" = "u"."address_key"
          LEFT JOIN "curated_entities" "e" ON "e"."entity_id" = "kept"."entity_id"
          LEFT JOIN "related" ON "related"."name_key" = "u"."name_key" AND "related"."address_key" = "u"."address_key";
--> statement-breakpoint
COMMENT ON VIEW "entity_link_proposals" IS 'For each unlinked evidence key, candidate entities and the rule that proposed each, or rule new. Proposals only: nothing is linked until a decision is appended to entities/decisions.csv.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "entity_linkage_stats" AS
SELECT
  "m"."source" AS "source",
  "m"."role" AS "role",
  count(*)::INTEGER AS "mentions",
  count(*) FILTER (WHERE "m"."status" = 'linked')::INTEGER AS "linked",
  count(*) FILTER (WHERE "m"."status" = 'conflict')::INTEGER AS "conflict",
  count(*) FILTER (WHERE "m"."status" = 'not_an_entity')::INTEGER AS "not_an_entity",
  count(*) FILTER (WHERE "m"."status" = 'unlinked')::INTEGER AS "unlinked",
  count(*) FILTER (WHERE "m"."str_active")::INTEGER AS "str_mentions",
  count(*) FILTER (WHERE "m"."str_active" AND "m"."status" = 'linked')::INTEGER AS "str_linked",
  count(*) FILTER (WHERE "m"."str_active" AND "m"."status" = 'unlinked')::INTEGER AS "str_unlinked"
FROM "entity_mentions_resolved" "m" GROUP BY "m"."source", "m"."role";
--> statement-breakpoint
CREATE OR REPLACE VIEW "entity_mail_drop_proposals" AS
SELECT
  "m"."address_key" AS "address_key",
  count(DISTINCT split_part("m"."name_key", ' ', 1))::INTEGER AS "surnames",
  count(*)::INTEGER AS "mentions",
  list(DISTINCT "m"."name" ORDER BY "m"."name")[1:8] AS "example_names"
FROM "entity_mentions" "m"
        WHERE "m"."role" = 'owner' AND "m"."address_key" <> ''
          AND NOT regexp_matches("m"."name_key", '\b(LLC|INC|CORP|CO|LP|LTD|TRUST|ASSOCIATION|ASSN|MUNICIPALITY|STATE|UNITED STATES)\b')
          AND "m"."address_key" NOT IN (SELECT "curated_mail_drops"."address_key" FROM "curated_mail_drops")
        GROUP BY "m"."address_key"
        HAVING count(DISTINCT split_part("m"."name_key", ' ', 1)) >= 8;
--> statement-breakpoint
CREATE OR REPLACE VIEW "entity_unlinked_keys" AS
SELECT
  "m"."name_key" AS "name_key",
  "m"."address_key" AS "address_key",
  min("m"."name") AS "example_name",
  min("m"."address") AS "example_address",
  list(DISTINCT "m"."source" ORDER BY "m"."source") AS "sources",
  list(DISTINCT "m"."role" ORDER BY "m"."role") AS "roles",
  count(*)::INTEGER AS "mentions",
  count(*) FILTER (WHERE "m"."str_active")::INTEGER AS "str_mentions",
  list(DISTINCT "m"."community_council" ORDER BY "m"."community_council")
        FILTER (WHERE "m"."community_council" IS NOT NULL AND "m"."str_active") AS "str_community_councils",
  trim(regexp_replace(regexp_replace("m"."name_key", '\b(LLC|INC|CORP|CO|LP|LLP|LTD|TRUST|TRUSTEE|TRUSTEES|REVOCABLE|IRREVOCABLE|LIVING|FAMILY|ESTATE|PROPERTIES|PROPERTY|RENTALS|RENTAL|HOLDINGS|INVESTMENTS|GROUP|MANAGEMENT|ALASKA|AK|ANCHORAGE|GIRDWOOD|JR|SR|II|III|[A-Z0-9])\b', ' ', 'g'), '\s+', ' ', 'g')) AS "significant_words",
  count(*) FILTER (WHERE "m"."str_active") * 1000 + count(*) AS "priority"
FROM "entity_mentions_resolved" "m" WHERE "m"."status" = 'unlinked' GROUP BY "m"."name_key", "m"."address_key";
--> statement-breakpoint
CREATE OR REPLACE VIEW "entity_voters" AS
WITH "decided" AS (
SELECT
  "e"."name_key" AS "name_key",
  "e"."address_key" AS "address_key",
  "e"."entity_id" AS "entity_id"
FROM "entity_decisions" "e" WHERE "e"."verdict" = 'is' AND "e"."address_key" <> ''
),
"keyed" AS (
SELECT
  "v"."voter_id" AS "voter_id",
  "v"."un" AS "un",
  "v"."party" AS "party",
  "v"."district_precinct" AS "district_precinct",
  "v"."last_name" AS "last_name",
  "v"."first_name" AS "first_name",
  "v"."middle_name" AS "middle_name",
  "v"."suffix_name" AS "suffix_name",
  "v"."registration_date" AS "registration_date",
  "v"."original_registration_date" AS "original_registration_date",
  "v"."district_date" AS "district_date",
  "v"."residence_address" AS "residence_address",
  "v"."residence_city" AS "residence_city",
  "v"."residence_zip" AS "residence_zip",
  "v"."mailing_address1" AS "mailing_address1",
  "v"."mailing_address2" AS "mailing_address2",
  "v"."mailing_address3" AS "mailing_address3",
  "v"."mailing_city" AS "mailing_city",
  "v"."mailing_state" AS "mailing_state",
  "v"."mailing_zip" AS "mailing_zip",
  "v"."mailing_country" AS "mailing_country",
  "v"."gender" AS "gender",
  "v"."vote_history" AS "vote_history",
  "v"."list_date" AS "list_date",
  nullif(array_to_string(list_sort(list_distinct(string_split(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper(concat_ws(' ', "v"."first_name", "v"."middle_name", "v"."last_name", "v"."suffix_name")), '[''’]', '', 'g'), '\d+(\.\d+)?\s*%\s*(EACH\b|EA\b)?', ' ', 'g'), '%.*$', '', 'g'), '\bPMB\s*#?\s*\S+', ' ', 'g'), '\(TOD\)', ' ', 'g'), '[^A-Z0-9& ]', ' ', 'g'), '\bL L C\b|\bLIMITED LIABILITY (COMPANY|CO)\b|\bLTD LIABILITY (COMPANY|CO)\b', 'LLC', 'g'), '\bINCORPORATED\b', 'INC', 'g'), '\bCORPORATION\b', 'CORP', 'g'), '\bCOMPANY\b', 'CO', 'g'), '\b(THE|AND)\b|&', ' ', 'g'), '\s+', ' ', 'g')), ' '))), ' '), '') AS "name_key",
  CASE WHEN upper("v"."residence_address") = 'PRIVATE' OR nullif(trim("v"."residence_address"), '') IS NULL
    THEN CASE WHEN nullif(trim("v"."mailing_address1"), '') IS NULL THEN ''
    ELSE trim(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("v"."mailing_address1"), '[.,#]', ' ', 'g'), '\bP\s*O\s*BOX\b|\bPOST OFFICE BOX\b', 'PO BOX', 'g'), '\bAVENUE\b', 'AVE', 'g'), '\bSTREET\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bCIRCLE\b', 'CIR', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bLANE\b', 'LN', 'g'), '\bCOURT\b', 'CT', 'g'), '\bPLACE\b', 'PL', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\bTERRACE\b', 'TER', 'g'), '\bNORTHEAST\b', 'NE', 'g'), '\bNORTHWEST\b', 'NW', 'g'), '\bSOUTHEAST\b', 'SE', 'g'), '\bSOUTHWEST\b', 'SW', 'g'), '\bNORTH\b', 'N', 'g'), '\bSOUTH\b', 'S', 'g'), '\bEAST\b', 'E', 'g'), '\bWEST\b', 'W', 'g'), '\b(SUITE|STE|UNIT|APT|APARTMENT|NO)\b', ' ', 'g'), '\s+', ' ', 'g')) || ' ' || coalesce(left(regexp_replace("v"."mailing_zip", '[^0-9]', '', 'g'), 5), '') || coalesce(' PMB ' || NULL, '')) END
    ELSE CASE WHEN nullif(trim(regexp_replace(regexp_replace(upper("v"."residence_address"), '\bLP\b', 'LOOP', 'g'), '\bWY\b', 'WAY', 'g')), '') IS NULL THEN ''
    ELSE trim(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper(regexp_replace(regexp_replace(upper("v"."residence_address"), '\bLP\b', 'LOOP', 'g'), '\bWY\b', 'WAY', 'g')), '[.,#]', ' ', 'g'), '\bP\s*O\s*BOX\b|\bPOST OFFICE BOX\b', 'PO BOX', 'g'), '\bAVENUE\b', 'AVE', 'g'), '\bSTREET\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bCIRCLE\b', 'CIR', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bLANE\b', 'LN', 'g'), '\bCOURT\b', 'CT', 'g'), '\bPLACE\b', 'PL', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\bTERRACE\b', 'TER', 'g'), '\bNORTHEAST\b', 'NE', 'g'), '\bNORTHWEST\b', 'NW', 'g'), '\bSOUTHEAST\b', 'SE', 'g'), '\bSOUTHWEST\b', 'SW', 'g'), '\bNORTH\b', 'N', 'g'), '\bSOUTH\b', 'S', 'g'), '\bEAST\b', 'E', 'g'), '\bWEST\b', 'W', 'g'), '\b(SUITE|STE|UNIT|APT|APARTMENT|NO)\b', ' ', 'g'), '\s+', ' ', 'g')) || ' ' || coalesce(left(regexp_replace("v"."residence_zip", '[^0-9]', '', 'g'), 5), '') || coalesce(' PMB ' || NULL, '')) END END AS "address_key"
FROM "state_voters" "v" WHERE string_split(trim(regexp_replace(regexp_replace(upper(coalesce("v"."last_name", '')), '[''’]', '', 'g'), '[^A-Z0-9]+', ' ', 'g')), ' ')[1] IN (SELECT DISTINCT unnest(string_split("decided"."name_key", ' ')) FROM "decided")
)
SELECT
  "decided"."entity_id" AS "entity_id",
  "keyed"."voter_id" AS "voter_id",
  concat_ws(' ', "keyed"."first_name", "keyed"."middle_name", "keyed"."last_name", "keyed"."suffix_name") AS "voter_name",
  "keyed"."name_key" AS "name_key",
  "keyed"."address_key" AS "address_key",
  upper("keyed"."residence_address") = 'PRIVATE' AS "residence_private",
  nullif("keyed"."residence_address", 'PRIVATE') AS "residence_address",
  "keyed"."residence_city" AS "residence_city",
  "keyed"."residence_zip" AS "residence_zip",
  concat_ws(', ', "keyed"."mailing_address1", "keyed"."mailing_address2", "keyed"."mailing_address3", "keyed"."mailing_city",
    concat_ws(' ', "keyed"."mailing_state", "keyed"."mailing_zip"), "keyed"."mailing_country") AS "mailing_address",
  "keyed"."registration_date" AS "registration_date",
  "keyed"."list_date" AS "list_date"
FROM "keyed" JOIN "decided" ON "decided"."name_key" = "keyed"."name_key" AND "decided"."address_key" = "keyed"."address_key"
          QUALIFY count(*) OVER (PARTITION BY "keyed"."voter_id") = 1;
--> statement-breakpoint
COMMENT ON VIEW "entity_voters" IS 'Voters in state_voters linked to a person entity by a decision about their name and residence (or mailing address where the residence is PRIVATE): where the person lives.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "entity_voter_proposals" AS
WITH "persons" AS (
SELECT
  "c"."entity_id" AS "entity_id",
  "c"."name" AS "name",
  string_split(trim(regexp_replace(regexp_replace(upper(coalesce("c"."name", '')), '[''’]', '', 'g'), '[^A-Z0-9]+', ' ', 'g')), ' ') AS "words"
FROM "curated_entities" "c" WHERE "c"."kind" = 'person'
          AND "c"."entity_id" NOT IN (SELECT "entity_voters"."entity_id" FROM "entity_voters")
),
"person_words" AS (
SELECT DISTINCT
  "persons"."entity_id" AS "entity_id",
  unnest("persons"."words") AS "word"
FROM "persons"
),
"voters" AS (
SELECT
  "s"."voter_id" AS "voter_id",
  "s"."un" AS "un",
  "s"."party" AS "party",
  "s"."district_precinct" AS "district_precinct",
  "s"."last_name" AS "last_name",
  "s"."first_name" AS "first_name",
  "s"."middle_name" AS "middle_name",
  "s"."suffix_name" AS "suffix_name",
  "s"."registration_date" AS "registration_date",
  "s"."original_registration_date" AS "original_registration_date",
  "s"."district_date" AS "district_date",
  "s"."residence_address" AS "residence_address",
  "s"."residence_city" AS "residence_city",
  "s"."residence_zip" AS "residence_zip",
  "s"."mailing_address1" AS "mailing_address1",
  "s"."mailing_address2" AS "mailing_address2",
  "s"."mailing_address3" AS "mailing_address3",
  "s"."mailing_city" AS "mailing_city",
  "s"."mailing_state" AS "mailing_state",
  "s"."mailing_zip" AS "mailing_zip",
  "s"."mailing_country" AS "mailing_country",
  "s"."gender" AS "gender",
  "s"."vote_history" AS "vote_history",
  "s"."list_date" AS "list_date",
  string_split(trim(regexp_replace(regexp_replace(upper(coalesce("s"."last_name", '')), '[''’]', '', 'g'), '[^A-Z0-9]+', ' ', 'g')), ' ') AS "last_words",
  string_split(trim(regexp_replace(regexp_replace(upper(coalesce("s"."first_name", '')), '[''’]', '', 'g'), '[^A-Z0-9]+', ' ', 'g')), ' ') AS "first_words",
  string_split(trim(regexp_replace(regexp_replace(upper(coalesce("s"."middle_name", '')), '[''’]', '', 'g'), '[^A-Z0-9]+', ' ', 'g')), ' ') AS "middle_words"
FROM "state_voters" "s"
),
"matched" AS (
SELECT
  "persons"."entity_id" AS "entity_id",
  "persons"."name" AS "entity_name",
  "persons"."words" AS "words",
  "voters"."voter_id" AS "voter_id",
  "voters"."un" AS "un",
  "voters"."party" AS "party",
  "voters"."district_precinct" AS "district_precinct",
  "voters"."last_name" AS "last_name",
  "voters"."first_name" AS "first_name",
  "voters"."middle_name" AS "middle_name",
  "voters"."suffix_name" AS "suffix_name",
  "voters"."registration_date" AS "registration_date",
  "voters"."original_registration_date" AS "original_registration_date",
  "voters"."district_date" AS "district_date",
  "voters"."residence_address" AS "residence_address",
  "voters"."residence_city" AS "residence_city",
  "voters"."residence_zip" AS "residence_zip",
  "voters"."mailing_address1" AS "mailing_address1",
  "voters"."mailing_address2" AS "mailing_address2",
  "voters"."mailing_address3" AS "mailing_address3",
  "voters"."mailing_city" AS "mailing_city",
  "voters"."mailing_state" AS "mailing_state",
  "voters"."mailing_zip" AS "mailing_zip",
  "voters"."mailing_country" AS "mailing_country",
  "voters"."gender" AS "gender",
  "voters"."vote_history" AS "vote_history",
  "voters"."list_date" AS "list_date",
  "voters"."last_words" AS "last_words",
  "voters"."first_words" AS "first_words",
  "voters"."middle_words" AS "middle_words"
FROM "person_words"
          JOIN "voters" ON "voters"."last_words"[1] = "person_words"."word"
          JOIN "persons" ON "persons"."entity_id" = "person_words"."entity_id"
          WHERE "voters"."first_words"[1] <> '' AND list_has_all("persons"."words", "voters"."first_words")
            AND list_has_all(
              list_filter("persons"."words", lambda x: NOT list_contains("voters"."first_words", x)), "voters"."last_words"
            )
),
"keyed" AS (
SELECT
  "matched"."entity_id" AS "entity_id",
  "matched"."entity_name" AS "entity_name",
  "matched"."words" AS "words",
  "matched"."voter_id" AS "voter_id",
  "matched"."un" AS "un",
  "matched"."party" AS "party",
  "matched"."district_precinct" AS "district_precinct",
  "matched"."last_name" AS "last_name",
  "matched"."first_name" AS "first_name",
  "matched"."middle_name" AS "middle_name",
  "matched"."suffix_name" AS "suffix_name",
  "matched"."registration_date" AS "registration_date",
  "matched"."original_registration_date" AS "original_registration_date",
  "matched"."district_date" AS "district_date",
  "matched"."residence_address" AS "residence_address",
  "matched"."residence_city" AS "residence_city",
  "matched"."residence_zip" AS "residence_zip",
  "matched"."mailing_address1" AS "mailing_address1",
  "matched"."mailing_address2" AS "mailing_address2",
  "matched"."mailing_address3" AS "mailing_address3",
  "matched"."mailing_city" AS "mailing_city",
  "matched"."mailing_state" AS "mailing_state",
  "matched"."mailing_zip" AS "mailing_zip",
  "matched"."mailing_country" AS "mailing_country",
  "matched"."gender" AS "gender",
  "matched"."vote_history" AS "vote_history",
  "matched"."list_date" AS "list_date",
  "matched"."last_words" AS "last_words",
  "matched"."first_words" AS "first_words",
  "matched"."middle_words" AS "middle_words",
  nullif(array_to_string(list_sort(list_distinct(string_split(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper(concat_ws(' ', "matched"."first_name", "matched"."middle_name", "matched"."last_name", "matched"."suffix_name")), '[''’]', '', 'g'), '\d+(\.\d+)?\s*%\s*(EACH\b|EA\b)?', ' ', 'g'), '%.*$', '', 'g'), '\bPMB\s*#?\s*\S+', ' ', 'g'), '\(TOD\)', ' ', 'g'), '[^A-Z0-9& ]', ' ', 'g'), '\bL L C\b|\bLIMITED LIABILITY (COMPANY|CO)\b|\bLTD LIABILITY (COMPANY|CO)\b', 'LLC', 'g'), '\bINCORPORATED\b', 'INC', 'g'), '\bCORPORATION\b', 'CORP', 'g'), '\bCOMPANY\b', 'CO', 'g'), '\b(THE|AND)\b|&', ' ', 'g'), '\s+', ' ', 'g')), ' '))), ' '), '') AS "name_key",
  CASE WHEN upper("matched"."residence_address") = 'PRIVATE' OR nullif(trim("matched"."residence_address"), '') IS NULL
    THEN CASE WHEN nullif(trim("matched"."mailing_address1"), '') IS NULL THEN ''
    ELSE trim(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("matched"."mailing_address1"), '[.,#]', ' ', 'g'), '\bP\s*O\s*BOX\b|\bPOST OFFICE BOX\b', 'PO BOX', 'g'), '\bAVENUE\b', 'AVE', 'g'), '\bSTREET\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bCIRCLE\b', 'CIR', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bLANE\b', 'LN', 'g'), '\bCOURT\b', 'CT', 'g'), '\bPLACE\b', 'PL', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\bTERRACE\b', 'TER', 'g'), '\bNORTHEAST\b', 'NE', 'g'), '\bNORTHWEST\b', 'NW', 'g'), '\bSOUTHEAST\b', 'SE', 'g'), '\bSOUTHWEST\b', 'SW', 'g'), '\bNORTH\b', 'N', 'g'), '\bSOUTH\b', 'S', 'g'), '\bEAST\b', 'E', 'g'), '\bWEST\b', 'W', 'g'), '\b(SUITE|STE|UNIT|APT|APARTMENT|NO)\b', ' ', 'g'), '\s+', ' ', 'g')) || ' ' || coalesce(left(regexp_replace("matched"."mailing_zip", '[^0-9]', '', 'g'), 5), '') || coalesce(' PMB ' || NULL, '')) END
    ELSE CASE WHEN nullif(trim(regexp_replace(regexp_replace(upper("matched"."residence_address"), '\bLP\b', 'LOOP', 'g'), '\bWY\b', 'WAY', 'g')), '') IS NULL THEN ''
    ELSE trim(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper(regexp_replace(regexp_replace(upper("matched"."residence_address"), '\bLP\b', 'LOOP', 'g'), '\bWY\b', 'WAY', 'g')), '[.,#]', ' ', 'g'), '\bP\s*O\s*BOX\b|\bPOST OFFICE BOX\b', 'PO BOX', 'g'), '\bAVENUE\b', 'AVE', 'g'), '\bSTREET\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bCIRCLE\b', 'CIR', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bLANE\b', 'LN', 'g'), '\bCOURT\b', 'CT', 'g'), '\bPLACE\b', 'PL', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\bTERRACE\b', 'TER', 'g'), '\bNORTHEAST\b', 'NE', 'g'), '\bNORTHWEST\b', 'NW', 'g'), '\bSOUTHEAST\b', 'SE', 'g'), '\bSOUTHWEST\b', 'SW', 'g'), '\bNORTH\b', 'N', 'g'), '\bSOUTH\b', 'S', 'g'), '\bEAST\b', 'E', 'g'), '\bWEST\b', 'W', 'g'), '\b(SUITE|STE|UNIT|APT|APARTMENT|NO)\b', ' ', 'g'), '\s+', ' ', 'g')) || ' ' || coalesce(left(regexp_replace("matched"."residence_zip", '[^0-9]', '', 'g'), 5), '') || coalesce(' PMB ' || NULL, '')) END END AS "address_key",
  CASE WHEN upper("matched"."residence_address") = 'PRIVATE' THEN NULL
            ELSE CASE WHEN nullif(trim(regexp_replace(regexp_replace(upper("matched"."residence_address"), '\bLP\b', 'LOOP', 'g'), '\bWY\b', 'WAY', 'g')), '') IS NULL THEN ''
    ELSE trim(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper(regexp_replace(regexp_replace(upper("matched"."residence_address"), '\bLP\b', 'LOOP', 'g'), '\bWY\b', 'WAY', 'g')), '[.,#]', ' ', 'g'), '\bP\s*O\s*BOX\b|\bPOST OFFICE BOX\b', 'PO BOX', 'g'), '\bAVENUE\b', 'AVE', 'g'), '\bSTREET\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bCIRCLE\b', 'CIR', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bLANE\b', 'LN', 'g'), '\bCOURT\b', 'CT', 'g'), '\bPLACE\b', 'PL', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\bTERRACE\b', 'TER', 'g'), '\bNORTHEAST\b', 'NE', 'g'), '\bNORTHWEST\b', 'NW', 'g'), '\bSOUTHEAST\b', 'SE', 'g'), '\bSOUTHWEST\b', 'SW', 'g'), '\bNORTH\b', 'N', 'g'), '\bSOUTH\b', 'S', 'g'), '\bEAST\b', 'E', 'g'), '\bWEST\b', 'W', 'g'), '\b(SUITE|STE|UNIT|APT|APARTMENT|NO)\b', ' ', 'g'), '\s+', ' ', 'g')) || ' ' || coalesce(left(regexp_replace("matched"."residence_zip", '[^0-9]', '', 'g'), 5), '') || coalesce(' PMB ' || NULL, '')) END END AS "residence_key",
  CASE WHEN nullif(trim("matched"."mailing_address1"), '') IS NULL THEN ''
    ELSE trim(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("matched"."mailing_address1"), '[.,#]', ' ', 'g'), '\bP\s*O\s*BOX\b|\bPOST OFFICE BOX\b', 'PO BOX', 'g'), '\bAVENUE\b', 'AVE', 'g'), '\bSTREET\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bCIRCLE\b', 'CIR', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bLANE\b', 'LN', 'g'), '\bCOURT\b', 'CT', 'g'), '\bPLACE\b', 'PL', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\bTERRACE\b', 'TER', 'g'), '\bNORTHEAST\b', 'NE', 'g'), '\bNORTHWEST\b', 'NW', 'g'), '\bSOUTHEAST\b', 'SE', 'g'), '\bSOUTHWEST\b', 'SW', 'g'), '\bNORTH\b', 'N', 'g'), '\bSOUTH\b', 'S', 'g'), '\bEAST\b', 'E', 'g'), '\bWEST\b', 'W', 'g'), '\b(SUITE|STE|UNIT|APT|APARTMENT|NO)\b', ' ', 'g'), '\s+', ' ', 'g')) || ' ' || coalesce(left(regexp_replace("matched"."mailing_zip", '[^0-9]', '', 'g'), 5), '') || coalesce(' PMB ' || NULL, '')) END AS "mailing_key",
  CASE
            WHEN upper("matched"."residence_address") = 'PRIVATE' OR NOT starts_with(coalesce("matched"."residence_zip", ''), '995') THEN NULL
            ELSE CASE WHEN nullif(trim(regexp_replace(regexp_replace(upper("matched"."residence_address"), '\bLP\b', 'LOOP', 'g'), '\bWY\b', 'WAY', 'g')), '') IS NULL THEN ''
    ELSE trim(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper(regexp_replace(regexp_replace(upper("matched"."residence_address"), '\bLP\b', 'LOOP', 'g'), '\bWY\b', 'WAY', 'g')), '[.,#]', ' ', 'g'), '\bP\s*O\s*BOX\b|\bPOST OFFICE BOX\b', 'PO BOX', 'g'), '\bAVENUE\b', 'AVE', 'g'), '\bSTREET\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bCIRCLE\b', 'CIR', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bLANE\b', 'LN', 'g'), '\bCOURT\b', 'CT', 'g'), '\bPLACE\b', 'PL', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\bTERRACE\b', 'TER', 'g'), '\bNORTHEAST\b', 'NE', 'g'), '\bNORTHWEST\b', 'NW', 'g'), '\bSOUTHEAST\b', 'SE', 'g'), '\bSOUTHWEST\b', 'SW', 'g'), '\bNORTH\b', 'N', 'g'), '\bSOUTH\b', 'S', 'g'), '\bEAST\b', 'E', 'g'), '\bWEST\b', 'W', 'g'), '\b(SUITE|STE|UNIT|APT|APARTMENT|NO)\b', ' ', 'g'), '\s+', ' ', 'g')) || ' ' || coalesce(left(regexp_replace(NULL, '[^0-9]', '', 'g'), 5), '') || coalesce(' PMB ' || NULL, '')) END END AS "residence_street_key",
  list_filter("matched"."words", lambda x: NOT list_contains("matched"."first_words", x)
            AND NOT list_contains("matched"."last_words", x) AND x NOT IN ('JR', 'SR', 'II', 'III', 'IV')) AS "middle_words_of_entity"
FROM "matched"
),
"links" AS (
SELECT
  "entity_mention_links"."source" AS "source",
  "entity_mention_links"."record_key" AS "record_key",
  "entity_mention_links"."role" AS "role",
  "entity_mention_links"."name" AS "name",
  "entity_mention_links"."address" AS "address",
  "entity_mention_links"."city" AS "city",
  "entity_mention_links"."state" AS "state",
  "entity_mention_links"."name_key" AS "name_key",
  "entity_mention_links"."address_key" AS "address_key",
  "entity_mention_links"."str_active" AS "str_active",
  "entity_mention_links"."community_council" AS "community_council",
  "entity_mention_links"."parcel_id" AS "parcel_id",
  "entity_mention_links"."linked_by" AS "linked_by",
  "entity_mention_links"."entity_id" AS "entity_id",
  "entity_mention_links"."entities_named" AS "entities_named"
FROM "entity_mention_links"
),
"mail" AS (
SELECT DISTINCT
  "links"."entity_id" AS "entity_id",
  "links"."address_key" AS "address_key"
FROM "links" WHERE "links"."address_key" <> '' AND "links"."address_key" NOT IN (SELECT "curated_mail_drops"."address_key" FROM "curated_mail_drops")
),
"owned" AS (
SELECT DISTINCT
  "links"."entity_id" AS "entity_id",
  CASE WHEN nullif(trim("p"."parcel_address"), '') IS NULL THEN ''
    ELSE trim(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("p"."parcel_address"), '[.,#]', ' ', 'g'), '\bP\s*O\s*BOX\b|\bPOST OFFICE BOX\b', 'PO BOX', 'g'), '\bAVENUE\b', 'AVE', 'g'), '\bSTREET\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bCIRCLE\b', 'CIR', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bLANE\b', 'LN', 'g'), '\bCOURT\b', 'CT', 'g'), '\bPLACE\b', 'PL', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\bTERRACE\b', 'TER', 'g'), '\bNORTHEAST\b', 'NE', 'g'), '\bNORTHWEST\b', 'NW', 'g'), '\bSOUTHEAST\b', 'SE', 'g'), '\bSOUTHWEST\b', 'SW', 'g'), '\bNORTH\b', 'N', 'g'), '\bSOUTH\b', 'S', 'g'), '\bEAST\b', 'E', 'g'), '\bWEST\b', 'W', 'g'), '\b(SUITE|STE|UNIT|APT|APARTMENT|NO)\b', ' ', 'g'), '\s+', ' ', 'g')) || ' ' || coalesce(left(regexp_replace(NULL, '[^0-9]', '', 'g'), 5), '') || coalesce(' PMB ' || NULL, '')) END AS "street_key"
FROM "links" JOIN "property_parcels" "p" ON "p"."parcel_id" = "links"."record_key"
          WHERE "links"."source" = 'property_parcels' AND "p"."parcel_address" IS NOT NULL
),
"with_evidence" AS (
SELECT
  "keyed"."entity_id" AS "entity_id",
  "keyed"."entity_name" AS "entity_name",
  "keyed"."words" AS "words",
  "keyed"."voter_id" AS "voter_id",
  "keyed"."un" AS "un",
  "keyed"."party" AS "party",
  "keyed"."district_precinct" AS "district_precinct",
  "keyed"."last_name" AS "last_name",
  "keyed"."first_name" AS "first_name",
  "keyed"."middle_name" AS "middle_name",
  "keyed"."suffix_name" AS "suffix_name",
  "keyed"."registration_date" AS "registration_date",
  "keyed"."original_registration_date" AS "original_registration_date",
  "keyed"."district_date" AS "district_date",
  "keyed"."residence_address" AS "residence_address",
  "keyed"."residence_city" AS "residence_city",
  "keyed"."residence_zip" AS "residence_zip",
  "keyed"."mailing_address1" AS "mailing_address1",
  "keyed"."mailing_address2" AS "mailing_address2",
  "keyed"."mailing_address3" AS "mailing_address3",
  "keyed"."mailing_city" AS "mailing_city",
  "keyed"."mailing_state" AS "mailing_state",
  "keyed"."mailing_zip" AS "mailing_zip",
  "keyed"."mailing_country" AS "mailing_country",
  "keyed"."gender" AS "gender",
  "keyed"."vote_history" AS "vote_history",
  "keyed"."list_date" AS "list_date",
  "keyed"."last_words" AS "last_words",
  "keyed"."first_words" AS "first_words",
  "keyed"."middle_words" AS "middle_words",
  "keyed"."name_key" AS "name_key",
  "keyed"."address_key" AS "address_key",
  "keyed"."residence_key" AS "residence_key",
  "keyed"."mailing_key" AS "mailing_key",
  "keyed"."residence_street_key" AS "residence_street_key",
  "keyed"."middle_words_of_entity" AS "middle_words_of_entity",
  list_filter([
            CASE WHEN EXISTS (SELECT 1 FROM "mail" WHERE "mail"."entity_id" = "keyed"."entity_id" AND "mail"."address_key" = "keyed"."residence_key") THEN 'residence_is_mailing' END,
            CASE WHEN EXISTS (SELECT 1 FROM "mail" WHERE "mail"."entity_id" = "keyed"."entity_id" AND "mail"."address_key" = "keyed"."mailing_key") THEN 'mailing_is_mailing' END,
            CASE WHEN EXISTS (
              SELECT 1 FROM "owned" WHERE "owned"."entity_id" = "keyed"."entity_id"
                AND ("owned"."street_key" = "keyed"."residence_street_key"
                  OR starts_with("keyed"."residence_street_key", "owned"."street_key" || ' '))
            ) THEN 'owns_residence' END
          ], lambda x: x IS NOT NULL) AS "evidence"
FROM "keyed"
),
"other_decisions" AS (
SELECT
  "decision"."name_key" AS "name_key",
  "decision"."address_key" AS "address_key",
  "decision"."entity_id" AS "entity_id",
  "decision"."verdict" AS "verdict"
FROM "entity_decisions" "decision" WHERE "decision"."address_key" <> ''
)
SELECT
  "with_evidence"."entity_id" AS "entity_id",
  "with_evidence"."entity_name" AS "entity_name",
  "with_evidence"."voter_id" AS "voter_id",
  concat_ws(' ', "with_evidence"."first_name", "with_evidence"."middle_name", "with_evidence"."last_name", "with_evidence"."suffix_name") AS "voter_name",
  "with_evidence"."name_key" AS "name_key",
  "with_evidence"."address_key" AS "address_key",
  "with_evidence"."evidence" AS "evidence",
  CASE
            WHEN "with_evidence"."middle_name" IS NULL OR len("with_evidence"."middle_words_of_entity") = 0 THEN NULL
            ELSE len(list_filter("with_evidence"."middle_words_of_entity", lambda x: list_contains("with_evidence"."middle_words", x)
              OR (len(x) = 1 AND x = left("with_evidence"."middle_words"[1], 1))
              OR (len("with_evidence"."middle_words"[1]) = 1 AND left(x, 1) = "with_evidence"."middle_words"[1]))) > 0
          END AS "middle_name_agrees",
  count(*) OVER (PARTITION BY "with_evidence"."entity_id")::INTEGER AS "name_matches",
  nullif("with_evidence"."residence_address", 'PRIVATE') AS "residence_address",
  "with_evidence"."residence_city" AS "residence_city",
  "with_evidence"."residence_zip" AS "residence_zip",
  concat_ws(', ', "with_evidence"."mailing_address1", "with_evidence"."mailing_address2", "with_evidence"."mailing_address3", "with_evidence"."mailing_city",
    concat_ws(' ', "with_evidence"."mailing_state", "with_evidence"."mailing_zip"), "with_evidence"."mailing_country") AS "mailing_address",
  "with_evidence"."registration_date" AS "registration_date"
FROM "with_evidence" WHERE NOT EXISTS (
          SELECT 1 FROM "other_decisions"
          WHERE "other_decisions"."name_key" = "with_evidence"."name_key" AND "other_decisions"."address_key" = "with_evidence"."address_key"
            AND (("other_decisions"."entity_id" = "with_evidence"."entity_id" AND "other_decisions"."verdict" = 'is_not')
              OR ("other_decisions"."entity_id" <> "with_evidence"."entity_id" AND "other_decisions"."verdict" = 'is'))
        );
--> statement-breakpoint
COMMENT ON VIEW "entity_voter_proposals" IS 'For each person entity with no linked voter, voters whose first name and surname are words of its name, with the evidence beyond the name: its mailing addresses, its parcels.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "listings_active_with_entities" AS
WITH "ids" AS (
SELECT
  "m"."source" AS "source",
  "m"."record_key" AS "record_key",
  "m"."entity_ids" AS "entity_ids"
FROM "entity_mentions_resolved" "m"
          WHERE "m"."source" IN ('hosts', 'registrations', 'property_parcels') AND "m"."status" = 'linked'
)
SELECT
  "l"."listing_id" AS "listing_id",
  "l"."name" AS "name",
  "l"."listing_type" AS "listing_type",
  "l"."host_id" AS "host_id",
  "l"."registration_id" AS "registration_id",
  "l"."registration_parcel_id" AS "parcel_id",
  "l"."registration_community_council" AS "community_council",
  coalesce("h"."entity_ids", []) AS "host_entity_ids",
  coalesce("r"."entity_ids", []) AS "registrant_entity_ids",
  coalesce("o"."entity_ids", []) AS "owner_entity_ids"
FROM "listings_active_with_registration" "l"
          LEFT JOIN "ids" "h" ON "h"."source" = 'hosts' AND "h"."record_key" = "l"."host_id"::VARCHAR
          LEFT JOIN "ids" "r" ON "r"."source" = 'registrations' AND "r"."record_key" = "l"."registration_id"
          LEFT JOIN "ids" "o" ON "o"."source" = 'property_parcels' AND "o"."record_key" = "l"."registration_parcel_id";
--> statement-breakpoint
COMMENT ON VIEW "listings_active_with_entities" IS 'Active listings with the entities of their host, of the registrant of the registration they show, and of the owners of record of that registration''s parcel, as lists, empty where a mention is not linked.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "dwelling_decisions" AS
SELECT
  "d"."seq" AS "seq",
  "d"."decided_on" AS "decided_on",
  "d"."decided_by" AS "decided_by",
  "d"."source" AS "source",
  "d"."source_id" AS "source_id",
  "d"."verdict" AS "verdict",
  "d"."dwelling_id" AS "dwelling_id",
  "d"."room" AS "room",
  "d"."note" AS "note"
FROM "curated_dwelling_decisions" "d" QUALIFY row_number() OVER (
        PARTITION BY "d"."source", "d"."source_id", "d"."dwelling_id" ORDER BY "d"."seq" DESC
      ) = 1;
--> statement-breakpoint
COMMENT ON VIEW "dwelling_decisions" IS 'The latest decision in dwellings/decisions.csv for each record and dwelling.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "dwelling_merge_targets" AS
WITH RECURSIVE "latest" AS (
SELECT
  "m"."dwelling_id" AS "dwelling_id",
  "m"."merged_into" AS "merged_into"
FROM "curated_dwelling_merges" "m" QUALIFY row_number() OVER (PARTITION BY "m"."dwelling_id" ORDER BY "m"."seq" DESC) = 1
),
"active" AS (
SELECT
  "latest"."dwelling_id" AS "dwelling_id",
  "latest"."merged_into" AS "merged_into"
FROM "latest" WHERE "latest"."merged_into" <> "latest"."dwelling_id"
),
"chain" AS (
SELECT
  "active"."dwelling_id" AS "dwelling_id",
  "active"."merged_into" AS "target",
  1 AS "depth"
FROM "active"
UNION ALL
SELECT
  "chain"."dwelling_id" AS "dwelling_id",
  "active"."merged_into" AS "target",
  "chain"."depth" + 1 AS "depth"
FROM "chain" JOIN "active" ON "active"."dwelling_id" = "chain"."target" WHERE "chain"."depth" < 20
)
SELECT
  "chain"."dwelling_id" AS "dwelling_id",
  arg_max("chain"."target", "chain"."depth") AS "merged_into"
FROM "chain" GROUP BY "chain"."dwelling_id";
--> statement-breakpoint
COMMENT ON VIEW "dwelling_merge_targets" IS 'Each merged dwelling and the dwelling it resolves to, through chains of merges.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "dwelling_members" AS
WITH "decided" AS (
SELECT
  "dwelling_decisions"."seq" AS "seq",
  "dwelling_decisions"."decided_on" AS "decided_on",
  "dwelling_decisions"."decided_by" AS "decided_by",
  "dwelling_decisions"."source" AS "source",
  "dwelling_decisions"."source_id" AS "source_id",
  "dwelling_decisions"."verdict" AS "verdict",
  "dwelling_decisions"."dwelling_id" AS "dwelling_id",
  "dwelling_decisions"."room" AS "room",
  "dwelling_decisions"."note" AS "note"
FROM "dwelling_decisions"
),
"rule_rows" AS (
SELECT
  "a"."assigned_on" AS "assigned_on",
  "a"."source" AS "source",
  "a"."source_id" AS "source_id",
  "a"."dwelling_id" AS "dwelling_id",
  "a"."relation" AS "relation",
  "a"."room" AS "room",
  "a"."rule" AS "rule",
  "a"."evidence" AS "evidence",
  "a"."ended_on" AS "ended_on"
FROM "dwelling_assignments" "a" WHERE "a"."ended_on" IS NULL AND NOT EXISTS (
          SELECT 1 FROM "decided"
          WHERE "decided"."source" = "a"."source" AND "decided"."source_id" = "a"."source_id" AND "decided"."dwelling_id" = "a"."dwelling_id"
        )
),
"rule_is" AS (
SELECT
  "rule_rows"."assigned_on" AS "assigned_on",
  "rule_rows"."source" AS "source",
  "rule_rows"."source_id" AS "source_id",
  "rule_rows"."dwelling_id" AS "dwelling_id",
  "rule_rows"."relation" AS "relation",
  "rule_rows"."room" AS "room",
  "rule_rows"."rule" AS "rule",
  "rule_rows"."evidence" AS "evidence",
  "rule_rows"."ended_on" AS "ended_on"
FROM "rule_rows" WHERE "rule_rows"."relation" = 'is' AND NOT EXISTS (
            SELECT 1 FROM "decided"
            WHERE "decided"."source" = "rule_rows"."source" AND "decided"."source_id" = "rule_rows"."source_id" AND "decided"."verdict" = 'is'
          )
          QUALIFY "rule_rows"."rule" <> 'unlinked@1'
            OR count(*) FILTER (WHERE "rule_rows"."rule" <> 'unlinked@1') OVER (PARTITION BY "rule_rows"."source", "rule_rows"."source_id") = 0
),
"placed" AS (
SELECT
  "rule_is"."source" AS "source",
  "rule_is"."source_id" AS "source_id",
  "rule_is"."dwelling_id" AS "dwelling_id",
  "rule_is"."relation" AS "relation",
  "rule_is"."room" AS "room",
  "rule_is"."rule" AS "rule",
  "rule_is"."assigned_on" AS "since",
  NULL::VARCHAR AS "decided_by",
  "rule_is"."evidence" AS "evidence"
FROM "rule_is"
UNION ALL
SELECT
  "rule_rows"."source" AS "source",
  "rule_rows"."source_id" AS "source_id",
  "rule_rows"."dwelling_id" AS "dwelling_id",
  "rule_rows"."relation" AS "relation",
  "rule_rows"."room" AS "room",
  "rule_rows"."rule" AS "rule",
  "rule_rows"."assigned_on" AS "since",
  NULL::VARCHAR AS "decided_by",
  "rule_rows"."evidence" AS "evidence"
FROM "rule_rows" WHERE "rule_rows"."relation" = 'covers'
UNION ALL
SELECT
  "decided"."source" AS "source",
  "decided"."source_id" AS "source_id",
  "decided"."dwelling_id" AS "dwelling_id",
  "decided"."verdict" AS "relation",
  "decided"."room" AS "room",
  'decision' AS "rule",
  "decided"."decided_on" AS "since",
  "decided"."decided_by" AS "decided_by",
  "decided"."note" AS "evidence"
FROM "decided" WHERE "decided"."verdict" IN ('is', 'covers')
),
"kept" AS (
SELECT
  "placed"."source" AS "source",
  "placed"."source_id" AS "source_id",
  "placed"."dwelling_id" AS "dwelling_id",
  "placed"."relation" AS "relation",
  "placed"."room" AS "room",
  "placed"."rule" AS "rule",
  "placed"."since" AS "since",
  "placed"."decided_by" AS "decided_by",
  "placed"."evidence" AS "evidence"
FROM "placed" WHERE NOT (
          "placed"."relation" = 'is' AND "placed"."rule" <> 'decision'
          AND EXISTS (
            SELECT 1 FROM "placed" "covering"
            WHERE "covering"."source" = "placed"."source" AND "covering"."source_id" = "placed"."source_id"
              AND "covering"."relation" = 'covers'
          )
        )
)
SELECT
  coalesce("m"."merged_into", "kept"."dwelling_id") AS "dwelling_id",
  "kept"."dwelling_id" AS "assigned_dwelling_id",
  "kept"."source" AS "source",
  "kept"."source_id" AS "source_id",
  "kept"."relation" AS "relation",
  "kept"."room" AS "room",
  "kept"."rule" AS "rule",
  "kept"."since" AS "since",
  "kept"."decided_by" AS "decided_by",
  "kept"."evidence" AS "evidence"
FROM "kept" LEFT JOIN "dwelling_merge_targets" "m" ON "m"."dwelling_id" = "kept"."dwelling_id"
          QUALIFY row_number() OVER (
            PARTITION BY coalesce("m"."merged_into", "kept"."dwelling_id"), "kept"."source", "kept"."source_id", "kept"."relation" ORDER BY "kept"."since" DESC
          ) = 1;
--> statement-breakpoint
COMMENT ON VIEW "dwelling_members" IS 'One row per record (parcel, registration, listing) and dwelling it belongs to, after decisions and merges. relation: is (the record is the dwelling, or room is one of its rooms) or covers (a combo listing over it). rule: the rule that placed it, or decision.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "registration_addresses" AS
WITH "current_parts" AS (
SELECT
  "current_addresses"."id" AS "registration_id",
  "current_addresses"."street" AS "street",
  "current_addresses"."unit" AS "unit",
  "current_addresses"."room" AS "room"
FROM (
WITH "typed" AS (
SELECT
  "x"."id" AS "id",
  "x"."address" AS "address"
FROM (
SELECT
  "r"."registration_id" AS "id",
  CASE WHEN regexp_full_match(trim("r"."registered_address"), '[0-9-]{11,14}')
              THEN coalesce("p"."parcel_address", "r"."registered_address")
              ELSE "r"."registered_address" END AS "address"
FROM "registrations" "r" LEFT JOIN "property_parcels" "p" ON "p"."parcel_id" = replace(trim("r"."registered_address"), '-', '')
) "x"
),
"abbreviated" AS (
SELECT
  "typed"."id" AS "id",
  regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(trim(regexp_replace(regexp_replace(upper("typed"."address"), '[.]', '', 'g'), '\s+', ' ', 'g')), '\bAVENUE\b', 'AVE', 'g'), '\b(STREET|STR)\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\b(CIRCLE|CR)\b', 'CIR', 'g'), '\bCOURT\b', 'CT', 'g'), '\bLANE\b', 'LN', 'g'), '\bPLACE\b', 'PL', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bAPARTMENT\b', 'APT', 'g'), '\bFIRST\b', '1ST', 'g'), '\bSECOND\b', '2ND', 'g'), '\bTHIRD\b', '3RD', 'g'), '(^|, )(\d+[A-Z]?(?: 1/2)?) (W|E|N|S)(?:EST|AST|ORTH|OUTH)\b', '\1\2 \3', 'g'), ' ,', ',', 'g') AS "address"
FROM "typed"
),
"parts" AS (
SELECT
  "abbreviated"."id" AS "id",
  nullif(regexp_extract("abbreviated"."address", '\b(?:ROOM|BEDROOM|RM)\s*:?\s*#?\s*([A-Z0-9-]+)', 1), '') AS "room",
  trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace("abbreviated"."address", ',?\s*\b(?:ROOM|BEDROOM|RM)\s*:?\s*#?\s*[A-Z0-9-]+', '', 'g'), ',?\s*\b(?:AK|ALASKA)\b,?\s*(?:\d{5}(?:-\d{4})?)?\s*(,|$)', '\1', 'g'), ',?\s*\b(?:ANCHORAGE|GIRDWOOD|EAGLE RIVER|CHUGIAK|INDIAN|BIRD CREEK|PETERS CREEK)\s*(,|$)', '\1', 'g'), '[,\s]+$', '')) AS "rest"
FROM "abbreviated"
),
"deduplicated" AS (
SELECT
  "parts"."id" AS "id",
  "parts"."room" AS "room",
  CASE WHEN len(string_split("parts"."rest", ', ')) > 1 AND starts_with(array_to_string(string_split("parts"."rest", ', ')[2:], ', '), string_split("parts"."rest", ', ')[1])
          THEN array_to_string(string_split("parts"."rest", ', ')[2:], ', ') ELSE "parts"."rest" END AS "rest"
FROM "parts"
),
"units" AS (
SELECT
  "deduplicated"."id" AS "id",
  "deduplicated"."room" AS "room",
  "deduplicated"."rest" AS "rest",
  coalesce(
          -- "Unit:APT 1", "Unit: 202"
          nullif(regexp_extract("deduplicated"."rest", '\bUNIT:\s*(?:[A-Z]+\s+)?([A-Z0-9-]+)$', 1), ''),
          -- "#501", "APT 3", "Unit 8"
          nullif(regexp_extract("deduplicated"."rest", '(?:#|\b(?:APT|UNIT|STE|SUITE)\b)\s*#?\s*([A-Z0-9-]+)$', 1), ''),
          -- "8027 LAKE OTIS, B"
          nullif(regexp_extract("deduplicated"."rest", ',\s*([A-Z0-9-]{1,5})$', 1), ''),
          -- "3130 LARK ST 6", "1336 W 11TH AVE A"
          nullif(regexp_extract("deduplicated"."rest", '\s(?:ST|AVE|RD|DR|LN|CIR|CT|LOOP|PL|WAY|BLVD|HWY|TER|TRL|PKWY|BAY)\s+([0-9]{1,4}[A-Z]?|[A-Z][0-9]?)$', 1), '')
        ) AS "unit"
FROM "deduplicated"
)
SELECT
  "units"."id" AS "id",
  nullif(trim(regexp_replace("units"."rest", '(,?\s*UNIT:.*|,?\s*(#|\b(APT|UNIT|STE|SUITE)\b).*|,\s*[A-Z0-9-]{1,5}|\s+'
    || coalesce("units"."unit", '@') || ')$', '')), '') AS "street",
  nullif(ltrim("units"."unit", '0'), '') AS "unit",
  "units"."room" AS "room"
FROM "units"
) "current_addresses"
),
"earlier_parts" AS (
SELECT
  split_part("earlier_addresses"."id", '|', 1) AS "registration_id",
  "earlier_addresses"."street" AS "street",
  "earlier_addresses"."unit" AS "unit"
FROM (
WITH "typed" AS (
SELECT
  "x"."id" AS "id",
  "x"."address" AS "address"
FROM (
SELECT DISTINCT
  "o"."registration_id" || '|' || "o"."registered_address" AS "id",
  "o"."registered_address" AS "address"
FROM "muni_str_registration_observations" "o" WHERE "o"."registered_address" IS NOT NULL
) "x"
),
"abbreviated" AS (
SELECT
  "typed"."id" AS "id",
  regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(trim(regexp_replace(regexp_replace(upper("typed"."address"), '[.]', '', 'g'), '\s+', ' ', 'g')), '\bAVENUE\b', 'AVE', 'g'), '\b(STREET|STR)\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\b(CIRCLE|CR)\b', 'CIR', 'g'), '\bCOURT\b', 'CT', 'g'), '\bLANE\b', 'LN', 'g'), '\bPLACE\b', 'PL', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bAPARTMENT\b', 'APT', 'g'), '\bFIRST\b', '1ST', 'g'), '\bSECOND\b', '2ND', 'g'), '\bTHIRD\b', '3RD', 'g'), '(^|, )(\d+[A-Z]?(?: 1/2)?) (W|E|N|S)(?:EST|AST|ORTH|OUTH)\b', '\1\2 \3', 'g'), ' ,', ',', 'g') AS "address"
FROM "typed"
),
"parts" AS (
SELECT
  "abbreviated"."id" AS "id",
  nullif(regexp_extract("abbreviated"."address", '\b(?:ROOM|BEDROOM|RM)\s*:?\s*#?\s*([A-Z0-9-]+)', 1), '') AS "room",
  trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace("abbreviated"."address", ',?\s*\b(?:ROOM|BEDROOM|RM)\s*:?\s*#?\s*[A-Z0-9-]+', '', 'g'), ',?\s*\b(?:AK|ALASKA)\b,?\s*(?:\d{5}(?:-\d{4})?)?\s*(,|$)', '\1', 'g'), ',?\s*\b(?:ANCHORAGE|GIRDWOOD|EAGLE RIVER|CHUGIAK|INDIAN|BIRD CREEK|PETERS CREEK)\s*(,|$)', '\1', 'g'), '[,\s]+$', '')) AS "rest"
FROM "abbreviated"
),
"deduplicated" AS (
SELECT
  "parts"."id" AS "id",
  "parts"."room" AS "room",
  CASE WHEN len(string_split("parts"."rest", ', ')) > 1 AND starts_with(array_to_string(string_split("parts"."rest", ', ')[2:], ', '), string_split("parts"."rest", ', ')[1])
          THEN array_to_string(string_split("parts"."rest", ', ')[2:], ', ') ELSE "parts"."rest" END AS "rest"
FROM "parts"
),
"units" AS (
SELECT
  "deduplicated"."id" AS "id",
  "deduplicated"."room" AS "room",
  "deduplicated"."rest" AS "rest",
  coalesce(
          -- "Unit:APT 1", "Unit: 202"
          nullif(regexp_extract("deduplicated"."rest", '\bUNIT:\s*(?:[A-Z]+\s+)?([A-Z0-9-]+)$', 1), ''),
          -- "#501", "APT 3", "Unit 8"
          nullif(regexp_extract("deduplicated"."rest", '(?:#|\b(?:APT|UNIT|STE|SUITE)\b)\s*#?\s*([A-Z0-9-]+)$', 1), ''),
          -- "8027 LAKE OTIS, B"
          nullif(regexp_extract("deduplicated"."rest", ',\s*([A-Z0-9-]{1,5})$', 1), ''),
          -- "3130 LARK ST 6", "1336 W 11TH AVE A"
          nullif(regexp_extract("deduplicated"."rest", '\s(?:ST|AVE|RD|DR|LN|CIR|CT|LOOP|PL|WAY|BLVD|HWY|TER|TRL|PKWY|BAY)\s+([0-9]{1,4}[A-Z]?|[A-Z][0-9]?)$', 1), '')
        ) AS "unit"
FROM "deduplicated"
)
SELECT
  "units"."id" AS "id",
  nullif(trim(regexp_replace("units"."rest", '(,?\s*UNIT:.*|,?\s*(#|\b(APT|UNIT|STE|SUITE)\b).*|,\s*[A-Z0-9-]{1,5}|\s+'
    || coalesce("units"."unit", '@') || ')$', '')), '') AS "street",
  nullif(ltrim("units"."unit", '0'), '') AS "unit",
  "units"."room" AS "room"
FROM "units"
) "earlier_addresses" WHERE "earlier_addresses"."unit" IS NOT NULL
)
SELECT
  "current_parts"."registration_id" AS "registration_id",
  "current_parts"."street" AS "street",
  coalesce("current_parts"."unit", (
            SELECT CASE WHEN count(DISTINCT "earlier_parts"."unit") = 1 THEN min("earlier_parts"."unit") END
            FROM "earlier_parts" WHERE "earlier_parts"."registration_id" = "current_parts"."registration_id" AND "earlier_parts"."street" = "current_parts"."street"
          )) AS "unit",
  "current_parts"."room" AS "room"
FROM "current_parts";
--> statement-breakpoint
COMMENT ON VIEW "registration_addresses" IS 'One row per registration: registered_address as street, unit (the unit designator: APT 1, #501, Unit:COND 5B) and room (ROOM 4, Bedroom B), normalized so the parcel-record and typed styles of one address agree. An address typed as a parcel id takes property_parcels.parcel_address. With no unit, the unit of the registration''s earlier addresses at the same street, when they agree.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "dwelling_identities" AS
SELECT
  "d"."dwelling_id" AS "dwelling_id",
  "d"."minted_on" AS "created_on",
  "d"."minted_by" AS "created_by",
  "d"."street" AS "street",
  "d"."unit" AS "unit",
  "d"."parcel_id" AS "parcel_id",
  NULL::VARCHAR AS "note",
  false AS "curated"
FROM "dwelling_ids" "d"
UNION ALL
SELECT
  "c"."dwelling_id" AS "dwelling_id",
  "c"."created_on" AS "created_on",
  "c"."created_by" AS "created_by",
  "c"."street" AS "street",
  "c"."unit" AS "unit",
  "c"."parcel_id" AS "parcel_id",
  "c"."note" AS "note",
  true AS "curated"
FROM "curated_dwellings" "c";
--> statement-breakpoint
COMMENT ON VIEW "dwelling_identities" IS 'Every dwelling id: minted by a rule (dwelling_ids) or created in dwellings/dwellings.csv (curated_dwellings), with its street, unit and parcel when made.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "dwellings" AS
WITH "members" AS (
SELECT
  "dwelling_members"."dwelling_id" AS "dwelling_id",
  "dwelling_members"."assigned_dwelling_id" AS "assigned_dwelling_id",
  "dwelling_members"."source" AS "source",
  "dwelling_members"."source_id" AS "source_id",
  "dwelling_members"."relation" AS "relation",
  "dwelling_members"."room" AS "room",
  "dwelling_members"."rule" AS "rule",
  "dwelling_members"."since" AS "since",
  "dwelling_members"."decided_by" AS "decided_by",
  "dwelling_members"."evidence" AS "evidence"
FROM "dwelling_members"
),
"corrections" AS (
SELECT
  "f"."dwelling_id" AS "dwelling_id",
  "f"."field" AS "field",
  nullif("f"."value", '') AS "value"
FROM "curated_dwelling_corrections" "f"
          QUALIFY row_number() OVER (PARTITION BY "f"."dwelling_id", "f"."field" ORDER BY "f"."seq" DESC) = 1
),
"corrected" AS (
SELECT
  "corrections"."dwelling_id" AS "dwelling_id",
  max("corrections"."value") FILTER (WHERE "corrections"."field" = 'street') AS "street",
  max("corrections"."value") FILTER (WHERE "corrections"."field" = 'unit') AS "unit",
  max("corrections"."value") FILTER (WHERE "corrections"."field" = 'parcel_id') AS "parcel_id",
  max("corrections"."value") FILTER (WHERE "corrections"."field" = 'bedrooms') AS "bedrooms",
  list("corrections"."field" ORDER BY "corrections"."field") AS "fields"
FROM "corrections" GROUP BY "corrections"."dwelling_id"
),
"regs" AS (
SELECT
  "members"."dwelling_id" AS "dwelling_id",
  list("reg"."registration_id" ORDER BY "reg"."registration_id") AS "registration_ids",
  coalesce(list("reg"."registration_id" ORDER BY "reg"."registration_id") FILTER (WHERE "reg"."is_active"), []) AS "active_registration_ids",
  count(*) FILTER (WHERE "members"."room" IS NOT NULL AND "reg"."is_active")::INTEGER AS "room_registrations",
  mode("reg"."parcel_id") AS "parcel_id",
  list(DISTINCT "a"."unit") FILTER (WHERE "a"."unit" IS NOT NULL) AS "units",
  arg_max("reg"."community_council", "reg"."geocoded_lat" IS NOT NULL) AS "community_council",
  arg_max("reg"."geocoded_lat", "reg"."geocoded_lat" IS NOT NULL) AS "lat",
  arg_max("reg"."geocoded_lng", "reg"."geocoded_lat" IS NOT NULL) AS "lng"
FROM "members"
          JOIN "registrations" "reg" ON "reg"."registration_id" = "members"."source_id"
          LEFT JOIN "registration_addresses" "a" ON "a"."registration_id" = "members"."source_id"
          WHERE "members"."source" = 'registration' AND "members"."relation" = 'is'
          GROUP BY "members"."dwelling_id"
),
"lists" AS (
SELECT
  "members"."dwelling_id" AS "dwelling_id",
  list("listing"."listing_id" ORDER BY "listing"."listing_id") FILTER (WHERE "members"."relation" = 'is') AS "listing_ids",
  list("listing"."listing_id" ORDER BY "listing"."listing_id") FILTER (WHERE "members"."relation" = 'covers') AS "covering_listing_ids",
  count(*) FILTER (WHERE "members"."relation" = 'is' AND "listing"."listing_type" = 'entire_home')::INTEGER AS "entire_home_listings",
  count(*) FILTER (WHERE "members"."relation" = 'is' AND "listing"."listing_type" <> 'entire_home')::INTEGER AS "room_listings",
  mode(CASE WHEN "listing"."bedrooms" = 'Studio' THEN 0 ELSE try_cast(split_part("listing"."bedrooms", ' ', 1) AS INTEGER) END) FILTER (WHERE "members"."relation" = 'is' AND "listing"."listing_type" = 'entire_home') AS "bedrooms",
  list(DISTINCT "listing"."host_id") AS "host_ids",
  arg_max("listing"."location_lat", "listing"."location_is_exact") FILTER (WHERE "listing"."location_is_exact") AS "exact_lat",
  arg_max("listing"."location_lng", "listing"."location_is_exact") FILTER (WHERE "listing"."location_is_exact") AS "exact_lng",
  any_value("listing"."location_lat") AS "lat",
  any_value("listing"."location_lng") AS "lng"
FROM "members" JOIN "listings_active" "listing" ON "listing"."listing_id"::VARCHAR = "members"."source_id"
          WHERE "members"."source" = 'listing' GROUP BY "members"."dwelling_id"
),
"parcel_members" AS (
SELECT
  "members"."dwelling_id" AS "dwelling_id",
  min("members"."source_id") AS "parcel_id"
FROM "members" WHERE "members"."source" = 'parcel' GROUP BY "members"."dwelling_id"
),
"core" AS (
SELECT
  "i"."dwelling_id" AS "dwelling_id",
  "i"."created_on" AS "created_on",
  "i"."created_by" AS "created_by",
  coalesce("corrected"."street", "i"."street") AS "street",
  coalesce("corrected"."unit", "i"."unit", CASE WHEN len("regs"."units") = 1 THEN "regs"."units"[1] END) AS "unit",
  coalesce("corrected"."parcel_id", "i"."parcel_id", "parcel_members"."parcel_id", "regs"."parcel_id") AS "parcel_id",
  "regs"."community_council" AS "registration_community_council",
  coalesce("regs"."lat", "lists"."exact_lat") AS "lat",
  coalesce("regs"."lng", "lists"."exact_lng") AS "lng",
  "lists"."lat" AS "listing_lat",
  "lists"."lng" AS "listing_lng",
  coalesce("regs"."registration_ids", []) AS "registration_ids",
  coalesce("regs"."active_registration_ids", []) AS "active_registration_ids",
  coalesce("regs"."room_registrations", 0) AS "room_registrations",
  coalesce("lists"."listing_ids", []) AS "listing_ids",
  coalesce("lists"."covering_listing_ids", []) AS "covering_listing_ids",
  coalesce("lists"."entire_home_listings", 0) AS "entire_home_listings",
  coalesce("lists"."room_listings", 0) AS "room_listings",
  coalesce(try_cast("corrected"."bedrooms" AS INTEGER), "lists"."bedrooms") AS "bedrooms",
  coalesce("lists"."host_ids", []) AS "host_ids",
  coalesce("corrected"."fields", []) AS "corrected_fields",
  "i"."note" AS "note"
FROM "dwelling_identities" "i"
          LEFT JOIN "corrected" ON "corrected"."dwelling_id" = "i"."dwelling_id"
          LEFT JOIN "regs" ON "regs"."dwelling_id" = "i"."dwelling_id"
          LEFT JOIN "lists" ON "lists"."dwelling_id" = "i"."dwelling_id"
          LEFT JOIN "parcel_members" ON "parcel_members"."dwelling_id" = "i"."dwelling_id"
          WHERE "i"."dwelling_id" NOT IN (SELECT "t"."dwelling_id" FROM "dwelling_merge_targets" "t")
            AND ("i"."curated" OR "i"."dwelling_id" IN (SELECT "members"."dwelling_id" FROM "members"))
),
"links" AS (
SELECT
  "entity_mention_links"."source" AS "source",
  "entity_mention_links"."record_key" AS "record_key",
  "entity_mention_links"."role" AS "role",
  "entity_mention_links"."name" AS "name",
  "entity_mention_links"."address" AS "address",
  "entity_mention_links"."city" AS "city",
  "entity_mention_links"."state" AS "state",
  "entity_mention_links"."name_key" AS "name_key",
  "entity_mention_links"."address_key" AS "address_key",
  "entity_mention_links"."str_active" AS "str_active",
  "entity_mention_links"."community_council" AS "community_council",
  "entity_mention_links"."parcel_id" AS "parcel_id",
  "entity_mention_links"."linked_by" AS "linked_by",
  "entity_mention_links"."entity_id" AS "entity_id",
  "entity_mention_links"."entities_named" AS "entities_named"
FROM "entity_mention_links"
),
"entity_ids" AS (
SELECT
  "dwelling_links"."dwelling_id" AS "dwelling_id",
  list(DISTINCT "dwelling_links"."entity_id" ORDER BY "dwelling_links"."entity_id") FILTER (WHERE "dwelling_links"."role" = 'owner') AS "owner_entity_ids",
  list(DISTINCT "dwelling_links"."entity_id" ORDER BY "dwelling_links"."entity_id") FILTER (WHERE "dwelling_links"."role" = 'registrant') AS "registrant_entity_ids",
  list(DISTINCT "dwelling_links"."entity_id" ORDER BY "dwelling_links"."entity_id") FILTER (WHERE "dwelling_links"."role" = 'host') AS "host_entity_ids"
FROM (
SELECT
  "core"."dwelling_id" AS "dwelling_id",
  "links"."role" AS "role",
  "links"."entity_id" AS "entity_id"
FROM "core" JOIN "links"
            ON "links"."source" = 'property_parcels' AND "links"."record_key" = "core"."parcel_id"
UNION ALL
SELECT
  "core_registrations"."dwelling_id" AS "dwelling_id",
  "links"."role" AS "role",
  "links"."entity_id" AS "entity_id"
FROM (
SELECT
  "core"."dwelling_id" AS "dwelling_id",
  unnest("core"."registration_ids") AS "record_key"
FROM "core"
) "core_registrations" JOIN "links"
            ON "links"."source" = 'registrations' AND "links"."record_key" = "core_registrations"."record_key"
UNION ALL
SELECT
  "core_hosts"."dwelling_id" AS "dwelling_id",
  "links"."role" AS "role",
  "links"."entity_id" AS "entity_id"
FROM (
SELECT
  "core"."dwelling_id" AS "dwelling_id",
  unnest("core"."host_ids")::VARCHAR AS "record_key"
FROM "core"
) "core_hosts" JOIN "links"
            ON "links"."source" = 'hosts' AND "links"."record_key" = "core_hosts"."record_key"
) "dwelling_links" GROUP BY "dwelling_links"."dwelling_id"
)
SELECT
  "core"."dwelling_id" AS "dwelling_id",
  "core"."street" || coalesce(' #' || "core"."unit", '') AS "address",
  "core"."street" AS "street",
  "core"."unit" AS "unit",
  "core"."parcel_id" AS "parcel_id",
  coalesce("p"."community_council", "core"."registration_community_council") AS "community_council",
  coalesce("core"."lat", "p"."centroid_lat", "core"."listing_lat") AS "lat",
  coalesce("core"."lng", "p"."centroid_lon", "core"."listing_lng") AS "lng",
  CASE
            WHEN "core"."entire_home_listings" > 0 OR len("core"."covering_listing_ids") > 0 THEN 'listed_whole'
            WHEN "core"."room_listings" > 0 THEN 'listed_rooms'
            WHEN len("core"."active_registration_ids") > 0 THEN 'registered'
            ELSE 'none'
          END AS "str_status",
  "core"."bedrooms" AS "bedrooms",
  "core"."registration_ids" AS "registration_ids",
  "core"."active_registration_ids" AS "active_registration_ids",
  "core"."room_registrations" AS "room_registrations",
  "core"."listing_ids" AS "listing_ids",
  "core"."covering_listing_ids" AS "covering_listing_ids",
  "core"."entire_home_listings" AS "entire_home_listings",
  "core"."room_listings" AS "room_listings",
  "core"."host_ids" AS "host_ids",
  "p"."parcel_type" AS "parcel_type",
  "p"."total_living_units" AS "parcel_living_units",
  "p"."land_use" AS "land_use",
  "p"."zoning_district" AS "zoning_district",
  "p"."appraised_total_value" AS "appraised_total_value",
  "p"."owner_name" AS "owner_name",
  concat_ws(', ', "p"."owner_address", "p"."owner_city",
            concat_ws(' ', "p"."owner_state", nullif(rtrim(trim("p"."owner_zip"), '-'), ''))) AS "owner_mailing_address",
  "p"."parcel_id" IS NOT NULL
            AND upper(trim("p"."owner_state")) IS DISTINCT FROM 'AK' AS "owner_mail_outside_alaska",
  coalesce("p"."exemption_types_all" ILIKE '%OWNERS PRIMARY RESIDENCE%', false) AS "has_homeowner_exemption",
  coalesce("entity_ids"."owner_entity_ids", []) AS "owner_entity_ids",
  coalesce("entity_ids"."registrant_entity_ids", []) AS "registrant_entity_ids",
  coalesce("entity_ids"."host_entity_ids", []) AS "host_entity_ids",
  "core"."created_on" AS "created_on",
  "core"."created_by" AS "created_by",
  "core"."corrected_fields" AS "corrected_fields",
  "core"."note" AS "note"
FROM "core"
          LEFT JOIN "property_parcels" "p" ON "p"."parcel_id" = "core"."parcel_id"
          LEFT JOIN "entity_ids" ON "entity_ids"."dwelling_id" = "core"."dwelling_id";
--> statement-breakpoint
COMMENT ON VIEW "dwellings" IS 'One row per dwelling not merged into another, with members or created by hand: its address and parcel with corrections applied, its members, its STR status (listed_whole, listed_rooms, registered, none), bedrooms from its own entire-home listings, its parcel''s facts and owner of record, and the entities linked to its owner, registrants and hosts.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "parcel_dwellings" AS
WITH "d" AS (
SELECT
  "w"."parcel_id" AS "parcel_id",
  count(*)::INTEGER AS "dwellings",
  count(*) FILTER (WHERE "w"."str_status" = 'listed_whole')::INTEGER AS "listed_whole",
  count(*) FILTER (WHERE "w"."str_status" = 'listed_rooms')::INTEGER AS "listed_rooms",
  count(*) FILTER (WHERE "w"."str_status" = 'registered')::INTEGER AS "registered_only",
  list("w"."dwelling_id" ORDER BY "w"."dwelling_id") AS "dwelling_ids"
FROM "dwellings" "w" WHERE "w"."parcel_id" IS NOT NULL GROUP BY "w"."parcel_id"
)
SELECT
  "p"."parcel_id" AS "parcel_id",
  "p"."parcel_address" AS "parcel_address",
  "p"."parcel_type" AS "parcel_type",
  "p"."community_council" AS "community_council",
  "p"."total_living_units" AS "living_units",
  coalesce("p"."exemption_types_all" ILIKE '%OWNERS PRIMARY RESIDENCE%', false) AS "has_homeowner_exemption",
  coalesce("d"."dwellings", 0) AS "dwellings",
  coalesce("d"."listed_whole", 0) AS "listed_whole",
  coalesce("d"."listed_rooms", 0) AS "listed_rooms",
  coalesce("d"."registered_only", 0) AS "registered_only",
  greatest(coalesce("p"."total_living_units", 0) - coalesce("d"."dwellings", 0), 0) AS "dwellings_unidentified",
  greatest(coalesce("d"."dwellings", 0) - coalesce("p"."total_living_units", 0), 0) AS "dwellings_over",
  coalesce("d"."dwelling_ids", []) AS "dwelling_ids"
FROM "property_parcels" "p" LEFT JOIN "d" ON "d"."parcel_id" = "p"."parcel_id";
--> statement-breakpoint
COMMENT ON VIEW "parcel_dwellings" IS 'One row per parcel: living units, homeowner exemption, the dwellings identified on it by STR status, and how many living units no dwelling names.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "council_housing" AS
WITH "homes" AS (
SELECT
  "p"."community_council" AS "community_council",
  sum("p"."living_units")::INTEGER AS "living_units",
  count(*) FILTER (WHERE "p"."living_units" = 1 AND "p"."has_homeowner_exemption")::INTEGER AS "owner_occupied"
FROM "parcel_dwellings" "p" GROUP BY "p"."community_council"
),
"strs" AS (
SELECT
  "d"."community_council" AS "community_council",
  count(*) FILTER (WHERE "d"."str_status" = 'listed_whole')::INTEGER AS "listed_whole",
  count(*) FILTER (WHERE "d"."str_status" = 'listed_rooms')::INTEGER AS "listed_rooms",
  count(*) FILTER (WHERE "d"."str_status" = 'registered')::INTEGER AS "registered_only"
FROM "dwellings" "d" GROUP BY "d"."community_council"
)
SELECT
  coalesce("homes"."community_council", "strs"."community_council") AS "community_council",
  coalesce("homes"."living_units", 0) AS "living_units",
  coalesce("homes"."owner_occupied", 0) AS "owner_occupied",
  coalesce("strs"."listed_whole", 0) AS "listed_whole",
  coalesce("strs"."listed_rooms", 0) AS "listed_rooms",
  coalesce("strs"."registered_only", 0) AS "registered_only",
  round(coalesce("strs"."listed_whole", 0) / nullif("homes"."living_units", 0), 4) AS "share_listed_whole"
FROM "homes" FULL JOIN "strs" ON "strs"."community_council" = "homes"."community_council";
--> statement-breakpoint
COMMENT ON VIEW "council_housing" IS 'Homes by community council: living units on parcels, owner-occupied single-unit parcels, and STR dwellings listed whole, by room, or registered only.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "dwelling_conflicts" AS
WITH "d" AS (
SELECT
  "dwellings"."dwelling_id" AS "dwelling_id",
  "dwellings"."address" AS "address",
  "dwellings"."street" AS "street",
  "dwellings"."unit" AS "unit",
  "dwellings"."parcel_id" AS "parcel_id",
  "dwellings"."community_council" AS "community_council",
  "dwellings"."lat" AS "lat",
  "dwellings"."lng" AS "lng",
  "dwellings"."str_status" AS "str_status",
  "dwellings"."bedrooms" AS "bedrooms",
  "dwellings"."registration_ids" AS "registration_ids",
  "dwellings"."active_registration_ids" AS "active_registration_ids",
  "dwellings"."room_registrations" AS "room_registrations",
  "dwellings"."listing_ids" AS "listing_ids",
  "dwellings"."covering_listing_ids" AS "covering_listing_ids",
  "dwellings"."entire_home_listings" AS "entire_home_listings",
  "dwellings"."room_listings" AS "room_listings",
  "dwellings"."host_ids" AS "host_ids",
  "dwellings"."parcel_type" AS "parcel_type",
  "dwellings"."parcel_living_units" AS "parcel_living_units",
  "dwellings"."land_use" AS "land_use",
  "dwellings"."zoning_district" AS "zoning_district",
  "dwellings"."appraised_total_value" AS "appraised_total_value",
  "dwellings"."owner_name" AS "owner_name",
  "dwellings"."owner_mailing_address" AS "owner_mailing_address",
  "dwellings"."owner_mail_outside_alaska" AS "owner_mail_outside_alaska",
  "dwellings"."has_homeowner_exemption" AS "has_homeowner_exemption",
  "dwellings"."owner_entity_ids" AS "owner_entity_ids",
  "dwellings"."registrant_entity_ids" AS "registrant_entity_ids",
  "dwellings"."host_entity_ids" AS "host_entity_ids",
  "dwellings"."created_on" AS "created_on",
  "dwellings"."created_by" AS "created_by",
  "dwellings"."corrected_fields" AS "corrected_fields",
  "dwellings"."note" AS "note"
FROM "dwellings"
)
SELECT
  'parcel_over' AS "kind",
  unnest("p"."dwelling_ids") AS "dwelling_id",
  "p"."dwellings" || ' dwellings on parcel ' || "p"."parcel_id" || ' with '
              || coalesce("p"."living_units", 0) || ' living units' AS "detail"
FROM "parcel_dwellings" "p" WHERE "p"."dwellings_over" > 0
UNION ALL
SELECT
  'several_whole_listings' AS "kind",
  "d"."dwelling_id" AS "dwelling_id",
  "d"."entire_home_listings" || ' active entire-home listings' AS "detail"
FROM "d" WHERE "d"."entire_home_listings" > 1
UNION ALL
SELECT
  'registration_elsewhere' AS "kind",
  "d"."dwelling_id" AS "dwelling_id",
  "r"."registration_id" || ' is now at ' || coalesce("r"."registered_address", 'no address') AS "detail"
FROM "d"
            JOIN "dwelling_members" "m" ON "m"."dwelling_id" = "d"."dwelling_id" AND "m"."source" = 'registration' AND "m"."relation" = 'is'
            JOIN "registrations" "r" ON "r"."registration_id" = "m"."source_id"
            JOIN "registration_addresses" "a" ON "a"."registration_id" = "m"."source_id"
            WHERE CASE
              WHEN "d"."parcel_id" IS NOT NULL AND "r"."parcel_id" IS NOT NULL THEN "d"."parcel_id" <> "r"."parcel_id"
              WHEN "d"."parcel_id" IS NULL THEN "d"."street" IS DISTINCT FROM "a"."street"
                OR ("a"."unit" IS NOT NULL AND "d"."unit" IS DISTINCT FROM "a"."unit")
              ELSE false END
UNION ALL
SELECT
  'listing_only' AS "kind",
  "d"."dwelling_id" AS "dwelling_id",
  'known only from listing ' || "d"."listing_ids"[1] AS "detail"
FROM "d"
            WHERE len("d"."registration_ids") = 0 AND "d"."parcel_id" IS NULL AND len("d"."listing_ids") > 0;
--> statement-breakpoint
COMMENT ON VIEW "dwelling_conflicts" IS 'Dwellings to review: kind parcel_over, several_whole_listings, registration_elsewhere or listing_only, with a detail.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "dwelling_history" AS
WITH "published" AS (
SELECT
  "issuance"."item"."number" AS "registration_id",
  "location"."item"."value" AS "address",
  "p"."scrape_date" AS "scrape_date"
FROM "muni_license_page_reads" "p", unnest("p"."issuances") AS "issuance"("item"), unnest("p"."locations") AS "location"("item")
            WHERE "issuance"."item"."type" = 'STR Certificate'
              AND "location"."item"."label" = 'Address'
UNION ALL
SELECT
  "o"."registration_id" AS "registration_id",
  "o"."registered_address" AS "address",
  "o"."scrape_date" AS "scrape_date"
FROM "muni_str_registration_observations" "o"
),
"addresses" AS (
SELECT
  "published"."registration_id" AS "registration_id",
  "published"."address" AS "address",
  min("published"."scrape_date") AS "first_seen"
FROM "published" WHERE "published"."address" IS NOT NULL
          GROUP BY "published"."registration_id", "published"."address"
),
"events" AS (
SELECT
  "i"."dwelling_id" AS "dwelling_id",
  "i"."created_on" AS "on_date",
  'created' AS "event",
  "i"."created_by" AS "actor",
  concat_ws(' #', "i"."street", "i"."unit") AS "detail"
FROM "dwelling_identities" "i"
UNION ALL
SELECT
  "a"."dwelling_id" AS "dwelling_id",
  "a"."assigned_on" AS "on_date",
  'joined' AS "event",
  "a"."rule" AS "actor",
  "a"."source" || ' ' || "a"."source_id" || CASE "a"."relation" WHEN 'covers' THEN ' covers it' ELSE '' END AS "detail"
FROM "dwelling_assignments" "a"
UNION ALL
SELECT
  "a"."dwelling_id" AS "dwelling_id",
  "a"."ended_on" AS "on_date",
  'left' AS "event",
  "a"."rule" AS "actor",
  "a"."source" || ' ' || "a"."source_id" || CASE "a"."relation" WHEN 'covers' THEN ' no longer covers it' ELSE '' END AS "detail"
FROM "dwelling_assignments" "a" WHERE "a"."ended_on" IS NOT NULL
UNION ALL
SELECT
  "decision"."dwelling_id" AS "dwelling_id",
  "decision"."decided_on" AS "on_date",
  'decision' AS "event",
  "decision"."decided_by" AS "actor",
  "decision"."source" || ' ' || "decision"."source_id" || ' ' || "decision"."verdict" || coalesce(': ' || "decision"."note", '') AS "detail"
FROM "curated_dwelling_decisions" "decision"
UNION ALL
SELECT
  "correction"."dwelling_id" AS "dwelling_id",
  "correction"."decided_on" AS "on_date",
  'correction' AS "event",
  "correction"."decided_by" AS "actor",
  "correction"."field" || ' = ' || coalesce("correction"."value", '(cleared)') || coalesce(': ' || "correction"."note", '') AS "detail"
FROM "curated_dwelling_corrections" "correction"
UNION ALL
SELECT
  "merge"."dwelling_id" AS "dwelling_id",
  "merge"."decided_on" AS "on_date",
  'merged' AS "event",
  "merge"."decided_by" AS "actor",
  'into ' || "merge"."merged_into" || coalesce(': ' || "merge"."note", '') AS "detail"
FROM "curated_dwelling_merges" "merge"
UNION ALL
SELECT
  "m"."dwelling_id" AS "dwelling_id",
  "addresses"."first_seen" AS "on_date",
  'registration_address' AS "event",
  'muni' AS "actor",
  "addresses"."registration_id" || ' at ' || "addresses"."address" AS "detail"
FROM "addresses"
            JOIN "dwelling_members" "m" ON "m"."source" = 'registration' AND "m"."source_id" = "addresses"."registration_id"
            WHERE "addresses"."registration_id" IN (SELECT "addresses"."registration_id" FROM "addresses"
      GROUP BY "addresses"."registration_id" HAVING count(*) > 1)
)
SELECT
  coalesce("t"."merged_into", "events"."dwelling_id") AS "dwelling_id",
  "events"."dwelling_id" AS "recorded_dwelling_id",
  "events"."on_date" AS "on_date",
  "events"."event" AS "event",
  "events"."actor" AS "actor",
  "events"."detail" AS "detail"
FROM "events" LEFT JOIN "dwelling_merge_targets" "t" ON "t"."dwelling_id" = "events"."dwelling_id";
--> statement-breakpoint
COMMENT ON VIEW "dwelling_history" IS 'One row per event in a dwelling''s life: created, joined, left, decision, correction, merged, registration_address. actor is the rule, the person or agent, or muni. Events of dwellings merged into it are included; recorded_dwelling_id is the dwelling an event was recorded on.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "dwelling_redirects" AS
WITH "gone" AS (
SELECT
  "i"."dwelling_id" AS "dwelling_id"
FROM "dwelling_identities" "i" WHERE "i"."dwelling_id" NOT IN (SELECT "dwellings"."dwelling_id" FROM "dwellings")
),
"last_members" AS (
SELECT
  "a"."dwelling_id" AS "dwelling_id",
  "a"."source" AS "source",
  "a"."source_id" AS "source_id"
FROM "dwelling_assignments" "a"
          WHERE "a"."dwelling_id" IN (SELECT "gone"."dwelling_id" FROM "gone") AND "a"."relation" = 'is'
          QUALIFY "a"."ended_on" = max("a"."ended_on") OVER (PARTITION BY "a"."dwelling_id")
),
"now_in" AS (
SELECT
  "last_members"."dwelling_id" AS "dwelling_id",
  mode("m"."dwelling_id") AS "redirect_to"
FROM "last_members"
          JOIN "dwelling_members" "m" ON "m"."source" = "last_members"."source" AND "m"."source_id" = "last_members"."source_id" AND "m"."relation" = 'is'
          GROUP BY "last_members"."dwelling_id"
)
SELECT
  "gone"."dwelling_id" AS "dwelling_id",
  coalesce("t"."merged_into", "now_in"."redirect_to") AS "redirect_to",
  CASE WHEN "t"."merged_into" IS NOT NULL THEN 'merged' ELSE 'emptied' END AS "reason"
FROM "gone"
          LEFT JOIN "dwelling_merge_targets" "t" ON "t"."dwelling_id" = "gone"."dwelling_id"
          LEFT JOIN "now_in" ON "now_in"."dwelling_id" = "gone"."dwelling_id";
--> statement-breakpoint
COMMENT ON VIEW "dwelling_redirects" IS 'One row per dwelling id dwellings does not show: redirect_to is the dwelling it was merged into (reason merged) or where most of its last members now are (reason emptied).';
--> statement-breakpoint
CREATE OR REPLACE VIEW "listing_components" AS
WITH "window_nights" AS (
SELECT
  "c"."listing_id" AS "listing_id",
  "c"."night_date" AS "night_date",
  NOT "c"."available" AS "not_available",
  ("c"."listing_id", "c"."night_date") AS "listing_night"
FROM "calendar_current" "c"
          WHERE "c"."night_date" >= (SELECT "latest_scrape_date"."scrape_date" FROM "latest_scrape_date")
            AND "c"."listing_id" IN (SELECT "listings_active"."listing_id" FROM "listings_active")
),
"bounds" AS (
SELECT
  min("window_nights"."night_date") AS "first_night",
  max("window_nights"."night_date") AS "last_night"
FROM "window_nights"
),
"stretches" AS (
SELECT
  "numbered"."listing_id" AS "listing_id",
  min("numbered"."night_date") AS "stretch_start",
  max("numbered"."night_date") AS "stretch_end"
FROM (
SELECT
  "changes"."listing_id" AS "listing_id",
  "changes"."night_date" AS "night_date",
  "changes"."not_available" AS "not_available",
  "changes"."listing_night" AS "listing_night",
  "changes"."changed" AS "changed",
  sum("changes"."changed") OVER (PARTITION BY "changes"."listing_id" ORDER BY "changes"."night_date") AS "stretch_no"
FROM (
SELECT
  "window_nights"."listing_id" AS "listing_id",
  "window_nights"."night_date" AS "night_date",
  "window_nights"."not_available" AS "not_available",
  "window_nights"."listing_night" AS "listing_night",
  ("window_nights"."not_available" IS DISTINCT FROM lag("window_nights"."not_available")
            OVER (PARTITION BY "window_nights"."listing_id" ORDER BY "window_nights"."night_date"))::INTEGER AS "changed"
FROM "window_nights"
) "changes"
) "numbered" WHERE "numbered"."not_available"
          GROUP BY "numbered"."listing_id", "numbered"."stretch_no"
          HAVING min("numbered"."night_date") > (SELECT "bounds"."first_night" FROM "bounds")
            AND max("numbered"."night_date") < (SELECT "bounds"."last_night" FROM "bounds")
),
"sized" AS (
SELECT
  "l"."listing_id" AS "listing_id",
  "l"."host_id" AS "host_id",
  "l"."name" AS "name",
  "l"."registration_id" AS "registration_id",
  "l"."location_lat" AS "location_lat",
  "l"."location_lng" AS "location_lng",
  coalesce(CASE WHEN "l"."bedrooms" = 'Studio' THEN 0 ELSE try_cast(split_part("l"."bedrooms", ' ', 1) AS INTEGER) END, 1) AS "bedrooms"
FROM "listings_active" "l"
),
"pairs" AS (
SELECT
  "same_host"."combo_listing_id" AS "combo_listing_id",
  "same_host"."component_listing_id" AS "component_listing_id",
  "same_host"."same_registration" AS "same_registration",
  "same_host"."meters" AS "meters",
  "same_host"."combo_bedrooms" AS "combo_bedrooms",
  "same_host"."component_bedrooms" AS "component_bedrooms",
  "same_host"."combo_name_says_combo" AS "combo_name_says_combo"
FROM (
SELECT
  "combo"."listing_id" AS "combo_listing_id",
  "component"."listing_id" AS "component_listing_id",
  coalesce("combo"."registration_id" = "component"."registration_id", false) AS "same_registration",
  2 * 6371000 * asin(sqrt(
            pow(sin(radians("component"."location_lat" - "combo"."location_lat") / 2), 2)
            + cos(radians("combo"."location_lat")) * cos(radians("component"."location_lat"))
              * pow(sin(radians("component"."location_lng" - "combo"."location_lng") / 2), 2)
          )) AS "meters",
  "combo"."bedrooms" AS "combo_bedrooms",
  "component"."bedrooms" AS "component_bedrooms",
  regexp_matches("combo"."name", '(?i)\bcombo\b|compound|full (duplex|house|building|home)|entire (duplex|building)|entire apts|whole house|both units|\d+[ -]units?\b|two units|adjoining|houses in 1|double house') AS "combo_name_says_combo"
FROM "sized" "combo" JOIN "sized" "component"
          ON "component"."host_id" = "combo"."host_id"
            AND "component"."listing_id" <> "combo"."listing_id"
            AND "combo"."bedrooms" > "component"."bedrooms"
) "same_host" WHERE "same_host"."same_registration" OR "same_host"."meters" <= 500
),
"violations" AS (
SELECT
  "pairs"."combo_listing_id" AS "combo_listing_id",
  "pairs"."component_listing_id" AS "component_listing_id",
  count(*) FILTER (WHERE "component_night"."not_available" AND NOT "combo_night"."not_available") AS "violations"
FROM "pairs"
          JOIN "window_nights" "component_night" ON "component_night"."listing_id" = "pairs"."component_listing_id"
          JOIN "window_nights" "combo_night" ON "combo_night"."listing_night" = ("pairs"."combo_listing_id", "component_night"."night_date")
          GROUP BY "pairs"."combo_listing_id", "pairs"."component_listing_id"
),
"matched" AS (
SELECT
  "repeated"."combo_listing_id" AS "combo_listing_id",
  "repeated"."component_listing_id" AS "component_listing_id",
  count(*) AS "matched_stretches"
FROM (
SELECT
  "pairs"."combo_listing_id" AS "combo_listing_id",
  "pairs"."component_listing_id" AS "component_listing_id",
  "around"."stretch_start" AS "stretch_start"
FROM "pairs"
          JOIN (
SELECT
  "stretches"."listing_id" AS "listing_id",
  "stretches"."stretch_start" AS "stretch_start",
  "stretches"."stretch_end" AS "stretch_end",
  unnest(generate_series(
            "stretches"."stretch_start" - 1, "stretches"."stretch_end" + 1, INTERVAL 1 DAY
          ))::DATE AS "night_date"
FROM "stretches"
) "around" ON "around"."listing_id" = "pairs"."component_listing_id"
          JOIN "window_nights" "combo_night" ON "combo_night"."listing_night" = ("pairs"."combo_listing_id", "around"."night_date")
          GROUP BY "pairs"."combo_listing_id", "pairs"."component_listing_id", "around"."stretch_start", "around"."stretch_end"
          HAVING count(*) = "around"."stretch_end" - "around"."stretch_start" + 3
            AND bool_and("combo_night"."not_available"
              = ("combo_night"."night_date" BETWEEN "around"."stretch_start" AND "around"."stretch_end"))
) "repeated" GROUP BY "repeated"."combo_listing_id", "repeated"."component_listing_id"
),
"strong" AS (
SELECT
  "pairs"."combo_listing_id" AS "combo_listing_id",
  "pairs"."component_listing_id" AS "component_listing_id",
  "pairs"."same_registration" AS "same_registration",
  "pairs"."meters" AS "meters",
  "pairs"."combo_bedrooms" AS "combo_bedrooms",
  "pairs"."component_bedrooms" AS "component_bedrooms",
  "pairs"."combo_name_says_combo" AS "combo_name_says_combo",
  "violations"."violations" AS "violations",
  "matched"."matched_stretches" AS "matched_stretches"
FROM "pairs"
          JOIN "violations" ON "violations"."combo_listing_id" = "pairs"."combo_listing_id"
        AND "violations"."component_listing_id" = "pairs"."component_listing_id"
          JOIN "matched" ON "matched"."combo_listing_id" = "pairs"."combo_listing_id"
        AND "matched"."component_listing_id" = "pairs"."component_listing_id"
          WHERE "violations"."violations" <= 2
            AND ("matched"."matched_stretches" >= 2 OR "pairs"."same_registration" OR "pairs"."combo_name_says_combo")
)
SELECT
  "ranked"."combo_listing_id" AS "combo_listing_id",
  "ranked"."component_listing_id" AS "component_listing_id",
  "ranked"."same_registration" AS "same_registration",
  "ranked"."meters" AS "meters",
  "ranked"."combo_bedrooms" AS "combo_bedrooms",
  "ranked"."component_bedrooms" AS "component_bedrooms",
  "ranked"."combo_name_says_combo" AS "combo_name_says_combo",
  "ranked"."violations" AS "violations",
  "ranked"."matched_stretches" AS "matched_stretches"
FROM (
SELECT
  "strong"."combo_listing_id" AS "combo_listing_id",
  "strong"."component_listing_id" AS "component_listing_id",
  "strong"."same_registration" AS "same_registration",
  "strong"."meters" AS "meters",
  "strong"."combo_bedrooms" AS "combo_bedrooms",
  "strong"."component_bedrooms" AS "component_bedrooms",
  "strong"."combo_name_says_combo" AS "combo_name_says_combo",
  "strong"."violations" AS "violations",
  "strong"."matched_stretches" AS "matched_stretches",
  max("strong"."combo_bedrooms") OVER (PARTITION BY "strong"."component_listing_id") AS "biggest_combo_bedrooms"
FROM "strong"
) "ranked"
          WHERE "ranked"."combo_name_says_combo" OR "ranked"."combo_bedrooms" = "ranked"."biggest_combo_bedrooms";
--> statement-breakpoint
COMMENT ON VIEW "listing_components" IS 'Pairs of active listings where combo_listing_id covers component_listing_id, from the calendars: docs/research/combo-listings.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "parcel_addresses" AS
SELECT
  "a"."id" AS "parcel_id",
  "a"."street" AS "street",
  "a"."unit" AS "unit"
FROM (
WITH "typed" AS (
SELECT
  "x"."id" AS "id",
  "x"."address" AS "address"
FROM (
SELECT
  "p"."parcel_id" AS "id",
  "p"."parcel_address" AS "address"
FROM "property_parcels" "p"
) "x"
),
"abbreviated" AS (
SELECT
  "typed"."id" AS "id",
  regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(trim(regexp_replace(regexp_replace(upper("typed"."address"), '[.]', '', 'g'), '\s+', ' ', 'g')), '\bAVENUE\b', 'AVE', 'g'), '\b(STREET|STR)\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\b(CIRCLE|CR)\b', 'CIR', 'g'), '\bCOURT\b', 'CT', 'g'), '\bLANE\b', 'LN', 'g'), '\bPLACE\b', 'PL', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bAPARTMENT\b', 'APT', 'g'), '\bFIRST\b', '1ST', 'g'), '\bSECOND\b', '2ND', 'g'), '\bTHIRD\b', '3RD', 'g'), '(^|, )(\d+[A-Z]?(?: 1/2)?) (W|E|N|S)(?:EST|AST|ORTH|OUTH)\b', '\1\2 \3', 'g'), ' ,', ',', 'g') AS "address"
FROM "typed"
),
"parts" AS (
SELECT
  "abbreviated"."id" AS "id",
  nullif(regexp_extract("abbreviated"."address", '\b(?:ROOM|BEDROOM|RM)\s*:?\s*#?\s*([A-Z0-9-]+)', 1), '') AS "room",
  trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace("abbreviated"."address", ',?\s*\b(?:ROOM|BEDROOM|RM)\s*:?\s*#?\s*[A-Z0-9-]+', '', 'g'), ',?\s*\b(?:AK|ALASKA)\b,?\s*(?:\d{5}(?:-\d{4})?)?\s*(,|$)', '\1', 'g'), ',?\s*\b(?:ANCHORAGE|GIRDWOOD|EAGLE RIVER|CHUGIAK|INDIAN|BIRD CREEK|PETERS CREEK)\s*(,|$)', '\1', 'g'), '[,\s]+$', '')) AS "rest"
FROM "abbreviated"
),
"deduplicated" AS (
SELECT
  "parts"."id" AS "id",
  "parts"."room" AS "room",
  CASE WHEN len(string_split("parts"."rest", ', ')) > 1 AND starts_with(array_to_string(string_split("parts"."rest", ', ')[2:], ', '), string_split("parts"."rest", ', ')[1])
          THEN array_to_string(string_split("parts"."rest", ', ')[2:], ', ') ELSE "parts"."rest" END AS "rest"
FROM "parts"
),
"units" AS (
SELECT
  "deduplicated"."id" AS "id",
  "deduplicated"."room" AS "room",
  "deduplicated"."rest" AS "rest",
  coalesce(
          -- "Unit:APT 1", "Unit: 202"
          nullif(regexp_extract("deduplicated"."rest", '\bUNIT:\s*(?:[A-Z]+\s+)?([A-Z0-9-]+)$', 1), ''),
          -- "#501", "APT 3", "Unit 8"
          nullif(regexp_extract("deduplicated"."rest", '(?:#|\b(?:APT|UNIT|STE|SUITE)\b)\s*#?\s*([A-Z0-9-]+)$', 1), ''),
          -- "8027 LAKE OTIS, B"
          nullif(regexp_extract("deduplicated"."rest", ',\s*([A-Z0-9-]{1,5})$', 1), ''),
          -- "3130 LARK ST 6", "1336 W 11TH AVE A"
          nullif(regexp_extract("deduplicated"."rest", '\s(?:ST|AVE|RD|DR|LN|CIR|CT|LOOP|PL|WAY|BLVD|HWY|TER|TRL|PKWY|BAY)\s+([0-9]{1,4}[A-Z]?|[A-Z][0-9]?)$', 1), '')
        ) AS "unit"
FROM "deduplicated"
)
SELECT
  "units"."id" AS "id",
  nullif(trim(regexp_replace("units"."rest", '(,?\s*UNIT:.*|,?\s*(#|\b(APT|UNIT|STE|SUITE)\b).*|,\s*[A-Z0-9-]{1,5}|\s+'
    || coalesce("units"."unit", '@') || ')$', '')), '') AS "street",
  nullif(ltrim("units"."unit", '0'), '') AS "unit",
  "units"."room" AS "room"
FROM "units"
) "a";
--> statement-breakpoint
COMMENT ON VIEW "parcel_addresses" IS 'One row per parcel: parcel_address as street and unit, normalized as registration_addresses is.';
