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
COMMENT ON VIEW "host_listing_portfolios" IS 'Listings per Airbnb host account per scrape date: the Anchorage listing portfolio it is the primary host of. host_profile_portfolios adds the listings it co-hosts, for the dates co-hosts were read. Counts only listings inside the Muni, so a host with 2 here and 40 elsewhere reads as 2 — their true portfolio is not recoverable from this database. No threshold marking a commercial host is stored.';
--> statement-breakpoint
COMMENT ON COLUMN "host_listing_portfolios"."listings_active" IS 'Listings held by this host that were active on scrape_date (seen within the retirement grace window ending that day).';
--> statement-breakpoint
COMMENT ON COLUMN "host_listing_portfolios"."listings_ever_seen" IS 'Distinct listings observed under this host on or before scrape_date, active or inactive.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "host_profile_portfolios" AS
WITH "held" AS (
SELECT
  "o"."listing_id" AS "listing_id",
  "o"."scrape_date" AS "scrape_date",
  last_value(CASE WHEN "o"."cohosts" IS NOT NULL THEN {'hostProfileId': "o"."host_profile_id", 'cohosts': "o"."cohosts"} END IGNORE NULLS) OVER (
        PARTITION BY "o"."listing_id" ORDER BY "o"."scrape_date"
      )."hostProfileId" AS "host_profile_id",
  last_value(CASE WHEN "o"."cohosts" IS NOT NULL THEN {'hostProfileId': "o"."host_profile_id", 'cohosts': "o"."cohosts"} END IGNORE NULLS) OVER (
        PARTITION BY "o"."listing_id" ORDER BY "o"."scrape_date"
      )."cohosts" AS "cohosts"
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
  "held"."host_profile_id" AS "host_profile_id",
  "held"."cohosts" AS "cohosts"
FROM "run_dates"
          JOIN "held"
            ON "held"."scrape_date" BETWEEN "run_dates"."scrape_date" - INTERVAL 5 DAY
              AND "run_dates"."scrape_date"
          QUALIFY row_number() OVER (
            PARTITION BY "run_dates"."scrape_date", "held"."listing_id" ORDER BY "held"."scrape_date" DESC
          ) = 1
),
"roles" AS (
SELECT
  "active"."host_profile_id" AS "host_profile_id",
  "active"."scrape_date" AS "scrape_date",
  false AS "is_cohost"
FROM "active" WHERE "active"."host_profile_id" IS NOT NULL
UNION ALL
SELECT
  "cohosting"."cohost".host_profile_id AS "host_profile_id",
  "cohosting"."scrape_date" AS "scrape_date",
  true AS "is_cohost"
FROM (
SELECT
  "active"."scrape_date" AS "scrape_date",
  unnest("active"."cohosts") AS "cohost"
FROM "active"
) "cohosting"
)
SELECT
  "first"."host_profile_id" AS "host_profile_id",
  "run_dates"."scrape_date" AS "scrape_date",
  count(*) FILTER (WHERE NOT "roles"."is_cohost")::INTEGER AS "listings_hosted",
  count(*) FILTER (WHERE "roles"."is_cohost")::INTEGER AS "listings_cohosted",
  count("roles"."is_cohost")::INTEGER AS "listings_managed"
FROM (
SELECT
  "roles"."host_profile_id" AS "host_profile_id",
  min("roles"."scrape_date") AS "since"
FROM "roles" GROUP BY "roles"."host_profile_id"
) "first"
          JOIN "run_dates" ON "run_dates"."scrape_date" >= "first"."since"
          LEFT JOIN "roles"
            ON "roles"."host_profile_id" = "first"."host_profile_id" AND "roles"."scrape_date" = "run_dates"."scrape_date"
          GROUP BY "first"."host_profile_id", "run_dates"."scrape_date";
--> statement-breakpoint
COMMENT ON VIEW "host_profile_portfolios" IS 'Active listings per host or co-host per scrape date: their Anchorage listing portfolio, starting when co-hosts were first read. Counts only listings inside the Muni. Adding listings_managed across people counts a listing once for each of its host and co-hosts.';
--> statement-breakpoint
COMMENT ON COLUMN "host_profile_portfolios"."listings_hosted" IS 'Active listings they were the primary host of.';
--> statement-breakpoint
COMMENT ON COLUMN "host_profile_portfolios"."listings_cohosted" IS 'Active listings they co-hosted.';
--> statement-breakpoint
COMMENT ON COLUMN "host_profile_portfolios"."listings_managed" IS 'listings_hosted + listings_cohosted.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "listing_cohosts" AS
WITH "read" AS (
SELECT
  "o"."listing_id" AS "listing_id",
  "o"."scrape_date" AS "scrape_date",
  "o"."host_profile_id" AS "host_profile_id",
  "o"."cohosts" AS "cohosts"
FROM "airbnb_listing_observations" "o" WHERE "o"."cohosts" IS NOT NULL
      QUALIFY row_number() OVER (PARTITION BY "o"."listing_id" ORDER BY "o"."scrape_date" DESC) = 1
),
"account" AS (
SELECT
  "o"."host_profile_id" AS "host_profile_id",
  arg_max("o"."host_id", "o"."scrape_date") AS "host_id"
FROM "airbnb_listing_observations" "o" WHERE "o"."host_profile_id" IS NOT NULL AND "o"."host_id" IS NOT NULL GROUP BY "o"."host_profile_id"
),
"each" AS (
SELECT
  "read"."listing_id" AS "listing_id",
  "read"."scrape_date" AS "scrape_date",
  generate_subscripts("read"."cohosts", 1)::INTEGER AS "cohost_no",
  unnest("read"."cohosts") AS "cohost"
FROM "read"
)
SELECT
  "each"."listing_id" AS "listing_id",
  "each"."cohost_no" AS "cohost_no",
  "each"."cohost".host_profile_id AS "host_profile_id",
  "each"."cohost".name AS "name",
  "account"."host_id" AS "host_id",
  "each"."scrape_date" AS "read_date",
  "a"."is_active" AS "is_active"
FROM "each"
          JOIN "listing_activity" "a" ON "a"."listing_id" = "each"."listing_id"
          LEFT JOIN "account" ON "account"."host_profile_id" = "each"."cohost".host_profile_id;
--> statement-breakpoint
COMMENT ON VIEW "listing_cohosts" IS 'One row per listing and co-host, as the listing''s page last named them. A listing with no row has no co-host, or its page has not been read since co-hosts were stored: airbnb_listing_observations.cohosts is [] for the first and NULL for the second.';
--> statement-breakpoint
COMMENT ON COLUMN "listing_cohosts"."cohost_no" IS 'The co-host''s place in Airbnb''s order, from 1.';
--> statement-breakpoint
COMMENT ON COLUMN "listing_cohosts"."host_profile_id" IS 'airbnb.com/users/profile/<host_profile_id>. The same for a person on every listing they host or co-host.';
--> statement-breakpoint
COMMENT ON COLUMN "listing_cohosts"."host_id" IS 'Their host_id, when they are also the primary host of a listing we have read. NULL otherwise: Airbnb gives a co-host no account id.';
--> statement-breakpoint
COMMENT ON COLUMN "listing_cohosts"."read_date" IS 'When the page was last read.';
--> statement-breakpoint
COMMENT ON COLUMN "listing_cohosts"."is_active" IS 'Whether the listing is active.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "host_profiles" AS
WITH "read" AS (
SELECT
  "o"."listing_id" AS "listing_id",
  "o"."scrape_date" AS "scrape_date",
  "o"."host_profile_id" AS "host_profile_id",
  "o"."cohosts" AS "cohosts"
FROM "airbnb_listing_observations" "o" WHERE "o"."cohosts" IS NOT NULL
      QUALIFY row_number() OVER (PARTITION BY "o"."listing_id" ORDER BY "o"."scrape_date" DESC) = 1
),
"account" AS (
SELECT
  "o"."host_profile_id" AS "host_profile_id",
  arg_max("o"."host_id", "o"."scrape_date") AS "host_id"
FROM "airbnb_listing_observations" "o" WHERE "o"."host_profile_id" IS NOT NULL AND "o"."host_id" IS NOT NULL GROUP BY "o"."host_profile_id"
),
"roles" AS (
SELECT
  "read"."host_profile_id" AS "host_profile_id",
  NULL::VARCHAR AS "cohost_name",
  "read"."scrape_date" AS "read_date",
  "a"."is_active" AS "is_active",
  false AS "is_cohost"
FROM "read" JOIN "listing_activity" "a" ON "a"."listing_id" = "read"."listing_id" WHERE "read"."host_profile_id" IS NOT NULL
UNION ALL
SELECT
  "c"."host_profile_id" AS "host_profile_id",
  "c"."name" AS "cohost_name",
  "c"."read_date" AS "read_date",
  "c"."is_active" AS "is_active",
  true AS "is_cohost"
FROM "listing_cohosts" "c"
),
"counts" AS (
SELECT
  "roles"."host_profile_id" AS "host_profile_id",
  arg_max("roles"."cohost_name", "roles"."read_date") AS "cohost_name",
  count(*) FILTER (WHERE "roles"."is_active" AND NOT "roles"."is_cohost")::INTEGER AS "listings_hosted",
  count(*) FILTER (WHERE "roles"."is_active" AND "roles"."is_cohost")::INTEGER AS "listings_cohosted"
FROM "roles" GROUP BY "roles"."host_profile_id"
)
SELECT
  "counts"."host_profile_id" AS "host_profile_id",
  "account"."host_id" AS "host_id",
  coalesce("h"."name", "counts"."cohost_name") AS "name",
  "counts"."listings_hosted" AS "listings_hosted",
  "counts"."listings_cohosted" AS "listings_cohosted",
  "counts"."listings_hosted" + "counts"."listings_cohosted" AS "listings_managed"
FROM "counts"
          LEFT JOIN "account" ON "account"."host_profile_id" = "counts"."host_profile_id"
          LEFT JOIN "hosts" "h" ON "h"."host_id" = "account"."host_id" AND "h"."valid_to" IS NULL;
--> statement-breakpoint
COMMENT ON VIEW "host_profiles" IS 'One row per Airbnb host or co-host of a listing whose page was read since co-hosts were stored. Counts cover only listings inside the Muni. Nobody is both host and co-host of one listing, and both are equal evidence of managing it, so listings_managed is the person''s Anchorage listing portfolio; adding it across people counts a listing once for each.';
--> statement-breakpoint
COMMENT ON COLUMN "host_profiles"."host_id" IS 'NULL for someone who only co-hosts.';
--> statement-breakpoint
COMMENT ON COLUMN "host_profiles"."listings_hosted" IS 'Active listings they are the primary host of.';
--> statement-breakpoint
COMMENT ON COLUMN "host_profiles"."listings_cohosted" IS 'Active listings they co-host.';
--> statement-breakpoint
COMMENT ON COLUMN "host_profiles"."listings_managed" IS 'listings_hosted + listings_cohosted.';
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
  "p"."listings_ever_seen" AS "host_listings_ever_seen",
  greatest("p"."listings_active", "by_host"."listings_managed", "by_cohost"."listings_managed")::INTEGER AS "most_listings_managed"
FROM "listings_active" "l"
        LEFT JOIN "hosts" "h" ON "h"."host_id" = "l"."host_id" AND "h"."valid_to" IS NULL
        LEFT JOIN "host_listing_portfolios" "p" ON "p"."host_id" = "l"."host_id" AND "p"."scrape_date" = (SELECT "latest_scrape_date"."scrape_date" FROM "latest_scrape_date")
        LEFT JOIN (
SELECT
  "hp"."host_id" AS "host_id",
  max("hp"."listings_managed") AS "listings_managed"
FROM "host_profiles" "hp" WHERE "hp"."host_id" IS NOT NULL GROUP BY "hp"."host_id"
) "by_host" ON "by_host"."host_id" = "l"."host_id"
        LEFT JOIN (
SELECT
  "c"."listing_id" AS "listing_id",
  max("hp"."listings_managed") AS "listings_managed"
FROM "listing_cohosts" "c" JOIN "host_profiles" "hp" ON "hp"."host_profile_id" = "c"."host_profile_id" GROUP BY "c"."listing_id"
) "by_cohost" ON "by_cohost"."listing_id" = "l"."listing_id";
--> statement-breakpoint
COMMENT ON VIEW "listings_active_with_host" IS 'listings_active plus the host''s name, tenure, and host_listing_portfolios counts as of the latest run. NULL when the host is unknown. Portfolio counts cover only listings inside the Muni.';
--> statement-breakpoint
COMMENT ON COLUMN "listings_active_with_host"."host_listings_active" IS 'Active listings the host is the primary host of.';
--> statement-breakpoint
COMMENT ON COLUMN "listings_active_with_host"."most_listings_managed" IS 'Active listings, hosted and co-hosted, of whichever of its host and co-hosts has the most: the size of the largest operation behind the listing.';
