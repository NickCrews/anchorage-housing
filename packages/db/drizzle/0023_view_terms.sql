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
"active" AS (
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
"active_counts" AS (
SELECT
  "active"."host_id" AS "host_id",
  "active"."scrape_date" AS "scrape_date",
  count(*) AS "listings_active"
FROM "active" WHERE "active"."host_id" IS NOT NULL GROUP BY "active"."host_id", "active"."scrape_date"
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
  coalesce("active_counts"."listings_active", 0)::INTEGER AS "listings_active",
  sum(coalesce("newly_seen"."listings_new", 0)) OVER (
            PARTITION BY "panel"."host_id" ORDER BY "panel"."scrape_date"
          )::INTEGER AS "listings_ever_seen"
FROM "panel"
          LEFT JOIN "active_counts"
            ON "active_counts"."host_id" = "panel"."host_id" AND "active_counts"."scrape_date" = "panel"."scrape_date"
          LEFT JOIN "newly_seen"
            ON "newly_seen"."host_id" = "panel"."host_id" AND "newly_seen"."scrape_date" = "panel"."scrape_date";
--> statement-breakpoint
COMMENT ON VIEW "host_listing_portfolios" IS 'Listings per Airbnb host account per scrape date: the host''s Anchorage listing portfolio. Counts only listings inside the Muni, so a host with 2 here and 40 elsewhere reads as 2 — their true portfolio is not recoverable from this database. No threshold marking a commercial host is stored.';
--> statement-breakpoint
COMMENT ON COLUMN "host_listing_portfolios"."listings_active" IS 'Listings held by this host that were active on scrape_date (seen within the retirement grace window ending that day).';
--> statement-breakpoint
COMMENT ON COLUMN "host_listing_portfolios"."listings_ever_seen" IS 'Distinct listings observed under this host on or before scrape_date, active or inactive.';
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
COMMENT ON VIEW "listings_active_with_host" IS 'listings_active plus the host''s name, tenure, and host_listing_portfolios counts as of the latest run. NULL when the host is unknown. Portfolio counts cover only listings inside the Muni.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "council_housing" AS
WITH "parcel_counts" AS (
SELECT
  "p"."community_council" AS "community_council",
  sum("p"."living_units")::INTEGER AS "living_units",
  count(*) FILTER (WHERE "p"."living_units" = 1 AND "p"."has_homeowner_exemption")::INTEGER AS "owner_occupied"
FROM "parcel_dwellings" "p" GROUP BY "p"."community_council"
),
"str_counts" AS (
SELECT
  "d"."community_council" AS "community_council",
  count(*) FILTER (WHERE "d"."str_status" = 'listed_whole')::INTEGER AS "listed_whole",
  count(*) FILTER (WHERE "d"."str_status" = 'listed_rooms')::INTEGER AS "listed_rooms",
  count(*) FILTER (WHERE "d"."str_status" = 'registered')::INTEGER AS "registered_only"
FROM "dwellings" "d" GROUP BY "d"."community_council"
)
SELECT
  coalesce("parcel_counts"."community_council", "str_counts"."community_council") AS "community_council",
  coalesce("parcel_counts"."living_units", 0) AS "living_units",
  coalesce("parcel_counts"."owner_occupied", 0) AS "owner_occupied",
  coalesce("str_counts"."listed_whole", 0) AS "listed_whole",
  coalesce("str_counts"."listed_rooms", 0) AS "listed_rooms",
  coalesce("str_counts"."registered_only", 0) AS "registered_only",
  round(coalesce("str_counts"."listed_whole", 0) / nullif("parcel_counts"."living_units", 0), 4) AS "share_listed_whole"
FROM "parcel_counts" FULL JOIN "str_counts" ON "str_counts"."community_council" = "parcel_counts"."community_council";
--> statement-breakpoint
COMMENT ON VIEW "council_housing" IS 'Dwellings by community council: living units on parcels, owner-occupied single-unit parcels, and STR dwellings listed whole, by room, or registered only.';
