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
  CASE WHEN "pp"."total_living_units" > 2 AND "pp"."land_use" IN ('Condo (Fee simple)', 'Residential 1 Family')
    THEN 1 ELSE "pp"."total_living_units" END AS "parcel_living_units",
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
  sum(coalesce(CASE WHEN "p"."total_living_units" > 2 AND "p"."land_use" IN ('Condo (Fee simple)', 'Residential 1 Family')
    THEN 1 ELSE "p"."total_living_units" END, 0))::INTEGER AS "living_units",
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
CREATE OR REPLACE VIEW "state_entity_names" AS
WITH "filed" AS (
SELECT
  "se"."entity_number" AS "entity_number",
  nullif(array_to_string(list_sort(list_distinct(string_split(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("se"."legal_name"), '[''’]', '', 'g'), '\d+(\.\d+)?\s*%\s*(EACH\b|EA\b)?', ' ', 'g'), '%.*$', '', 'g'), '\bPMB\s*#?\s*\S+', ' ', 'g'), '\(TOD\)', ' ', 'g'), '[^A-Z0-9& ]', ' ', 'g'), '\bL L C\b|\bLIMITED LIABILITY (COMPANY|CO)\b|\bLTD LIABILITY (COMPANY|CO)\b', 'LLC', 'g'), '\bINCORPORATED\b', 'INC', 'g'), '\bCORPORATION\b', 'CORP', 'g'), '\bCOMPANY\b', 'CO', 'g'), '\b(THE|AND)\b|&', ' ', 'g'), '\s+', ' ', 'g')), ' '))), ' '), '') AS "name_key"
FROM "state_entities" "se" WHERE "se"."entity_type" NOT IN ('Business Name Registration', 'Name Reservation', 'Foreign Corporate Name Registration')
)
SELECT
  "filed"."name_key" AS "name_key",
  any_value("filed"."entity_number") AS "entity_number"
FROM "filed" WHERE "filed"."name_key" IS NOT NULL GROUP BY "filed"."name_key" HAVING count(*) = 1;
--> statement-breakpoint
COMMENT ON VIEW "state_entity_names" IS 'The State''s company filing with each legal name (by entity_name_key), for names only one company has.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "entity_filings" AS
WITH "names" AS (
SELECT
  "c"."entity_id" AS "entity_id",
  nullif(array_to_string(list_sort(list_distinct(string_split(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("c"."name"), '[''’]', '', 'g'), '\d+(\.\d+)?\s*%\s*(EACH\b|EA\b)?', ' ', 'g'), '%.*$', '', 'g'), '\bPMB\s*#?\s*\S+', ' ', 'g'), '\(TOD\)', ' ', 'g'), '[^A-Z0-9& ]', ' ', 'g'), '\bL L C\b|\bLIMITED LIABILITY (COMPANY|CO)\b|\bLTD LIABILITY (COMPANY|CO)\b', 'LLC', 'g'), '\bINCORPORATED\b', 'INC', 'g'), '\bCORPORATION\b', 'CORP', 'g'), '\bCOMPANY\b', 'CO', 'g'), '\b(THE|AND)\b|&', ' ', 'g'), '\s+', ' ', 'g')), ' '))), ' '), '') AS "name_key"
FROM "curated_entities" "c" WHERE "c"."kind" = 'company'
UNION
SELECT
  "d"."entity_id" AS "entity_id",
  "d"."name_key" AS "name_key"
FROM "entity_decisions" "d" JOIN "curated_entities" "c" ON "c"."entity_id" = "d"."entity_id" WHERE "c"."kind" = 'company' AND "d"."verdict" = 'is'
)
SELECT DISTINCT
  "names"."entity_id" AS "entity_id",
  "n"."entity_number" AS "entity_number"
FROM "names" JOIN "state_entity_names" "n" ON "n"."name_key" = "names"."name_key";
--> statement-breakpoint
COMMENT ON VIEW "entity_filings" IS 'The State''s filings (state_entities) of each company in entities, matched by name.';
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
  sum(coalesce(CASE WHEN "p"."total_living_units" > 2 AND "p"."land_use" IN ('Condo (Fee simple)', 'Residential 1 Family')
    THEN 1 ELSE "p"."total_living_units" END, 0))::INTEGER AS "living_units",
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
CREATE OR REPLACE VIEW "entity_places" AS
WITH "voters" AS (
SELECT
  "e"."entity_id" AS "entity_id",
  "e"."residence_private" AS "confidential",
  regexp_replace(regexp_replace(upper("v"."residence_address"), '\bLP\b', 'LOOP', 'g'), '\bWY\b', 'WAY', 'g') AS "residence",
  "v"."residence_city" AS "residence_city",
  "v"."mailing_address1" AS "mail",
  "v"."mailing_city" AS "mail_city",
  "v"."mailing_state" AS "mail_state",
  "v"."list_date"::VARCHAR AS "list_date"
FROM "entity_voters" "e" JOIN "state_voters" "v" ON "v"."voter_id" = "e"."voter_id"
),
"addresses" AS (
SELECT
  "voters"."entity_id" AS "entity_id",
  'voter_residence' AS "basis",
  CASE WHEN NOT "voters"."confidential" THEN "voters"."residence" END AS "line",
  "voters"."residence_city" AS "city",
  'AK' AS "state",
  "voters"."list_date" AS "record_key"
FROM "voters"
UNION ALL
SELECT
  "voters"."entity_id" AS "entity_id",
  'voter_mail' AS "basis",
  "voters"."mail" AS "line",
  "voters"."mail_city" AS "city",
  "voters"."mail_state" AS "state",
  "voters"."list_date" AS "record_key"
FROM "voters" WHERE NOT "voters"."confidential"
UNION ALL
SELECT
  "l"."entity_id" AS "entity_id",
  'owner_mail' AS "basis",
  "p"."owner_address" AS "line",
  "p"."owner_city" AS "city",
  "p"."owner_state" AS "state",
  "p"."parcel_id" AS "record_key"
FROM "entity_mention_links" "l" JOIN "property_parcels" "p" ON "p"."parcel_id" = "l"."record_key"
            WHERE "l"."source" = 'property_parcels' AND "l"."entity_id" IS NOT NULL
UNION ALL
SELECT
  "l"."entity_id" AS "entity_id",
  'license_office' AS "basis",
  "b"."physical_line1" AS "line",
  "b"."physical_city" AS "city",
  "b"."physical_state" AS "state",
  "b"."license_number" AS "record_key"
FROM "entity_mention_links" "l" JOIN "state_business_licenses" "b" ON "b"."license_number" = "l"."record_key"
      WHERE "l"."source" = 'state_business_licenses' AND "l"."entity_id" IS NOT NULL
UNION ALL
SELECT
  "l"."entity_id" AS "entity_id",
  'license_mail' AS "basis",
  "b"."mailing_line1" AS "line",
  "b"."mailing_city" AS "city",
  "b"."mailing_state" AS "state",
  "b"."license_number" AS "record_key"
FROM "entity_mention_links" "l" JOIN "state_business_licenses" "b" ON "b"."license_number" = "l"."record_key"
      WHERE "l"."source" = 'state_business_licenses' AND "l"."entity_id" IS NOT NULL
),
"keyed" AS (
SELECT
  "addresses"."entity_id" AS "entity_id",
  "addresses"."basis" AS "basis",
  "addresses"."line" AS "line",
  "addresses"."city" AS "city",
  "addresses"."state" AS "state",
  "addresses"."record_key" AS "record_key",
  CASE WHEN upper(trim("addresses"."city")) IN ('ANCHORAGE', 'EAGLE RIVER', 'CHUGIAK', 'GIRDWOOD', 'INDIAN', 'BIRD CREEK', 'PETERS CREEK', 'EKLUTNA', 'JBER')
            THEN CASE WHEN nullif(trim("addresses"."line"), '') IS NULL THEN ''
    ELSE trim(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("addresses"."line"), '[.,#]', ' ', 'g'), '\bP\s*O\s*BOX\b|\bPOST OFFICE BOX\b', 'PO BOX', 'g'), '\bAVENUE\b', 'AVE', 'g'), '\bSTREET\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bCIRCLE\b', 'CIR', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bLANE\b', 'LN', 'g'), '\bCOURT\b', 'CT', 'g'), '\bPLACE\b', 'PL', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\bTERRACE\b', 'TER', 'g'), '\bNORTHEAST\b', 'NE', 'g'), '\bNORTHWEST\b', 'NW', 'g'), '\bSOUTHEAST\b', 'SE', 'g'), '\bSOUTHWEST\b', 'SW', 'g'), '\bNORTH\b', 'N', 'g'), '\bSOUTH\b', 'S', 'g'), '\bEAST\b', 'E', 'g'), '\bWEST\b', 'W', 'g'), '\b(SUITE|STE|UNIT|APT|APARTMENT|NO)\b', ' ', 'g'), '\s+', ' ', 'g')) || ' ' || coalesce(left(regexp_replace(NULL, '[^0-9]', '', 'g'), 5), '') || coalesce(' PMB ' || NULL, '')) END END AS "street_key"
FROM "addresses"
),
"streets" AS (
SELECT
  CASE WHEN nullif(trim("p"."parcel_address"), '') IS NULL THEN ''
    ELSE trim(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("p"."parcel_address"), '[.,#]', ' ', 'g'), '\bP\s*O\s*BOX\b|\bPOST OFFICE BOX\b', 'PO BOX', 'g'), '\bAVENUE\b', 'AVE', 'g'), '\bSTREET\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bCIRCLE\b', 'CIR', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bLANE\b', 'LN', 'g'), '\bCOURT\b', 'CT', 'g'), '\bPLACE\b', 'PL', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\bTERRACE\b', 'TER', 'g'), '\bNORTHEAST\b', 'NE', 'g'), '\bNORTHWEST\b', 'NW', 'g'), '\bSOUTHEAST\b', 'SE', 'g'), '\bSOUTHWEST\b', 'SW', 'g'), '\bNORTH\b', 'N', 'g'), '\bSOUTH\b', 'S', 'g'), '\bEAST\b', 'E', 'g'), '\bWEST\b', 'W', 'g'), '\b(SUITE|STE|UNIT|APT|APARTMENT|NO)\b', ' ', 'g'), '\s+', ' ', 'g')) || ' ' || coalesce(left(regexp_replace(NULL, '[^0-9]', '', 'g'), 5), '') || coalesce(' PMB ' || NULL, '')) END AS "street_key",
  "p"."community_council" AS "community_council"
FROM "property_parcels" "p" WHERE split_part(trim("p"."parcel_address"), ' ', 1) IN (SELECT split_part(trim("keyed"."street_key"), ' ', 1) FROM "keyed")
),
"councils" AS (
SELECT
  "streets"."street_key" AS "street_key",
  any_value("streets"."community_council") AS "community_council"
FROM "streets" WHERE "streets"."street_key" <> '' GROUP BY "streets"."street_key"
          HAVING count(DISTINCT "streets"."community_council") = 1
),
"located" AS (
SELECT
  "keyed"."entity_id" AS "entity_id",
  "keyed"."basis" AS "basis",
  CASE WHEN nullif(trim("keyed"."city"), '') IS NOT NULL THEN concat_ws(', ', nullif(array_to_string(list_transform(list_filter(string_split_regex(lower("keyed"."city"), '\s+'), lambda w: w <> ''), lambda w: CASE
      WHEN w IN ('apo', 'fpo', 'dpo', 'jber') THEN upper(w)
      WHEN regexp_matches(w, '^mc[a-z]{3}') THEN 'Mc' || upper(w[3]) || w[4:]
      ELSE upper(w[1]) || w[2:]
    END), ' '), ''),
    upper(trim("keyed"."state"))) END AS "place",
  CASE WHEN NOT "keyed"."entity_id" IN (SELECT "voters"."entity_id" FROM "voters" WHERE "voters"."confidential") THEN coalesce("whole"."community_council", "building"."community_council") END AS "community_council",
  "keyed"."basis" = 'voter_residence' AND "keyed"."entity_id" IN (SELECT "voters"."entity_id" FROM "voters" WHERE "voters"."confidential") AS "confidential",
  "keyed"."record_key" AS "record_key"
FROM "keyed"
          LEFT JOIN "councils" "whole" ON "whole"."street_key" = "keyed"."street_key"
          LEFT JOIN "councils" "building" ON "building"."street_key" = regexp_replace("keyed"."street_key", ' [^ ]+$', '')
)
SELECT
  "located"."entity_id" AS "entity_id",
  "located"."basis" AS "basis",
  "located"."place" AS "place",
  "located"."community_council" AS "community_council",
  "located"."confidential" AS "confidential",
  list(DISTINCT "located"."record_key" ORDER BY "located"."record_key") AS "record_keys"
FROM "located" WHERE "located"."place" IS NOT NULL OR "located"."confidential" GROUP BY ALL;
--> statement-breakpoint
COMMENT ON VIEW "entity_places" IS 'Where each entity lives, works or gets mail, no finer than a community council or a city: a row per entity, basis (voter_residence, voter_mail, owner_mail, license_office, license_mail) and place.';
--> statement-breakpoint
COMMENT ON COLUMN "entity_places"."community_council" IS 'The council of the parcel at the address, in the Muni. NULL for a post office box, an address outside the Muni or one no parcel has.';
--> statement-breakpoint
COMMENT ON COLUMN "entity_places"."confidential" IS 'The voter list withholds this residence, so place is NULL.';
--> statement-breakpoint
COMMENT ON COLUMN "entity_places"."record_keys" IS 'What the address is on: parcels for owner_mail, state business licenses for license_office and license_mail, and the date of the list for a voter.';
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
  CASE WHEN upper("matched"."residence_address") = 'PRIVATE' THEN NULL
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
CREATE OR REPLACE VIEW "parcel_owner_officials" AS
WITH RECURSIVE "filed" AS (
SELECT
  "se"."entity_number" AS "entity_number",
  "se"."legal_name" AS "legal_name"
FROM "state_entities" "se"
),
"named" AS (
SELECT
  "state_entity_names"."name_key" AS "name_key",
  "state_entity_names"."entity_number" AS "entity_number"
FROM "state_entity_names"
),
"officials" AS (
SELECT
  "o"."parent_entity_number" AS "company_number",
  trim(concat_ws(' ', "o"."official_first_name", "o"."official_last_or_entity_name")) AS "name",
  "o"."official_first_name" IS NOT NULL AS "filed_as_person",
  max("o"."official_entity_number") AS "own_number",
  list(DISTINCT "o"."official_title" ORDER BY "o"."official_title") AS "titles"
FROM "state_entity_officials" "o"
          WHERE "o"."official_title" NOT IN ('Registered Agent', 'Organizer', 'Incorporator', 'Alien Affiliate') AND "o"."official_last_or_entity_name" IS NOT NULL
          GROUP BY 1, 2, 3
),
"company_officials" AS (
SELECT
  "officials"."name" AS "name",
  "officials"."own_number" AS "own_number",
  nullif(array_to_string(list_sort(list_distinct(string_split(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("officials"."name"), '[''’]', '', 'g'), '\d+(\.\d+)?\s*%\s*(EACH\b|EA\b)?', ' ', 'g'), '%.*$', '', 'g'), '\bPMB\s*#?\s*\S+', ' ', 'g'), '\(TOD\)', ' ', 'g'), '[^A-Z0-9& ]', ' ', 'g'), '\bL L C\b|\bLIMITED LIABILITY (COMPANY|CO)\b|\bLTD LIABILITY (COMPANY|CO)\b', 'LLC', 'g'), '\bINCORPORATED\b', 'INC', 'g'), '\bCORPORATION\b', 'CORP', 'g'), '\bCOMPANY\b', 'CO', 'g'), '\b(THE|AND)\b|&', ' ', 'g'), '\s+', ' ', 'g')), ' '))), ' '), '') AS "name_key"
FROM "officials" WHERE NOT "officials"."filed_as_person" GROUP BY ALL
),
"parents" AS (
SELECT
  "officials"."company_number" AS "company_number",
  "officials"."name" AS "name",
  coalesce("company_officials"."own_number", "named"."entity_number") AS "parent_number"
FROM "officials"
          JOIN "company_officials" ON "company_officials"."name" = "officials"."name"
            AND "company_officials"."own_number" IS NOT DISTINCT FROM "officials"."own_number"
          LEFT JOIN "named" ON "named"."name_key" = "company_officials"."name_key"
          WHERE NOT "officials"."filed_as_person"
            AND coalesce("company_officials"."own_number", "named"."entity_number") IN (
              SELECT "officials"."company_number" FROM "officials")
),
"owners" AS (
SELECT
  "m"."record_key" AS "parcel_id",
  "m"."name" AS "owner_name",
  "named"."entity_number" AS "entity_number"
FROM "entity_mentions" "m" JOIN "named" ON "named"."name_key" = "m"."name_key" WHERE "m"."source" = 'property_parcels'
),
"reach" AS (
SELECT DISTINCT
  "owners"."entity_number" AS "entity_number",
  "owners"."entity_number" AS "company_number",
  ["owners"."entity_number"] AS "numbers",
  []::VARCHAR[] AS "through"
FROM "owners"
UNION ALL
SELECT
  "reach"."entity_number" AS "entity_number",
  "parents"."parent_number" AS "company_number",
  list_append("reach"."numbers", "parents"."parent_number") AS "numbers",
  list_append("reach"."through", "parents"."name") AS "through"
FROM "reach" JOIN "parents" ON "parents"."company_number" = "reach"."company_number"
            WHERE NOT list_contains("reach"."numbers", "parents"."parent_number") AND len("reach"."through") < 6
),
"found" AS (
SELECT
  "reach"."entity_number" AS "entity_number",
  "officials"."name" AS "name",
  "officials"."filed_as_person" AS "filed_as_person",
  "officials"."titles" AS "titles",
  "reach"."through" AS "through"
FROM "reach" JOIN "officials" ON "officials"."company_number" = "reach"."company_number"
          WHERE "officials"."filed_as_person" OR NOT EXISTS (
            SELECT 1 FROM "parents"
            WHERE "parents"."company_number" = "officials"."company_number" AND "parents"."name" = "officials"."name")
          QUALIFY row_number() OVER (
            PARTITION BY "reach"."entity_number", upper("officials"."name")
            ORDER BY len("reach"."through"), "reach"."through", "officials"."name") = 1
)
SELECT
  "owners"."parcel_id" AS "parcel_id",
  "owners"."owner_name" AS "owner_name",
  "owners"."entity_number" AS "entity_number",
  "filed"."legal_name" AS "company_name",
  "found"."name" AS "official_name",
  "found"."filed_as_person" AS "filed_as_person",
  "found"."titles" AS "titles",
  "found"."through" AS "through"
FROM "owners" JOIN "filed" ON "filed"."entity_number" = "owners"."entity_number"
          JOIN "found" ON "found"."entity_number" = "owners"."entity_number";
--> statement-breakpoint
COMMENT ON VIEW "parcel_owner_officials" IS 'One row per parcel owned by a company and member, manager, officer or partner of it in the State''s filings, following parent companies to the people behind them.';
--> statement-breakpoint
COMMENT ON COLUMN "parcel_owner_officials"."filed_as_person" IS 'Whether the filing gives a first name. Where false, the official is mostly a company or trust whose own officials the filings do not give, but some filers put a person’s whole name in one field.';
--> statement-breakpoint
COMMENT ON COLUMN "parcel_owner_officials"."titles" IS 'The titles held at the owner, or at the last company in through.';
--> statement-breakpoint
COMMENT ON COLUMN "parcel_owner_officials"."through" IS 'The parent companies between the owner and the official, nearest the owner first; empty for an official of the owner itself.';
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
            WHERE "decided"."source" = "rule_rows"."source" AND "decided"."source_id" = "rule_rows"."source_id" AND "decided"."verdict" = 'is' AND "rule_rows"."source" <> 'parcel'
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
  list(DISTINCT "a"."street") FILTER (WHERE "a"."street" IS NOT NULL) AS "streets",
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
"known" AS (
SELECT DISTINCT
  "members"."dwelling_id" AS "dwelling_id"
FROM "members" WHERE "members"."source" <> 'parcel' OR "members"."rule" = 'decision'
),
"core" AS (
SELECT
  "i"."dwelling_id" AS "dwelling_id",
  "i"."created_on" AS "created_on",
  "i"."created_by" AS "created_by",
  coalesce("corrected"."street", "i"."street", CASE WHEN len("regs"."streets") = 1 THEN "regs"."streets"[1] END) AS "street",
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
  NOT "i"."curated" AND "corrected"."dwelling_id" IS NULL AND "known"."dwelling_id" IS NULL AS "counted_only",
  coalesce("corrected"."fields", []) AS "corrected_fields",
  "i"."note" AS "note"
FROM "dwelling_identities" "i"
          LEFT JOIN "corrected" ON "corrected"."dwelling_id" = "i"."dwelling_id"
          LEFT JOIN "regs" ON "regs"."dwelling_id" = "i"."dwelling_id"
          LEFT JOIN "lists" ON "lists"."dwelling_id" = "i"."dwelling_id"
          LEFT JOIN "parcel_members" ON "parcel_members"."dwelling_id" = "i"."dwelling_id"
          LEFT JOIN "known" ON "known"."dwelling_id" = "i"."dwelling_id"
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
  coalesce("core"."street", "pa"."street") || coalesce(' #' || "core"."unit", '') AS "address",
  coalesce("core"."street", "pa"."street") AS "street",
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
  CASE WHEN "p"."total_living_units" > 2 AND "p"."land_use" IN ('Condo (Fee simple)', 'Residential 1 Family')
    THEN 1 ELSE "p"."total_living_units" END AS "parcel_living_units",
  "core"."counted_only" AS "counted_only",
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
          LEFT JOIN "parcel_addresses" "pa" ON "pa"."parcel_id" = "core"."parcel_id"
          LEFT JOIN "entity_ids" ON "entity_ids"."dwelling_id" = "core"."dwelling_id";
--> statement-breakpoint
COMMENT ON VIEW "dwellings" IS 'One row per dwelling not merged into another, with members or created by hand: its address and parcel with corrections applied, its members, its STR status (listed_whole, listed_rooms, registered, none), bedrooms from its own entire-home listings, its parcel''s facts and owner of record, and the entities linked to its owner, registrants and hosts. counted_only: nothing but the Muni''s count of living units says it exists, so on a parcel with several, which of them it is is not known.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "parcel_dwellings" AS
WITH "d" AS (
SELECT
  "w"."parcel_id" AS "parcel_id",
  count(*)::INTEGER AS "dwellings",
  count(*) FILTER (WHERE "w"."counted_only")::INTEGER AS "dwellings_counted_only",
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
  CASE WHEN "p"."total_living_units" > 2 AND "p"."land_use" IN ('Condo (Fee simple)', 'Residential 1 Family')
    THEN 1 ELSE "p"."total_living_units" END AS "living_units",
  coalesce("p"."exemption_types_all" ILIKE '%OWNERS PRIMARY RESIDENCE%', false) AS "has_homeowner_exemption",
  coalesce("d"."dwellings", 0) AS "dwellings",
  coalesce("d"."dwellings_counted_only", 0) AS "dwellings_counted_only",
  coalesce("d"."listed_whole", 0) AS "listed_whole",
  coalesce("d"."listed_rooms", 0) AS "listed_rooms",
  coalesce("d"."registered_only", 0) AS "registered_only",
  greatest(coalesce(CASE WHEN "p"."total_living_units" > 2 AND "p"."land_use" IN ('Condo (Fee simple)', 'Residential 1 Family')
    THEN 1 ELSE "p"."total_living_units" END, 0) - coalesce("d"."dwellings", 0), 0) AS "dwellings_unidentified",
  greatest(coalesce("d"."dwellings", 0) - coalesce(CASE WHEN "p"."total_living_units" > 2 AND "p"."land_use" IN ('Condo (Fee simple)', 'Residential 1 Family')
    THEN 1 ELSE "p"."total_living_units" END, 0), 0) AS "dwellings_over",
  coalesce("d"."dwelling_ids", []) AS "dwelling_ids"
FROM "property_parcels" "p" LEFT JOIN "d" ON "d"."parcel_id" = "p"."parcel_id";
--> statement-breakpoint
COMMENT ON VIEW "parcel_dwellings" IS 'One row per parcel: living units, homeowner exemption, the dwellings on it by STR status, how many of them only the Muni''s count says exist (dwellings_counted_only), and how many living units have no dwelling (dwellings_unidentified).';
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
COMMENT ON VIEW "council_housing" IS 'Dwellings by community council: living units on parcels, owner-occupied single-unit parcels, and STR dwellings listed whole, by room, or registered only.';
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
  "dwellings"."counted_only" AS "counted_only",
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
  "i"."dwelling_id" AS "dwelling_id",
  "i"."parcel_id" AS "parcel_id"
FROM "dwelling_identities" "i" WHERE "i"."dwelling_id" NOT IN (SELECT "dwellings"."dwelling_id" FROM "dwellings")
),
"last_members" AS (
SELECT
  "a"."dwelling_id" AS "dwelling_id",
  "a"."source" AS "source",
  "a"."source_id" AS "source_id"
FROM "dwelling_assignments" "a"
          WHERE "a"."dwelling_id" IN (SELECT "gone"."dwelling_id" FROM "gone") AND "a"."relation" = 'is' AND "a"."source" <> 'parcel'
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
  CASE WHEN "t"."merged_into" IS NOT NULL THEN 'merged'
            WHEN "now_in"."redirect_to" IS NULL AND "gone"."dwelling_id" IN (SELECT "a"."dwelling_id" FROM "dwelling_assignments" "a" WHERE "a"."source" = 'parcel') THEN 'retired'
            ELSE 'emptied' END AS "reason",
  "gone"."parcel_id" AS "parcel_id"
FROM "gone"
          LEFT JOIN "dwelling_merge_targets" "t" ON "t"."dwelling_id" = "gone"."dwelling_id"
          LEFT JOIN "now_in" ON "now_in"."dwelling_id" = "gone"."dwelling_id";
--> statement-breakpoint
COMMENT ON VIEW "dwelling_redirects" IS 'One row per dwelling id dwellings does not show: redirect_to is the dwelling it was merged into (reason merged) or where most of its last registrations and listings now are (emptied). A dwelling is retired when only the parcel said it existed and the Muni counts fewer living units there: no redirect_to, and parcel_id has the parcel.';
