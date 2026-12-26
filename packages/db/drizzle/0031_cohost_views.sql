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
  "counts"."listings_cohosted" AS "listings_cohosted"
FROM "counts"
          LEFT JOIN "account" ON "account"."host_profile_id" = "counts"."host_profile_id"
          LEFT JOIN "hosts" "h" ON "h"."host_id" = "account"."host_id" AND "h"."valid_to" IS NULL;
--> statement-breakpoint
COMMENT ON VIEW "host_profiles" IS 'One row per Airbnb host or co-host of a listing whose page was read since co-hosts were stored. Counts cover only listings inside the Muni. Nobody is both host and co-host of one listing, so the two counts add up to the listings a person has a hand in; adding them across people counts a listing once for each.';
--> statement-breakpoint
COMMENT ON COLUMN "host_profiles"."host_id" IS 'NULL for someone who only co-hosts.';
--> statement-breakpoint
COMMENT ON COLUMN "host_profiles"."listings_hosted" IS 'Active listings they are the primary host of.';
--> statement-breakpoint
COMMENT ON COLUMN "host_profiles"."listings_cohosted" IS 'Active listings they co-host.';
