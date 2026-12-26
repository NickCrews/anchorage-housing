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
--> statement-breakpoint
CREATE OR REPLACE VIEW "name_facts" AS
SELECT
  "n"."name_key" AS "name_key",
  "n"."address_key" AS "address_key",
  "n"."verdict" AS "verdict",
  "n"."linked_id" AS "linked_id",
  "n"."example_name" AS "example_name",
  "n"."example_address" AS "example_address",
  "n"."decided_on" AS "decided_on",
  "n"."decided_by" AS "decided_by",
  "n"."note" AS "note"
FROM "curated_name_links" "n"
UNION ALL
SELECT
  ('AIRBNB HOST ' || "h"."host_id"::VARCHAR) AS "name_key",
  '' AS "address_key",
  "h"."verdict" AS "verdict",
  "h"."linked_id" AS "linked_id",
  NULL AS "example_name",
  NULL AS "example_address",
  "h"."decided_on" AS "decided_on",
  "h"."decided_by" AS "decided_by",
  "h"."note" AS "note"
FROM "curated_host_links" "h"
UNION ALL
SELECT
  coalesce(('AIRBNB HOST ' || "account"."host_id"::VARCHAR), 'AIRBNB COHOST ' || "c"."host_profile_id"::VARCHAR) AS "name_key",
  '' AS "address_key",
  "c"."verdict" AS "verdict",
  "c"."linked_id" AS "linked_id",
  NULL AS "example_name",
  NULL AS "example_address",
  "c"."decided_on" AS "decided_on",
  "c"."decided_by" AS "decided_by",
  "c"."note" AS "note"
FROM "curated_cohost_links" "c" LEFT JOIN (
SELECT
  "o"."host_profile_id" AS "host_profile_id",
  arg_max("o"."host_id", "o"."scrape_date") AS "host_id"
FROM "airbnb_listing_observations" "o" WHERE "o"."host_profile_id" IS NOT NULL AND "o"."host_id" IS NOT NULL GROUP BY "o"."host_profile_id"
) "account" ON "account"."host_profile_id" = "c"."host_profile_id"
UNION ALL
SELECT
  "i"."name_key" AS "name_key",
  '' AS "address_key",
  'is' AS "verdict",
  'nobody' AS "linked_id",
  NULL AS "example_name",
  NULL AS "example_address",
  "i"."decided_on" AS "decided_on",
  "i"."decided_by" AS "decided_by",
  "i"."note" AS "note"
FROM "curated_ignored_names" "i";
--> statement-breakpoint
COMMENT ON VIEW "name_facts" IS 'What reviewers found about who a name is: the person or organization (linked_id) that an evidence key names, alone (''is'') or among others (''includes''), or does not name (''is_not''). A linked_id of ''nobody'' is a name to ignore.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "linked_names" AS
WITH "known" AS (
SELECT
  "p"."person_id" AS "linked_id"
FROM "curated_people" "p"
UNION
SELECT
  "o"."org_id" AS "linked_id"
FROM "curated_orgs" "o"
UNION
SELECT
  "f"."linked_id" AS "linked_id"
FROM "name_facts" "f" WHERE "f"."verdict" <> 'is_not' AND "f"."linked_id" <> 'nobody'
UNION
SELECT
  "r"."linked_id" AS "linked_id"
FROM "curated_org_relations" "r"
UNION
SELECT
  "r"."org_id" AS "linked_id"
FROM "curated_org_relations" "r"
UNION
SELECT
  "l"."linked_id" AS "linked_id"
FROM "derived_name_links" "l"
),
"state_names" AS (
SELECT
  'psnvoter' || "v"."voter_id" AS "linked_id",
  array_to_string(list_transform(string_split(lower(concat_ws(' ', "v"."first_name", "v"."middle_name", "v"."last_name", "v"."suffix_name")), ' '), lambda w: CASE
    WHEN w IN ('ii', 'iii', 'iv') THEN upper(w)
    WHEN regexp_matches(w, '^mc[a-z]{3}') THEN 'Mc' || upper(w[3]) || w[4:]
    ELSE upper(w[1]) || w[2:] END), ' ') AS "name"
FROM "state_voters" "v" WHERE "v"."voter_id" IN (SELECT CASE WHEN starts_with("known"."linked_id", 'psnvoter') THEN "known"."linked_id"[9:] END FROM "known" WHERE starts_with("known"."linked_id", 'psn'))
UNION ALL
SELECT
  'psnvoter' || "fv"."voter_id" AS "linked_id",
  array_to_string(list_transform(string_split(lower(concat_ws(' ', "fv"."first_name", "fv"."middle_name", "fv"."last_name", "fv"."suffix_name")), ' '), lambda w: CASE
    WHEN w IN ('ii', 'iii', 'iv') THEN upper(w)
    WHEN regexp_matches(w, '^mc[a-z]{3}') THEN 'Mc' || upper(w[3]) || w[4:]
    ELSE upper(w[1]) || w[2:] END), ' ') AS "name"
FROM "former_state_voters" "fv" WHERE "fv"."voter_id" IN (SELECT CASE WHEN starts_with("known"."linked_id", 'psnvoter') THEN "known"."linked_id"[9:] END FROM "known" WHERE starts_with("known"."linked_id", 'psn'))
UNION ALL
SELECT
  'orgstate' || "s"."entity_number" AS "linked_id",
  "s"."legal_name" AS "name"
FROM "state_entities" "s" WHERE "s"."entity_number" IN (SELECT CASE WHEN starts_with("known"."linked_id", 'orgstate') THEN "known"."linked_id"[9:] END FROM "known" WHERE NOT starts_with("known"."linked_id", 'psn'))
UNION ALL
SELECT
  'orgstate' || "fs"."entity_number" AS "linked_id",
  "fs"."legal_name" AS "name"
FROM "former_state_entities" "fs" WHERE "fs"."entity_number" IN (SELECT CASE WHEN starts_with("known"."linked_id", 'orgstate') THEN "known"."linked_id"[9:] END FROM "known" WHERE NOT starts_with("known"."linked_id", 'psn'))
)
SELECT
  "known"."linked_id" AS "linked_id",
  CASE WHEN starts_with("known"."linked_id", 'psn') THEN 'person' ELSE coalesce("o"."kind", 'company') END AS "kind",
  coalesce("p"."name", "o"."name", "state_names"."name") AS "name",
  coalesce("p"."note", "o"."note") AS "note"
FROM "known"
          LEFT JOIN "state_names" ON "state_names"."linked_id" = "known"."linked_id"
          LEFT JOIN "curated_people" "p" ON "p"."person_id" = "known"."linked_id"
          LEFT JOIN "curated_orgs" "o" ON "o"."org_id" = "known"."linked_id";
--> statement-breakpoint
COMMENT ON VIEW "linked_names" IS 'The people and organizations behind the names in the sources: linked_id, kind (person, or an organization kind) and the name to show.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "person_voters" AS
SELECT
  "c"."linked_id" AS "person_id",
  "v"."voter_id" AS "voter_id",
  concat_ws(' ', "v"."first_name", "v"."middle_name", "v"."last_name", "v"."suffix_name") AS "voter_name",
  upper("v"."residence_address") = 'PRIVATE' AS "residence_private",
  nullif("v"."residence_address", 'PRIVATE') AS "residence_address",
  "v"."residence_city" AS "residence_city",
  "v"."residence_zip" AS "residence_zip",
  concat_ws(', ', "v"."mailing_address1", "v"."mailing_address2", "v"."mailing_address3", "v"."mailing_city",
    concat_ws(' ', "v"."mailing_state", "v"."mailing_zip"), "v"."mailing_country") AS "mailing_address",
  "v"."registration_date" AS "registration_date",
  "v"."list_date" AS "list_date"
FROM "linked_names" "c" JOIN "state_voters" "v" ON "v"."voter_id" = CASE WHEN starts_with("c"."linked_id", 'psnvoter') THEN "c"."linked_id"[9:] END;
--> statement-breakpoint
COMMENT ON VIEW "person_voters" IS 'The people who are on the voter list, with where it says they live.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "name_mentions" AS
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
"cohosts" AS (
SELECT
  "c"."host_profile_id" AS "host_profile_id",
  any_value("c"."host_id") AS "host_id",
  arg_max("c"."name", "c"."read_date") AS "name",
  count("cl"."listing_id") > 0 AS "str_active",
  min("cl"."registration_community_council") AS "community_council"
FROM "listing_cohosts" "c" LEFT JOIN "listings_active_with_registration" "cl" ON "cl"."listing_id" = "c"."listing_id" GROUP BY "c"."host_profile_id"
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
UNION ALL
SELECT
  'cohosts' AS "source",
  "cohosts"."host_profile_id"::VARCHAR AS "record_key",
  'cohost' AS "role",
  "cohosts"."name" AS "name",
  NULL AS "address",
  NULL AS "city",
  NULL AS "state",
  coalesce(('AIRBNB HOST ' || "cohosts"."host_id"::VARCHAR), 'AIRBNB COHOST ' || "cohosts"."host_profile_id"::VARCHAR) AS "name_key",
  '' AS "address_key",
  "cohosts"."str_active" AS "str_active",
  "cohosts"."community_council" AS "community_council",
  NULL AS "parcel_id"
FROM "cohosts"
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
COMMENT ON VIEW "name_mentions" IS 'One row per appearance of a person or organization in a source (owner of record, registrant, licensee, Airbnb host or co-host, state business licensee or trade name), with its evidence key (name_key, address_key).';
--> statement-breakpoint
CREATE OR REPLACE VIEW "name_mentions_resolved" AS
WITH "m" AS (
SELECT
  "name_mentions"."source" AS "source",
  "name_mentions"."record_key" AS "record_key",
  "name_mentions"."role" AS "role",
  "name_mentions"."name" AS "name",
  "name_mentions"."address" AS "address",
  "name_mentions"."city" AS "city",
  "name_mentions"."state" AS "state",
  "name_mentions"."name_key" AS "name_key",
  "name_mentions"."address_key" AS "address_key",
  "name_mentions"."str_active" AS "str_active",
  "name_mentions"."community_council" AS "community_council",
  "name_mentions"."parcel_id" AS "parcel_id"
FROM "name_mentions"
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
  "d"."linked_id" AS "linked_id",
  "d"."verdict" AS "verdict",
  CASE WHEN "d"."address_key" = "keys"."address_key" THEN 2 ELSE 1 END AS "specificity"
FROM "keys" JOIN "name_facts" "d"
          ON "d"."name_key" = "keys"."name_key" AND ("d"."address_key" = "keys"."address_key" OR "d"."address_key" = '')
),
"per_id" AS (
SELECT
  "candidates"."name_key" AS "name_key",
  "candidates"."address_key" AS "address_key",
  "candidates"."linked_id" AS "linked_id",
  "candidates"."verdict" AS "verdict",
  "candidates"."specificity" AS "specificity"
FROM "candidates" QUALIFY row_number() OVER (
          PARTITION BY "candidates"."name_key", "candidates"."address_key", "candidates"."linked_id" ORDER BY "candidates"."specificity" DESC
        ) = 1
),
"linked" AS (
SELECT
  "per_id"."name_key" AS "name_key",
  "per_id"."address_key" AS "address_key",
  "per_id"."linked_id" AS "linked_id",
  "per_id"."verdict" AS "verdict",
  "per_id"."specificity" AS "specificity"
FROM "per_id" WHERE "per_id"."verdict" IN ('is', 'includes')
          QUALIFY "per_id"."specificity" = max("per_id"."specificity") OVER (
            PARTITION BY "per_id"."name_key", "per_id"."address_key"
          )
),
"links" AS (
SELECT
  "linked"."name_key" AS "name_key",
  "linked"."address_key" AS "address_key",
  list("linked"."linked_id" ORDER BY "linked"."linked_id") AS "linked_ids",
  CASE
            WHEN count(*) FILTER ("linked"."verdict" = 'is') = 1 AND count(*) = 1 THEN
              CASE WHEN min("linked"."linked_id") = 'nobody' THEN 'ignored' ELSE 'linked' END
            WHEN count(*) FILTER ("linked"."verdict" = 'is') = 0 THEN 'linked'
            ELSE 'conflict'
          END AS "status",
  CASE max("linked"."specificity") WHEN 2 THEN 'reviewed_at_address' ELSE 'reviewed_name' END AS "rule"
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
  CASE WHEN "links"."status" = 'linked' THEN "links"."linked_ids"
            WHEN "links"."status" IS NULL AND "ruled"."linked_id" IS NOT NULL THEN ["ruled"."linked_id"] END AS "linked_ids",
  CASE WHEN "links"."status" = 'conflict' THEN "links"."linked_ids" END AS "conflict_ids",
  coalesce("links"."rule", "ruled"."rule") AS "rule",
  coalesce("links"."status", CASE WHEN "ruled"."linked_id" IS NOT NULL THEN 'linked' END, 'unlinked') AS "status"
FROM "m"
          LEFT JOIN "links" ON "links"."name_key" = "m"."name_key" AND "links"."address_key" = "m"."address_key"
          LEFT JOIN "derived_name_links" "ruled" ON "ruled"."name_key" = "m"."name_key" AND "ruled"."address_key" = "m"."address_key";
--> statement-breakpoint
COMMENT ON VIEW "name_mentions_resolved" IS 'name_mentions with the people and organizations its evidence key is linked to (linked_ids), the rule that links it (reviewed_at_address, reviewed_name, one_filing or one_voter), and status: linked, conflict, ignored or unlinked.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "name_links" AS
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
  "m"."rule" AS "rule",
  unnest("m"."linked_ids") AS "linked_id",
  len("m"."linked_ids")::INTEGER AS "ids_named"
FROM "name_mentions_resolved" "m" WHERE "m"."status" = 'linked';
--> statement-breakpoint
COMMENT ON VIEW "name_links" IS 'One row per mention and person or organization (linked_id) it is linked to: a name listing two people, linked to both, is two rows.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "linked_places" AS
WITH "voters" AS (
SELECT
  "e"."person_id" AS "linked_id",
  "e"."residence_private" AS "confidential",
  regexp_replace(regexp_replace(upper("v"."residence_address"), '\bLP\b', 'LOOP', 'g'), '\bWY\b', 'WAY', 'g') AS "residence",
  "v"."residence_city" AS "residence_city",
  "v"."mailing_address1" AS "mail",
  "v"."mailing_city" AS "mail_city",
  "v"."mailing_state" AS "mail_state",
  "v"."list_date"::VARCHAR AS "list_date"
FROM "person_voters" "e" JOIN "state_voters" "v" ON "v"."voter_id" = "e"."voter_id"
),
"addresses" AS (
SELECT
  "voters"."linked_id" AS "linked_id",
  'voter_residence' AS "basis",
  CASE WHEN NOT "voters"."confidential" THEN "voters"."residence" END AS "line",
  "voters"."residence_city" AS "city",
  'AK' AS "state",
  "voters"."list_date" AS "record_key"
FROM "voters"
UNION ALL
SELECT
  "voters"."linked_id" AS "linked_id",
  'voter_mail' AS "basis",
  "voters"."mail" AS "line",
  "voters"."mail_city" AS "city",
  "voters"."mail_state" AS "state",
  "voters"."list_date" AS "record_key"
FROM "voters" WHERE NOT "voters"."confidential"
UNION ALL
SELECT
  "l"."linked_id" AS "linked_id",
  'owner_mail' AS "basis",
  "p"."owner_address" AS "line",
  "p"."owner_city" AS "city",
  "p"."owner_state" AS "state",
  "p"."parcel_id" AS "record_key"
FROM "name_links" "l" JOIN "property_parcels" "p" ON "p"."parcel_id" = "l"."record_key"
            WHERE "l"."source" = 'property_parcels' AND "l"."linked_id" IS NOT NULL
UNION ALL
SELECT
  "l"."linked_id" AS "linked_id",
  'license_office' AS "basis",
  "b"."physical_line1" AS "line",
  "b"."physical_city" AS "city",
  "b"."physical_state" AS "state",
  "b"."license_number" AS "record_key"
FROM "name_links" "l" JOIN "state_business_licenses" "b" ON "b"."license_number" = "l"."record_key"
      WHERE "l"."source" = 'state_business_licenses' AND "l"."linked_id" IS NOT NULL
UNION ALL
SELECT
  "l"."linked_id" AS "linked_id",
  'license_mail' AS "basis",
  "b"."mailing_line1" AS "line",
  "b"."mailing_city" AS "city",
  "b"."mailing_state" AS "state",
  "b"."license_number" AS "record_key"
FROM "name_links" "l" JOIN "state_business_licenses" "b" ON "b"."license_number" = "l"."record_key"
      WHERE "l"."source" = 'state_business_licenses' AND "l"."linked_id" IS NOT NULL
),
"keyed" AS (
SELECT
  "addresses"."linked_id" AS "linked_id",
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
  "keyed"."linked_id" AS "linked_id",
  "keyed"."basis" AS "basis",
  CASE WHEN nullif(trim("keyed"."city"), '') IS NOT NULL THEN concat_ws(', ', nullif(array_to_string(list_transform(list_filter(string_split_regex(lower("keyed"."city"), '\s+'), lambda w: w <> ''), lambda w: CASE
      WHEN w IN ('apo', 'fpo', 'dpo', 'jber') THEN upper(w)
      WHEN regexp_matches(w, '^mc[a-z]{3}') THEN 'Mc' || upper(w[3]) || w[4:]
      ELSE upper(w[1]) || w[2:]
    END), ' '), ''),
    upper(trim("keyed"."state"))) END AS "place",
  CASE WHEN NOT "keyed"."linked_id" IN (SELECT "voters"."linked_id" FROM "voters" WHERE "voters"."confidential") THEN coalesce("whole"."community_council", "building"."community_council") END AS "community_council",
  "keyed"."basis" = 'voter_residence' AND "keyed"."linked_id" IN (SELECT "voters"."linked_id" FROM "voters" WHERE "voters"."confidential") AS "confidential",
  "keyed"."record_key" AS "record_key"
FROM "keyed"
          LEFT JOIN "councils" "whole" ON "whole"."street_key" = "keyed"."street_key"
          LEFT JOIN "councils" "building" ON "building"."street_key" = regexp_replace("keyed"."street_key", ' [^ ]+$', '')
)
SELECT
  "located"."linked_id" AS "linked_id",
  "located"."basis" AS "basis",
  "located"."place" AS "place",
  "located"."community_council" AS "community_council",
  "located"."confidential" AS "confidential",
  list(DISTINCT "located"."record_key" ORDER BY "located"."record_key") AS "record_keys"
FROM "located" WHERE "located"."place" IS NOT NULL OR "located"."confidential" GROUP BY ALL;
--> statement-breakpoint
COMMENT ON VIEW "linked_places" IS 'Where each person or organization lives, works or gets mail, no finer than a community council or a city: a row per linked id, basis (voter_residence, voter_mail, owner_mail, license_office, license_mail) and place.';
--> statement-breakpoint
COMMENT ON COLUMN "linked_places"."community_council" IS 'The council of the parcel at the address, in the Muni. NULL for a post office box, an address outside the Muni or one no parcel has.';
--> statement-breakpoint
COMMENT ON COLUMN "linked_places"."confidential" IS 'The voter list withholds this residence, so place is NULL.';
--> statement-breakpoint
COMMENT ON COLUMN "linked_places"."record_keys" IS 'What the address is on: parcels for owner_mail, state business licenses for license_office and license_mail, and the date of the list for a voter.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "listings_active_with_names" AS
WITH "ids" AS (
SELECT
  "m"."source" AS "source",
  "m"."record_key" AS "record_key",
  "m"."linked_ids" AS "linked_ids"
FROM "name_mentions_resolved" "m"
          WHERE "m"."source" IN ('hosts', 'cohosts', 'registrations', 'property_parcels') AND "m"."status" = 'linked'
),
"cohosts" AS (
SELECT
  "c"."listing_id" AS "listing_id",
  flatten(list("ids"."linked_ids")) AS "linked_ids"
FROM "listing_cohosts" "c" JOIN "ids" ON "ids"."source" = 'cohosts' AND "ids"."record_key" = "c"."host_profile_id"::VARCHAR
          GROUP BY "c"."listing_id"
)
SELECT
  "l"."listing_id" AS "listing_id",
  "l"."name" AS "name",
  "l"."listing_type" AS "listing_type",
  "l"."host_id" AS "host_id",
  "l"."registration_id" AS "registration_id",
  "l"."registration_parcel_id" AS "parcel_id",
  "l"."registration_community_council" AS "community_council",
  list_sort(list_distinct(list_concat(coalesce("h"."linked_ids", []), coalesce("cohosts"."linked_ids", [])))) AS "hosted_by",
  coalesce("r"."linked_ids", []) AS "registered_by",
  coalesce("o"."linked_ids", []) AS "owned_by"
FROM "listings_active_with_registration" "l"
          LEFT JOIN "ids" "h" ON "h"."source" = 'hosts' AND "h"."record_key" = "l"."host_id"::VARCHAR
          LEFT JOIN "cohosts" ON "cohosts"."listing_id" = "l"."listing_id"
          LEFT JOIN "ids" "r" ON "r"."source" = 'registrations' AND "r"."record_key" = "l"."registration_id"
          LEFT JOIN "ids" "o" ON "o"."source" = 'property_parcels' AND "o"."record_key" = "l"."registration_parcel_id";
--> statement-breakpoint
COMMENT ON VIEW "listings_active_with_names" IS 'Active listings with the people and organizations linked to their host and co-hosts, to the registrant of the registration they show, and to the owners of record of that registration''s parcel, as lists, empty where a mention is not linked.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "mail_drop_proposals" AS
SELECT
  "m"."address_key" AS "address_key",
  count(DISTINCT split_part("m"."name_key", ' ', 1))::INTEGER AS "surnames",
  count(*)::INTEGER AS "mentions",
  list(DISTINCT "m"."name" ORDER BY "m"."name")[1:8] AS "example_names"
FROM "name_mentions" "m"
        WHERE "m"."role" = 'owner' AND "m"."address_key" <> ''
          AND NOT regexp_matches("m"."name_key", '\b(LLC|INC|CORP|CO|LP|LTD|TRUST|ASSOCIATION|ASSN|MUNICIPALITY|STATE|UNITED STATES)\b')
          AND "m"."address_key" NOT IN (SELECT "curated_mail_drops"."address_key" FROM "curated_mail_drops")
        GROUP BY "m"."address_key"
        HAVING count(DISTINCT split_part("m"."name_key", ' ', 1)) >= 8;
--> statement-breakpoint
CREATE OR REPLACE VIEW "name_facts_unmatched" AS
WITH "unmatched" AS (
SELECT
  "d"."name_key" AS "name_key",
  "d"."address_key" AS "address_key",
  "d"."verdict" AS "verdict",
  "d"."linked_id" AS "linked_id",
  "d"."example_name" AS "example_name",
  "d"."example_address" AS "example_address",
  "d"."decided_on" AS "decided_on",
  "d"."decided_by" AS "decided_by",
  "d"."note" AS "note"
FROM "name_facts" "d" WHERE NOT EXISTS (
        SELECT 1 FROM "name_mentions" "m"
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
  "unmatched"."name_key" AS "name_key",
  "unmatched"."address_key" AS "address_key",
  "unmatched"."verdict" AS "verdict",
  "unmatched"."linked_id" AS "linked_id",
  "unmatched"."example_name" AS "example_name",
  "unmatched"."example_address" AS "example_address",
  "unmatched"."decided_on" AS "decided_on",
  "unmatched"."decided_by" AS "decided_by",
  "unmatched"."note" AS "note"
FROM "unmatched" WHERE NOT EXISTS (
        SELECT 1 FROM "voters" WHERE "voters"."name_key" = "unmatched"."name_key" AND "voters"."address_key" = "unmatched"."address_key"
      );
--> statement-breakpoint
CREATE OR REPLACE VIEW "name_link_proposals" AS
WITH "r" AS (
SELECT
  "name_mentions_resolved"."source" AS "source",
  "name_mentions_resolved"."record_key" AS "record_key",
  "name_mentions_resolved"."role" AS "role",
  "name_mentions_resolved"."name" AS "name",
  "name_mentions_resolved"."address" AS "address",
  "name_mentions_resolved"."city" AS "city",
  "name_mentions_resolved"."state" AS "state",
  "name_mentions_resolved"."name_key" AS "name_key",
  "name_mentions_resolved"."address_key" AS "address_key",
  "name_mentions_resolved"."str_active" AS "str_active",
  "name_mentions_resolved"."community_council" AS "community_council",
  "name_mentions_resolved"."parcel_id" AS "parcel_id",
  "name_mentions_resolved"."linked_ids" AS "linked_ids",
  "name_mentions_resolved"."conflict_ids" AS "conflict_ids",
  "name_mentions_resolved"."rule" AS "rule",
  "name_mentions_resolved"."status" AS "status"
FROM "name_mentions_resolved"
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
  unnest("r"."linked_ids") AS "linked_id"
FROM "r" WHERE "r"."status" = 'linked'
),
"linked" AS (
SELECT DISTINCT
  "mention_links"."name_key" AS "name_key",
  "mention_links"."address_key" AS "address_key",
  "mention_links"."linked_id" AS "linked_id",
  trim(regexp_replace(regexp_replace("mention_links"."name_key", '\b(LLC|INC|CORP|CO|LP|LLP|LTD|TRUST|TRUSTEE|TRUSTEES|REVOCABLE|IRREVOCABLE|LIVING|FAMILY|ESTATE|PROPERTIES|PROPERTY|RENTALS|RENTAL|HOLDINGS|INVESTMENTS|GROUP|MANAGEMENT|ALASKA|AK|ANCHORAGE|GIRDWOOD|JR|SR|II|III|[A-Z0-9])\b', ' ', 'g'), '\s+', ' ', 'g')) AS "significant_words"
FROM "mention_links"
),
"same_name" AS (
SELECT
  "u"."name_key" AS "name_key",
  "u"."address_key" AS "address_key",
  "linked"."linked_id" AS "linked_id",
  'same_name' AS "rule",
  true AS "shares_word"
FROM "u" JOIN "linked" ON "linked"."name_key" = "u"."name_key" AND "linked"."address_key" <> "u"."address_key"
),
"same_address" AS (
SELECT
  "u"."name_key" AS "name_key",
  "u"."address_key" AS "address_key",
  "linked"."linked_id" AS "linked_id",
  'same_address' AS "rule",
  ("u"."significant_words" <> '' AND "linked"."significant_words" <> '' AND len(list_intersect(string_split("u"."significant_words", ' '), string_split("linked"."significant_words", ' '))) > 0) AS "shares_word"
FROM "u" JOIN "linked" ON "linked"."address_key" = "u"."address_key" AND "linked"."name_key" <> "u"."name_key"
          WHERE "u"."address_key" <> '' AND "u"."address_key" NOT IN (SELECT "curated_mail_drops"."address_key" FROM "curated_mail_drops")
),
"run_listings" AS (
SELECT
  ('AIRBNB HOST ' || "l"."host_id"::VARCHAR) AS "name_key",
  "l"."registration_parcel_id" AS "parcel_id"
FROM "listings_active_with_registration" "l"
UNION
SELECT
  coalesce(('AIRBNB HOST ' || "lc"."host_id"::VARCHAR), 'AIRBNB COHOST ' || "lc"."host_profile_id"::VARCHAR) AS "name_key",
  "l"."registration_parcel_id" AS "parcel_id"
FROM "listings_active_with_registration" "l" JOIN "listing_cohosts" "lc" ON "lc"."listing_id" = "l"."listing_id"
),
"host_listings" AS (
SELECT DISTINCT
  "run_listings"."name_key" AS "name_key",
  "mention_links"."linked_id" AS "linked_id"
FROM "run_listings" JOIN "mention_links"
          ON "mention_links"."source" = 'property_parcels' AND "mention_links"."record_key" = "run_listings"."parcel_id"
),
"host_words" AS (
SELECT DISTINCT
  "r"."name_key" AS "name_key",
  trim(regexp_replace(regexp_replace(nullif(array_to_string(list_sort(list_distinct(string_split(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("r"."name"), '[''’]', '', 'g'), '\d+(\.\d+)?\s*%\s*(EACH\b|EA\b)?', ' ', 'g'), '%.*$', '', 'g'), '\bPMB\s*#?\s*\S+', ' ', 'g'), '\(TOD\)', ' ', 'g'), '[^A-Z0-9& ]', ' ', 'g'), '\bL L C\b|\bLIMITED LIABILITY (COMPANY|CO)\b|\bLTD LIABILITY (COMPANY|CO)\b', 'LLC', 'g'), '\bINCORPORATED\b', 'INC', 'g'), '\bCORPORATION\b', 'CORP', 'g'), '\bCOMPANY\b', 'CO', 'g'), '\b(THE|AND)\b|&', ' ', 'g'), '\s+', ' ', 'g')), ' '))), ' '), ''), '\b(LLC|INC|CORP|CO|LP|LLP|LTD|TRUST|TRUSTEE|TRUSTEES|REVOCABLE|IRREVOCABLE|LIVING|FAMILY|ESTATE|PROPERTIES|PROPERTY|RENTALS|RENTAL|HOLDINGS|INVESTMENTS|GROUP|MANAGEMENT|ALASKA|AK|ANCHORAGE|GIRDWOOD|JR|SR|II|III|[A-Z0-9])\b', ' ', 'g'), '\s+', ' ', 'g')) AS "words"
FROM "r" WHERE "r"."source" IN ('hosts', 'cohosts')
),
"owner_words" AS (
SELECT
  "linked"."linked_id" AS "linked_id",
  string_agg(DISTINCT "linked"."significant_words", ' ') AS "words"
FROM "linked" GROUP BY "linked"."linked_id"
),
"owner_of_hosted" AS (
SELECT DISTINCT
  "u"."name_key" AS "name_key",
  "u"."address_key" AS "address_key",
  "host_listings"."linked_id" AS "linked_id",
  'owner_of_hosted' AS "rule",
  (coalesce("host_words"."words", '') <> '' AND coalesce("owner_words"."words", '') <> '' AND len(list_intersect(string_split(coalesce("host_words"."words", ''), ' '), string_split(coalesce("owner_words"."words", ''), ' '))) > 0) AS "shares_word"
FROM "u"
          JOIN "host_listings" ON "host_listings"."name_key" = "u"."name_key"
          LEFT JOIN "host_words" ON "host_words"."name_key" = "u"."name_key"
          LEFT JOIN "owner_words" ON "owner_words"."linked_id" = "host_listings"."linked_id"
),
"candidates" AS (
SELECT
  "same_name"."name_key" AS "name_key",
  "same_name"."address_key" AS "address_key",
  "same_name"."linked_id" AS "linked_id",
  "same_name"."rule" AS "rule",
  "same_name"."shares_word" AS "shares_word"
FROM "same_name"
UNION ALL
SELECT
  "same_address"."name_key" AS "name_key",
  "same_address"."address_key" AS "address_key",
  "same_address"."linked_id" AS "linked_id",
  "same_address"."rule" AS "rule",
  "same_address"."shares_word" AS "shares_word"
FROM "same_address"
UNION ALL
SELECT
  "owner_of_hosted"."name_key" AS "name_key",
  "owner_of_hosted"."address_key" AS "address_key",
  "owner_of_hosted"."linked_id" AS "linked_id",
  "owner_of_hosted"."rule" AS "rule",
  "owner_of_hosted"."shares_word" AS "shares_word"
FROM "owner_of_hosted"
),
"rejected" AS (
SELECT
  "d"."name_key" AS "name_key",
  "d"."address_key" AS "address_key",
  "d"."linked_id" AS "linked_id"
FROM "name_facts" "d" WHERE "d"."verdict" = 'is_not'
),
"kept" AS (
SELECT
  "candidates"."name_key" AS "name_key",
  "candidates"."address_key" AS "address_key",
  "candidates"."linked_id" AS "linked_id",
  "candidates"."rule" AS "rule",
  "candidates"."shares_word" AS "shares_word"
FROM "candidates" WHERE NOT EXISTS (
            SELECT 1 FROM "rejected"
            WHERE "rejected"."name_key" = "candidates"."name_key" AND "rejected"."linked_id" = "candidates"."linked_id"
              AND ("rejected"."address_key" = "candidates"."address_key" OR "rejected"."address_key" = '')
          )
          QUALIFY row_number() OVER (
            PARTITION BY "candidates"."name_key", "candidates"."address_key", "candidates"."linked_id" ORDER BY "candidates"."shares_word" DESC, "candidates"."rule"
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
  "kept"."linked_id" AS "linked_id",
  "e"."name" AS "linked_name",
  "e"."kind" AS "linked_kind",
  "kept"."shares_word" AS "shares_word",
  "related"."related_keys" AS "related_keys"
FROM "u"
          LEFT JOIN "kept" ON "kept"."name_key" = "u"."name_key" AND "kept"."address_key" = "u"."address_key"
          LEFT JOIN "linked_names" "e" ON "e"."linked_id" = "kept"."linked_id"
          LEFT JOIN "related" ON "related"."name_key" = "u"."name_key" AND "related"."address_key" = "u"."address_key";
--> statement-breakpoint
COMMENT ON VIEW "name_link_proposals" IS 'For each unlinked evidence key, the people and organizations it might be and the rule that proposed each, or rule new. Proposals only: nothing is linked until a reviewer records it.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "name_link_stats" AS
SELECT
  "m"."source" AS "source",
  "m"."role" AS "role",
  count(*)::INTEGER AS "mentions",
  count(*) FILTER (WHERE "m"."status" = 'linked')::INTEGER AS "linked",
  count(*) FILTER (WHERE "m"."status" = 'linked' AND "m"."rule" IN ('one_filing', 'one_voter'))::INTEGER AS "linked_by_rule",
  count(*) FILTER (WHERE "m"."status" = 'conflict')::INTEGER AS "conflict",
  count(*) FILTER (WHERE "m"."status" = 'ignored')::INTEGER AS "ignored",
  count(*) FILTER (WHERE "m"."status" = 'unlinked')::INTEGER AS "unlinked",
  count(*) FILTER (WHERE "m"."str_active")::INTEGER AS "str_mentions",
  count(*) FILTER (WHERE "m"."str_active" AND "m"."status" = 'linked')::INTEGER AS "str_linked",
  count(*) FILTER (WHERE "m"."str_active" AND "m"."status" = 'linked' AND "m"."rule" IN ('one_filing', 'one_voter'))::INTEGER AS "str_linked_by_rule",
  count(*) FILTER (WHERE "m"."str_active" AND "m"."status" = 'unlinked')::INTEGER AS "str_unlinked"
FROM "name_mentions_resolved" "m" GROUP BY "m"."source", "m"."role";
--> statement-breakpoint
CREATE OR REPLACE VIEW "org_filings" AS
SELECT
  "c"."linked_id" AS "org_id",
  CASE WHEN starts_with("c"."linked_id", 'orgstate') THEN "c"."linked_id"[9:] END AS "entity_number"
FROM "linked_names" "c" WHERE starts_with("c"."linked_id", 'orgstate');
--> statement-breakpoint
COMMENT ON VIEW "org_filings" IS 'The State''s filing (state_entities) of each organization that has one.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "owner_groups" AS
WITH RECURSIVE "edges" AS (
SELECT
  "r"."linked_id" AS "a",
  "r"."org_id" AS "b"
FROM "org_relations" "r" WHERE "r"."relation" IN ('member_of', 'trustee_of')
UNION
SELECT
  "r"."org_id" AS "a",
  "r"."linked_id" AS "b"
FROM "org_relations" "r" WHERE "r"."relation" IN ('member_of', 'trustee_of')
),
"reach" AS (
SELECT
  "c"."linked_id" AS "linked_id",
  "c"."linked_id" AS "reached"
FROM "linked_names" "c"
UNION
SELECT
  "reach"."linked_id" AS "linked_id",
  "edges"."b" AS "reached"
FROM "reach" JOIN "edges" ON "edges"."a" = "reach"."reached"
)
SELECT
  "reach"."linked_id" AS "linked_id",
  min("reach"."reached") AS "group_id"
FROM "reach" GROUP BY "reach"."linked_id";
--> statement-breakpoint
CREATE OR REPLACE VIEW "people_and_orgs" AS
WITH "m" AS (
SELECT
  "name_links"."source" AS "source",
  "name_links"."record_key" AS "record_key",
  "name_links"."role" AS "role",
  "name_links"."name" AS "name",
  "name_links"."address" AS "address",
  "name_links"."city" AS "city",
  "name_links"."state" AS "state",
  "name_links"."name_key" AS "name_key",
  "name_links"."address_key" AS "address_key",
  "name_links"."str_active" AS "str_active",
  "name_links"."community_council" AS "community_council",
  "name_links"."parcel_id" AS "parcel_id",
  "name_links"."rule" AS "rule",
  "name_links"."linked_id" AS "linked_id",
  "name_links"."ids_named" AS "ids_named"
FROM "name_links"
),
"mentions" AS (
SELECT
  "m"."linked_id" AS "linked_id",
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
FROM "m" GROUP BY "m"."linked_id"
),
"owned" AS (
SELECT
  "m"."linked_id" AS "linked_id",
  count(*)::INTEGER AS "parcels",
  sum(coalesce(CASE WHEN "p"."total_living_units" > 2 AND "p"."land_use" IN ('Condo (Fee simple)', 'Residential 1 Family')
    THEN 1 ELSE "p"."total_living_units" END, 0))::INTEGER AS "living_units",
  count(*) FILTER (WHERE "m"."str_active")::INTEGER AS "str_parcels",
  list("p"."parcel_address" ORDER BY "p"."parcel_address")
      FILTER (WHERE "p"."exemption_types_all" ILIKE '%PRIMARY RES%') AS "homeowner_exemption_addresses"
FROM "m" JOIN "property_parcels" "p" ON "p"."parcel_id" = "m"."record_key"
          WHERE "m"."source" = 'property_parcels' GROUP BY "m"."linked_id"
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
  "m"."linked_id" AS "linked_id"
FROM "active_listings" JOIN "m"
          ON "m"."source" = 'hosts' AND "m"."record_key" = "active_listings"."host_id"::VARCHAR
UNION ALL
SELECT
  "active_listings"."listing_id" AS "listing_id",
  'host' AS "role",
  "m"."linked_id" AS "linked_id"
FROM "active_listings"
          JOIN "listing_cohosts" "c" ON "c"."listing_id" = "active_listings"."listing_id"
          JOIN "m" ON "m"."source" = 'cohosts' AND "m"."record_key" = "c"."host_profile_id"::VARCHAR
UNION ALL
SELECT
  "active_listings"."listing_id" AS "listing_id",
  'owner' AS "role",
  "m"."linked_id" AS "linked_id"
FROM "active_listings" JOIN "m"
          ON "m"."source" = 'property_parcels' AND "m"."record_key" = "active_listings"."registration_parcel_id"
),
"hosted" AS (
SELECT
  "h"."linked_id" AS "linked_id",
  count(DISTINCT "h"."listing_id")::INTEGER AS "listings_hosted",
  count(DISTINCT "o"."linked_id")
            FILTER (WHERE "o"."linked_id" <> "h"."linked_id")::INTEGER AS "owners_hosted_for"
FROM "listing_links" "h" LEFT JOIN "listing_links" "o" ON "o"."listing_id" = "h"."listing_id" AND "o"."role" = 'owner'
          WHERE "h"."role" = 'host' GROUP BY "h"."linked_id"
),
"listed" AS (
SELECT
  "o"."linked_id" AS "linked_id",
  count(DISTINCT "o"."listing_id")::INTEGER AS "listings_of_owned_parcels"
FROM "listing_links" "o" WHERE "o"."role" = 'owner' GROUP BY "o"."linked_id"
),
"registered" AS (
SELECT
  "m"."linked_id" AS "linked_id",
  count(*)::INTEGER AS "registrations_active"
FROM "m" WHERE "m"."source" = 'registrations' AND "m"."str_active" GROUP BY "m"."linked_id"
)
SELECT
  "c"."linked_id" AS "linked_id",
  "c"."kind" AS "kind",
  "g"."group_id" AS "group_id",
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
  coalesce("hosted"."owners_hosted_for", 0) AS "owners_hosted_for",
  coalesce("registered"."registrations_active", 0) AS "registrations_active",
  coalesce("mentions"."state_business_licenses", 0) AS "state_business_licenses"
FROM "linked_names" "c"
          LEFT JOIN "owner_groups" "g" ON "g"."linked_id" = "c"."linked_id"
          LEFT JOIN "mentions" ON "mentions"."linked_id" = "c"."linked_id"
          LEFT JOIN "owned" ON "owned"."linked_id" = "c"."linked_id"
          LEFT JOIN "hosted" ON "hosted"."linked_id" = "c"."linked_id"
          LEFT JOIN "listed" ON "listed"."linked_id" = "c"."linked_id"
          LEFT JOIN "registered" ON "registered"."linked_id" = "c"."linked_id";
--> statement-breakpoint
COMMENT ON VIEW "people_and_orgs" IS 'One row per person or organization in linked_names, with what their linked mentions hold: parcels, living units, homeowner-exempt addresses, listings hosted or co-hosted, owners hosted for, registrations, mailing places. The views people and orgs have the same rows, apart.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "orgs" AS
SELECT
  "e"."linked_id" AS "org_id",
  "e"."kind" AS "kind",
  "e"."group_id" AS "group_id",
  "e"."name" AS "name",
  "e"."note" AS "note",
  "e"."mentions" AS "mentions",
  "e"."roles" AS "roles",
  "e"."name_keys" AS "name_keys",
  "e"."address_keys" AS "address_keys",
  "e"."example_names" AS "example_names",
  "e"."mailing_places" AS "mailing_places",
  "e"."mail_outside_alaska" AS "mail_outside_alaska",
  "e"."parcels" AS "parcels",
  "e"."living_units" AS "living_units",
  "e"."str_parcels" AS "str_parcels",
  "e"."homeowner_exemption_addresses" AS "homeowner_exemption_addresses",
  "e"."listings_of_owned_parcels" AS "listings_of_owned_parcels",
  "e"."listings_hosted" AS "listings_hosted",
  "e"."owners_hosted_for" AS "owners_hosted_for",
  "e"."registrations_active" AS "registrations_active",
  "e"."state_business_licenses" AS "state_business_licenses"
FROM "people_and_orgs" "e" WHERE "e"."kind" <> 'person';
--> statement-breakpoint
COMMENT ON VIEW "orgs" IS 'One row per organization (company, trust, government or nonprofit) behind the names in the sources, with what its linked mentions hold.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "owner_group_holdings" AS
WITH "m" AS (
SELECT
  "name_links"."source" AS "source",
  "name_links"."record_key" AS "record_key",
  "name_links"."role" AS "role",
  "name_links"."name" AS "name",
  "name_links"."address" AS "address",
  "name_links"."city" AS "city",
  "name_links"."state" AS "state",
  "name_links"."name_key" AS "name_key",
  "name_links"."address_key" AS "address_key",
  "name_links"."str_active" AS "str_active",
  "name_links"."community_council" AS "community_council",
  "name_links"."parcel_id" AS "parcel_id",
  "name_links"."rule" AS "rule",
  "name_links"."linked_id" AS "linked_id",
  "name_links"."ids_named" AS "ids_named"
FROM "name_links"
),
"groups" AS (
SELECT
  "owner_groups"."linked_id" AS "linked_id",
  "owner_groups"."group_id" AS "group_id"
FROM "owner_groups"
),
"members" AS (
SELECT
  "groups"."group_id" AS "group_id",
  "c"."linked_id" AS "linked_id",
  "c"."name" AS "name",
  "c"."kind" AS "kind"
FROM "linked_names" "c" JOIN "groups" ON "groups"."linked_id" = "c"."linked_id"
),
"member_lists" AS (
SELECT
  "members"."group_id" AS "group_id",
  count(*)::INTEGER AS "members",
  list("members"."name" ORDER BY "members"."linked_id") AS "names",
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
FROM "m" JOIN "groups" ON "groups"."linked_id" = "m"."linked_id" GROUP BY "groups"."group_id"
),
"owned" AS (
SELECT DISTINCT
  "groups"."group_id" AS "group_id",
  "m"."record_key" AS "parcel_id",
  "m"."str_active" AS "str_active"
FROM "m" JOIN "groups" ON "groups"."linked_id" = "m"."linked_id" WHERE "m"."source" = 'property_parcels'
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
  "m"."linked_id" AS "linked_id"
FROM "active_listings" JOIN "m"
          ON "m"."source" = 'hosts' AND "m"."record_key" = "active_listings"."host_id"::VARCHAR
UNION ALL
SELECT
  "active_listings"."listing_id" AS "listing_id",
  'host' AS "role",
  "m"."linked_id" AS "linked_id"
FROM "active_listings"
          JOIN "listing_cohosts" "c" ON "c"."listing_id" = "active_listings"."listing_id"
          JOIN "m" ON "m"."source" = 'cohosts' AND "m"."record_key" = "c"."host_profile_id"::VARCHAR
UNION ALL
SELECT
  "active_listings"."listing_id" AS "listing_id",
  'owner' AS "role",
  "m"."linked_id" AS "linked_id"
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
FROM "listing_links" JOIN "groups" ON "groups"."linked_id" = "listing_links"."linked_id" GROUP BY "groups"."group_id"
)
SELECT
  "member_lists"."group_id" AS "group_id",
  "member_lists"."members" AS "members",
  "member_lists"."names" AS "names",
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
CREATE OR REPLACE VIEW "parcel_owner_officials" AS
WITH RECURSIVE "filed" AS (
SELECT
  "se"."entity_number" AS "entity_number",
  "se"."legal_name" AS "legal_name"
FROM "state_entities" "se"
),
"named" AS (
SELECT
  "state_company_names"."name_key" AS "name_key",
  "state_company_names"."entity_number" AS "entity_number"
FROM "state_company_names"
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
FROM "name_mentions" "m" JOIN "named" ON "named"."name_key" = "m"."name_key" WHERE "m"."source" = 'property_parcels'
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
CREATE OR REPLACE VIEW "people" AS
SELECT
  "e"."linked_id" AS "person_id",
  "e"."group_id" AS "group_id",
  "e"."name" AS "name",
  "e"."note" AS "note",
  "e"."mentions" AS "mentions",
  "e"."roles" AS "roles",
  "e"."name_keys" AS "name_keys",
  "e"."address_keys" AS "address_keys",
  "e"."example_names" AS "example_names",
  "e"."mailing_places" AS "mailing_places",
  "e"."mail_outside_alaska" AS "mail_outside_alaska",
  "e"."parcels" AS "parcels",
  "e"."living_units" AS "living_units",
  "e"."str_parcels" AS "str_parcels",
  "e"."homeowner_exemption_addresses" AS "homeowner_exemption_addresses",
  "e"."listings_of_owned_parcels" AS "listings_of_owned_parcels",
  "e"."listings_hosted" AS "listings_hosted",
  "e"."owners_hosted_for" AS "owners_hosted_for",
  "e"."registrations_active" AS "registrations_active",
  "e"."state_business_licenses" AS "state_business_licenses"
FROM "people_and_orgs" "e" WHERE "e"."kind" = 'person';
--> statement-breakpoint
COMMENT ON VIEW "people" IS 'One row per person behind the names in the sources, with what their linked mentions hold.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "person_voter_proposals" AS
WITH "persons" AS (
SELECT
  "c"."linked_id" AS "linked_id",
  "c"."name" AS "name",
  string_split(trim(regexp_replace(regexp_replace(upper(coalesce("c"."name", '')), '[''’]', '', 'g'), '[^A-Z0-9]+', ' ', 'g')), ' ') AS "words"
FROM "linked_names" "c" WHERE starts_with("c"."linked_id", 'psnmanual')
),
"person_words" AS (
SELECT DISTINCT
  "persons"."linked_id" AS "linked_id",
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
FROM "state_voters" "s" WHERE 'psnvoter' || "s"."voter_id" NOT IN (SELECT "known"."linked_id" FROM "linked_names" "known")
),
"matched" AS (
SELECT
  "persons"."linked_id" AS "linked_id",
  "persons"."name" AS "linked_name",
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
          JOIN "persons" ON "persons"."linked_id" = "person_words"."linked_id"
          WHERE "voters"."first_words"[1] <> '' AND list_has_all("persons"."words", "voters"."first_words")
            AND list_has_all(
              list_filter("persons"."words", lambda x: NOT list_contains("voters"."first_words", x)), "voters"."last_words"
            )
),
"keyed" AS (
SELECT
  "matched"."linked_id" AS "linked_id",
  "matched"."linked_name" AS "linked_name",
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
            AND NOT list_contains("matched"."last_words", x) AND x NOT IN ('JR', 'SR', 'II', 'III', 'IV')) AS "middle_words_of_name"
FROM "matched"
),
"links" AS (
SELECT
  "name_links"."source" AS "source",
  "name_links"."record_key" AS "record_key",
  "name_links"."role" AS "role",
  "name_links"."name" AS "name",
  "name_links"."address" AS "address",
  "name_links"."city" AS "city",
  "name_links"."state" AS "state",
  "name_links"."name_key" AS "name_key",
  "name_links"."address_key" AS "address_key",
  "name_links"."str_active" AS "str_active",
  "name_links"."community_council" AS "community_council",
  "name_links"."parcel_id" AS "parcel_id",
  "name_links"."rule" AS "rule",
  "name_links"."linked_id" AS "linked_id",
  "name_links"."ids_named" AS "ids_named"
FROM "name_links"
),
"mail" AS (
SELECT DISTINCT
  "links"."linked_id" AS "linked_id",
  "links"."address_key" AS "address_key"
FROM "links" WHERE "links"."address_key" <> '' AND "links"."address_key" NOT IN (SELECT "curated_mail_drops"."address_key" FROM "curated_mail_drops")
),
"owned" AS (
SELECT DISTINCT
  "links"."linked_id" AS "linked_id",
  CASE WHEN nullif(trim("p"."parcel_address"), '') IS NULL THEN ''
    ELSE trim(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("p"."parcel_address"), '[.,#]', ' ', 'g'), '\bP\s*O\s*BOX\b|\bPOST OFFICE BOX\b', 'PO BOX', 'g'), '\bAVENUE\b', 'AVE', 'g'), '\bSTREET\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bCIRCLE\b', 'CIR', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bLANE\b', 'LN', 'g'), '\bCOURT\b', 'CT', 'g'), '\bPLACE\b', 'PL', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\bTERRACE\b', 'TER', 'g'), '\bNORTHEAST\b', 'NE', 'g'), '\bNORTHWEST\b', 'NW', 'g'), '\bSOUTHEAST\b', 'SE', 'g'), '\bSOUTHWEST\b', 'SW', 'g'), '\bNORTH\b', 'N', 'g'), '\bSOUTH\b', 'S', 'g'), '\bEAST\b', 'E', 'g'), '\bWEST\b', 'W', 'g'), '\b(SUITE|STE|UNIT|APT|APARTMENT|NO)\b', ' ', 'g'), '\s+', ' ', 'g')) || ' ' || coalesce(left(regexp_replace(NULL, '[^0-9]', '', 'g'), 5), '') || coalesce(' PMB ' || NULL, '')) END AS "street_key"
FROM "links" JOIN "property_parcels" "p" ON "p"."parcel_id" = "links"."record_key"
          WHERE "links"."source" = 'property_parcels' AND "p"."parcel_address" IS NOT NULL
),
"with_evidence" AS (
SELECT
  "keyed"."linked_id" AS "linked_id",
  "keyed"."linked_name" AS "linked_name",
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
  "keyed"."middle_words_of_name" AS "middle_words_of_name",
  list_filter([
            CASE WHEN EXISTS (SELECT 1 FROM "mail" WHERE "mail"."linked_id" = "keyed"."linked_id" AND "mail"."address_key" = "keyed"."residence_key") THEN 'residence_is_mailing' END,
            CASE WHEN EXISTS (SELECT 1 FROM "mail" WHERE "mail"."linked_id" = "keyed"."linked_id" AND "mail"."address_key" = "keyed"."mailing_key") THEN 'mailing_is_mailing' END,
            CASE WHEN EXISTS (
              SELECT 1 FROM "owned" WHERE "owned"."linked_id" = "keyed"."linked_id"
                AND ("owned"."street_key" = "keyed"."residence_street_key"
                  OR starts_with("keyed"."residence_street_key", "owned"."street_key" || ' '))
            ) THEN 'owns_residence' END
          ], lambda x: x IS NOT NULL) AS "evidence"
FROM "keyed"
),
"other_facts" AS (
SELECT
  "other"."name_key" AS "name_key",
  "other"."address_key" AS "address_key",
  "other"."linked_id" AS "linked_id",
  "other"."verdict" AS "verdict"
FROM "name_facts" "other" WHERE "other"."address_key" <> ''
)
SELECT
  "with_evidence"."linked_id" AS "linked_id",
  "with_evidence"."linked_name" AS "linked_name",
  "with_evidence"."voter_id" AS "voter_id",
  concat_ws(' ', "with_evidence"."first_name", "with_evidence"."middle_name", "with_evidence"."last_name", "with_evidence"."suffix_name") AS "voter_name",
  "with_evidence"."name_key" AS "name_key",
  "with_evidence"."address_key" AS "address_key",
  "with_evidence"."evidence" AS "evidence",
  CASE
            WHEN "with_evidence"."middle_name" IS NULL OR len("with_evidence"."middle_words_of_name") = 0 THEN NULL
            ELSE len(list_filter("with_evidence"."middle_words_of_name", lambda x: list_contains("with_evidence"."middle_words", x)
              OR (len(x) = 1 AND x = left("with_evidence"."middle_words"[1], 1))
              OR (len("with_evidence"."middle_words"[1]) = 1 AND left(x, 1) = "with_evidence"."middle_words"[1]))) > 0
          END AS "middle_name_agrees",
  count(*) OVER (PARTITION BY "with_evidence"."linked_id")::INTEGER AS "name_matches",
  nullif("with_evidence"."residence_address", 'PRIVATE') AS "residence_address",
  "with_evidence"."residence_city" AS "residence_city",
  "with_evidence"."residence_zip" AS "residence_zip",
  concat_ws(', ', "with_evidence"."mailing_address1", "with_evidence"."mailing_address2", "with_evidence"."mailing_address3", "with_evidence"."mailing_city",
    concat_ws(' ', "with_evidence"."mailing_state", "with_evidence"."mailing_zip"), "with_evidence"."mailing_country") AS "mailing_address",
  "with_evidence"."registration_date" AS "registration_date"
FROM "with_evidence" WHERE NOT EXISTS (
          SELECT 1 FROM "other_facts"
          WHERE "other_facts"."name_key" = "with_evidence"."name_key" AND "other_facts"."address_key" = "with_evidence"."address_key"
            AND (("other_facts"."linked_id" = "with_evidence"."linked_id" AND "other_facts"."verdict" = 'is_not')
              OR ("other_facts"."linked_id" <> "with_evidence"."linked_id" AND "other_facts"."verdict" = 'is'))
        );
--> statement-breakpoint
COMMENT ON VIEW "person_voter_proposals" IS 'For each person not yet found on the voter list, voters whose first name and surname are words of their name, with the evidence beyond the name: their mailing addresses, their parcels.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "unlinked_names" AS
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
FROM "name_mentions_resolved" "m" WHERE "m"."status" = 'unlinked' GROUP BY "m"."name_key", "m"."address_key";
--> statement-breakpoint
CREATE OR REPLACE VIEW "dwellings" AS
WITH "members" AS (
SELECT
  "k"."source" AS "source",
  "k"."source_id" AS "source_id",
  "k"."dwelling_id" AS "dwelling_id",
  "k"."parcel_id" AS "parcel_id",
  "k"."street" AS "street",
  "k"."unit" AS "unit",
  "k"."room" AS "room",
  "k"."rule" AS "rule",
  "k"."evidence" AS "evidence",
  "k"."decided_on" AS "decided_on",
  "k"."decided_by" AS "decided_by",
  "k"."note" AS "note",
  count(*) OVER (PARTITION BY "k"."source", "k"."source_id") AS "record_dwellings"
FROM "dwelling_links" "k"
),
"identified" AS (
SELECT
  "members"."dwelling_id" AS "dwelling_id",
  min("members"."parcel_id") AS "parcel_id",
  min("members"."street") AS "street",
  min("members"."unit") AS "unit",
  bool_and("members"."rule" = 'parcel') AS "counted_only",
  string_agg(DISTINCT "members"."note", '; ' ORDER BY "members"."note") AS "note"
FROM "members" GROUP BY "members"."dwelling_id"
),
"regs" AS (
SELECT
  "members"."dwelling_id" AS "dwelling_id",
  list("reg"."registration_id" ORDER BY "reg"."registration_id") AS "registration_ids",
  coalesce(list("reg"."registration_id" ORDER BY "reg"."registration_id") FILTER (WHERE "reg"."is_active"), []) AS "active_registration_ids",
  count(*) FILTER (WHERE "members"."room" IS NOT NULL AND "reg"."is_active")::INTEGER AS "room_registrations",
  arg_max("reg"."community_council", "reg"."geocoded_lat" IS NOT NULL) AS "community_council",
  arg_max("reg"."geocoded_lat", "reg"."geocoded_lat" IS NOT NULL) AS "lat",
  arg_max("reg"."geocoded_lng", "reg"."geocoded_lat" IS NOT NULL) AS "lng"
FROM "members"
          JOIN "registrations" "reg" ON "reg"."registration_id" = "members"."source_id"
          WHERE "members"."source" = 'registration'
          GROUP BY "members"."dwelling_id"
),
"lists" AS (
SELECT
  "members"."dwelling_id" AS "dwelling_id",
  list("listing"."listing_id" ORDER BY "listing"."listing_id") AS "listing_ids",
  count(*) FILTER (WHERE NOT ("members"."record_dwellings" = 1))::INTEGER AS "shared_listings",
  count(*) FILTER (WHERE "members"."record_dwellings" = 1 AND "listing"."listing_type" = 'entire_home')::INTEGER AS "entire_home_listings",
  count(*) FILTER (WHERE "members"."record_dwellings" = 1 AND "listing"."listing_type" <> 'entire_home')::INTEGER AS "room_listings",
  mode(CASE WHEN "listing"."bedrooms" = 'Studio' THEN 0 ELSE try_cast(split_part("listing"."bedrooms", ' ', 1) AS INTEGER) END ORDER BY CASE WHEN "listing"."bedrooms" = 'Studio' THEN 0 ELSE try_cast(split_part("listing"."bedrooms", ' ', 1) AS INTEGER) END DESC) FILTER (WHERE "members"."record_dwellings" = 1 AND "listing"."listing_type" = 'entire_home') AS "bedrooms",
  list(DISTINCT "listing"."host_id") AS "host_ids",
  arg_max("listing"."location_lat", "listing"."location_is_exact") FILTER (WHERE "listing"."location_is_exact") AS "exact_lat",
  arg_max("listing"."location_lng", "listing"."location_is_exact") FILTER (WHERE "listing"."location_is_exact") AS "exact_lng",
  any_value("listing"."location_lat") AS "lat",
  any_value("listing"."location_lng") AS "lng"
FROM "members" JOIN "listings_active" "listing" ON "listing"."listing_id"::VARCHAR = "members"."source_id"
          WHERE "members"."source" = 'listing' GROUP BY "members"."dwelling_id"
),
"core" AS (
SELECT
  "identified"."dwelling_id" AS "dwelling_id",
  "identified"."street" AS "street",
  "identified"."unit" AS "unit",
  "identified"."parcel_id" AS "parcel_id",
  "regs"."community_council" AS "registration_community_council",
  coalesce("regs"."lat", "lists"."exact_lat") AS "lat",
  coalesce("regs"."lng", "lists"."exact_lng") AS "lng",
  "lists"."lat" AS "listing_lat",
  "lists"."lng" AS "listing_lng",
  coalesce("regs"."registration_ids", []) AS "registration_ids",
  coalesce("regs"."active_registration_ids", []) AS "active_registration_ids",
  coalesce("regs"."room_registrations", 0) AS "room_registrations",
  coalesce("lists"."listing_ids", []) AS "listing_ids",
  coalesce("lists"."shared_listings", 0) AS "shared_listings",
  coalesce("lists"."entire_home_listings", 0) AS "entire_home_listings",
  coalesce("lists"."room_listings", 0) AS "room_listings",
  "lists"."bedrooms" AS "bedrooms",
  coalesce("lists"."host_ids", []) AS "host_ids",
  "identified"."counted_only" AS "counted_only",
  "identified"."note" AS "note"
FROM "identified"
          LEFT JOIN "regs" ON "regs"."dwelling_id" = "identified"."dwelling_id"
          LEFT JOIN "lists" ON "lists"."dwelling_id" = "identified"."dwelling_id"
),
"links" AS (
SELECT
  "name_links"."source" AS "source",
  "name_links"."record_key" AS "record_key",
  "name_links"."role" AS "role",
  "name_links"."name" AS "name",
  "name_links"."address" AS "address",
  "name_links"."city" AS "city",
  "name_links"."state" AS "state",
  "name_links"."name_key" AS "name_key",
  "name_links"."address_key" AS "address_key",
  "name_links"."str_active" AS "str_active",
  "name_links"."community_council" AS "community_council",
  "name_links"."parcel_id" AS "parcel_id",
  "name_links"."rule" AS "rule",
  "name_links"."linked_id" AS "linked_id",
  "name_links"."ids_named" AS "ids_named"
FROM "name_links"
),
"linked_ids" AS (
SELECT
  "dwelling_links"."dwelling_id" AS "dwelling_id",
  list(DISTINCT "dwelling_links"."linked_id" ORDER BY "dwelling_links"."linked_id") FILTER (WHERE "dwelling_links"."role" = 'owner') AS "owned_by",
  list(DISTINCT "dwelling_links"."linked_id" ORDER BY "dwelling_links"."linked_id") FILTER (WHERE "dwelling_links"."role" = 'registrant') AS "registered_by",
  list(DISTINCT "dwelling_links"."linked_id" ORDER BY "dwelling_links"."linked_id") FILTER (WHERE "dwelling_links"."role" = 'host') AS "hosted_by"
FROM (
SELECT
  "core"."dwelling_id" AS "dwelling_id",
  "links"."role" AS "role",
  "links"."linked_id" AS "linked_id"
FROM "core" JOIN "links"
            ON "links"."source" = 'property_parcels' AND "links"."record_key" = "core"."parcel_id"
UNION ALL
SELECT
  "core_registrations"."dwelling_id" AS "dwelling_id",
  "links"."role" AS "role",
  "links"."linked_id" AS "linked_id"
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
  "links"."linked_id" AS "linked_id"
FROM (
SELECT
  "core"."dwelling_id" AS "dwelling_id",
  unnest("core"."host_ids")::VARCHAR AS "record_key"
FROM "core"
) "core_hosts" JOIN "links"
            ON "links"."source" = 'hosts' AND "links"."record_key" = "core_hosts"."record_key"
UNION ALL
SELECT
  "core_listings"."dwelling_id" AS "dwelling_id",
  'host' AS "role",
  "links"."linked_id" AS "linked_id"
FROM (
SELECT
  "core"."dwelling_id" AS "dwelling_id",
  unnest("core"."listing_ids") AS "listing_id"
FROM "core"
) "core_listings"
            JOIN "listing_cohosts" "c" ON "c"."listing_id" = "core_listings"."listing_id"
            JOIN "links" ON "links"."source" = 'cohosts' AND "links"."record_key" = "c"."host_profile_id"::VARCHAR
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
            WHEN "core"."entire_home_listings" > 0 OR "core"."shared_listings" > 0 THEN 'listed_whole'
            WHEN "core"."room_listings" > 0 THEN 'listed_rooms'
            WHEN len("core"."active_registration_ids") > 0 THEN 'registered'
            ELSE 'none'
          END AS "str_status",
  "core"."bedrooms" AS "bedrooms",
  "core"."registration_ids" AS "registration_ids",
  "core"."active_registration_ids" AS "active_registration_ids",
  "core"."room_registrations" AS "room_registrations",
  "core"."listing_ids" AS "listing_ids",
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
  coalesce("linked_ids"."owned_by", []) AS "owned_by",
  coalesce("linked_ids"."registered_by", []) AS "registered_by",
  coalesce("linked_ids"."hosted_by", []) AS "hosted_by",
  "core"."note" AS "note"
FROM "core"
          LEFT JOIN "property_parcels" "p" ON "p"."parcel_id" = "core"."parcel_id"
          LEFT JOIN "parcel_addresses" "pa" ON "pa"."parcel_id" = "core"."parcel_id"
          LEFT JOIN "linked_ids" ON "linked_ids"."dwelling_id" = "core"."dwelling_id";
--> statement-breakpoint
COMMENT ON VIEW "dwellings" IS 'One row per identified dwelling: one that can be told apart from the others on its parcel. A parcel the Muni counts one living unit on has one by itself; elsewhere a registration, a listing or a reviewer has to single it out, and parcel_dwellings counts the rest. Its address and parcel, the records linked to it, its STR status (listed_whole, listed_rooms, registered, none), listing_ids, every active listing that rents it out, alone or together with other dwellings, bedrooms and listing counts from the listings of it alone, its parcel''s facts and owner of record, and the people and organizations linked to its owner, registrants, and hosts and co-hosts. dwelling_id is made from what identifies it, so it changes when that does. counted_only: nothing but the Muni''s count of living units says it exists.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "parcel_dwellings" AS
WITH "d" AS (
SELECT
  "w"."parcel_id" AS "parcel_id",
  count(*)::INTEGER AS "identified",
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
  greatest(coalesce(CASE WHEN "p"."total_living_units" > 2 AND "p"."land_use" IN ('Condo (Fee simple)', 'Residential 1 Family')
    THEN 1 ELSE "p"."total_living_units" END, 0), coalesce("d"."identified", 0)) AS "dwellings",
  coalesce("d"."identified", 0) AS "dwellings_identified",
  coalesce("d"."listed_whole", 0) AS "listed_whole",
  coalesce("d"."listed_rooms", 0) AS "listed_rooms",
  coalesce("d"."registered_only", 0) AS "registered_only",
  greatest(coalesce(CASE WHEN "p"."total_living_units" > 2 AND "p"."land_use" IN ('Condo (Fee simple)', 'Residential 1 Family')
    THEN 1 ELSE "p"."total_living_units" END, 0) - coalesce("d"."identified", 0), 0) AS "dwellings_unidentified",
  greatest(coalesce("d"."identified", 0) - coalesce(CASE WHEN "p"."total_living_units" > 2 AND "p"."land_use" IN ('Condo (Fee simple)', 'Residential 1 Family')
    THEN 1 ELSE "p"."total_living_units" END, 0), 0) AS "dwellings_over",
  coalesce("d"."dwelling_ids", []) AS "dwelling_ids"
FROM "property_parcels" "p" LEFT JOIN "d" ON "d"."parcel_id" = "p"."parcel_id";
--> statement-breakpoint
COMMENT ON VIEW "parcel_dwellings" IS 'One row per parcel: living units, homeowner exemption, how many dwellings it has (dwellings: living_units, or how many are identified when that is more), how many are identified (dwellings_identified, with their dwelling_ids and counts by STR status) and how many are not (dwellings_unidentified). dwellings_over: how many more are identified than living_units.';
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
  "dwellings"."owned_by" AS "owned_by",
  "dwellings"."registered_by" AS "registered_by",
  "dwellings"."hosted_by" AS "hosted_by",
  "dwellings"."note" AS "note"
FROM "dwellings"
)
SELECT
  'parcel_over' AS "kind",
  unnest("p"."dwelling_ids") AS "dwelling_id",
  "p"."dwellings_identified" || ' dwellings on parcel ' || "p"."parcel_id" || ' with '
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
  'listing_only' AS "kind",
  "d"."dwelling_id" AS "dwelling_id",
  'known only from listing ' || "d"."listing_ids"[1] AS "detail"
FROM "d"
            WHERE len("d"."registration_ids") = 0 AND "d"."parcel_id" IS NULL AND len("d"."listing_ids") > 0;
--> statement-breakpoint
COMMENT ON VIEW "dwelling_conflicts" IS 'Dwellings to review: kind parcel_over, several_whole_listings or listing_only, with a detail.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "linkage_coverage" AS
WITH "placed" AS (
SELECT
  "d"."source" AS "source",
  "d"."source_id" AS "source_id",
  CASE WHEN count("d"."parcel_id") = 0 THEN 'unlinked'
            WHEN bool_or("d"."rule" = 'reviewed') THEN 'reviewed' ELSE 'by_rule' END AS "state"
FROM "dwelling_links" "d" GROUP BY "d"."source", "d"."source_id"
),
"lodged" AS (
SELECT DISTINCT
  "g"."listing_id" AS "listing_id"
FROM "listing_lodgings" "g"
),
"found" AS (
SELECT DISTINCT
  "c"."listing_id" AS "listing_id"
FROM "curated_listing_registrations" "c" WHERE "c"."verdict" = 'is'
),
"rejected" AS (
SELECT DISTINCT
  "c"."listing_id" AS "listing_id",
  "c"."registration_id" AS "registration_id"
FROM "curated_listing_registrations" "c" WHERE "c"."verdict" = 'is_not'
),
"str" AS (
SELECT DISTINCT
  "k"."linked_id" AS "linked_id"
FROM "name_links" "k" WHERE "k"."str_active"
),
"known" AS (
SELECT
  "f"."linked_id" AS "linked_id"
FROM "name_facts" "f" WHERE "f"."verdict" <> 'is_not'
UNION ALL
SELECT
  "p"."person_id" AS "linked_id"
FROM "curated_people" "p"
UNION ALL
SELECT
  "q"."org_id" AS "linked_id"
FROM "curated_orgs" "q"
UNION ALL
SELECT
  "o"."org_id" AS "linked_id"
FROM "org_relations" "o"
),
"peopled" AS (
SELECT DISTINCT
  "o"."org_id" AS "org_id"
FROM "org_relations" "o" WHERE starts_with("o"."linked_id", 'psn')
),
"items" AS (
SELECT
  'listing_dwelling' AS "link",
  "l"."is_active" AS "is_active",
  CASE WHEN "lodged"."listing_id" IS NOT NULL THEN 'not_applicable' ELSE coalesce("placed"."state", 'unlinked') END AS "state"
FROM "listings" "l"
            LEFT JOIN "placed" ON "placed"."source" = 'listing' AND "placed"."source_id" = "l"."listing_id"::VARCHAR
            LEFT JOIN "lodged" ON "lodged"."listing_id" = "l"."listing_id"
            WHERE "l"."valid_to" IS NULL
UNION ALL
SELECT
  'listing_registration' AS "link",
  "l"."is_active" AS "is_active",
  CASE WHEN "found"."listing_id" IS NOT NULL THEN 'reviewed'
            WHEN "r"."registration_id" IS NOT NULL AND "rejected"."listing_id" IS NULL THEN 'by_rule'
            WHEN "lodged"."listing_id" IS NOT NULL THEN 'not_applicable' ELSE 'unlinked' END AS "state"
FROM "listings" "l"
            LEFT JOIN "registrations" "r" ON "r"."registration_id" = "l"."registration_id"
            LEFT JOIN "rejected" ON "rejected"."listing_id" = "l"."listing_id" AND "rejected"."registration_id" = "l"."registration_id"
            LEFT JOIN "found" ON "found"."listing_id" = "l"."listing_id"
            LEFT JOIN "lodged" ON "lodged"."listing_id" = "l"."listing_id"
            WHERE "l"."valid_to" IS NULL
UNION ALL
SELECT
  'registration_dwelling' AS "link",
  "r"."is_active" AS "is_active",
  coalesce("placed"."state", 'unlinked') AS "state"
FROM "registrations" "r" LEFT JOIN "placed" ON "placed"."source" = 'registration' AND "placed"."source_id" = "r"."registration_id"
UNION ALL
SELECT
  'owner_name' AS "link",
  "m"."str_active" AS "is_active",
  CASE WHEN "m"."status" = 'ignored' THEN 'not_applicable'
              WHEN "m"."status" <> 'linked' THEN "m"."status"
              WHEN starts_with("m"."rule", 'reviewed') THEN 'reviewed' ELSE 'by_rule' END AS "state"
FROM "name_mentions_resolved" "m" WHERE "m"."role" = 'owner'
UNION ALL
SELECT
  'registrant_name' AS "link",
  "m"."str_active" AS "is_active",
  CASE WHEN "m"."status" = 'ignored' THEN 'not_applicable'
              WHEN "m"."status" <> 'linked' THEN "m"."status"
              WHEN starts_with("m"."rule", 'reviewed') THEN 'reviewed' ELSE 'by_rule' END AS "state"
FROM "name_mentions_resolved" "m" WHERE "m"."role" = 'registrant'
UNION ALL
SELECT
  'host_name' AS "link",
  "m"."str_active" AS "is_active",
  CASE WHEN "m"."status" = 'ignored' THEN 'not_applicable'
              WHEN "m"."status" <> 'linked' THEN "m"."status"
              WHEN starts_with("m"."rule", 'reviewed') THEN 'reviewed' ELSE 'by_rule' END AS "state"
FROM "name_mentions_resolved" "m" WHERE "m"."role" = 'host'
UNION ALL
SELECT
  'cohost_name' AS "link",
  "m"."str_active" AS "is_active",
  CASE WHEN "m"."status" = 'ignored' THEN 'not_applicable'
              WHEN "m"."status" <> 'linked' THEN "m"."status"
              WHEN starts_with("m"."rule", 'reviewed') THEN 'reviewed' ELSE 'by_rule' END AS "state"
FROM "name_mentions_resolved" "m" WHERE "m"."role" = 'cohost'
UNION ALL
SELECT
  'person_voter' AS "link",
  "n"."linked_id" IN (SELECT "str"."linked_id" FROM "str") AS "is_active",
  CASE WHEN NOT starts_with("n"."linked_id", 'psnvoter') THEN 'unlinked'
      WHEN "n"."linked_id" IN (SELECT "known"."linked_id" FROM "known") THEN 'reviewed' ELSE 'by_rule' END AS "state"
FROM "linked_names" "n" WHERE "n"."kind" = 'person'
UNION ALL
SELECT
  'company_filing' AS "link",
  "n"."linked_id" IN (SELECT "str"."linked_id" FROM "str") AS "is_active",
  CASE WHEN NOT starts_with("n"."linked_id", 'orgstate') THEN 'unlinked'
      WHEN "n"."linked_id" IN (SELECT "known"."linked_id" FROM "known") THEN 'reviewed' ELSE 'by_rule' END AS "state"
FROM "linked_names" "n" WHERE "n"."kind" = 'company'
UNION ALL
SELECT
  'org_people' AS "link",
  "n"."linked_id" IN (SELECT "str"."linked_id" FROM "str") AS "is_active",
  CASE WHEN "n"."linked_id" IN (SELECT "peopled"."org_id" FROM "peopled") THEN 'reviewed' ELSE 'unlinked' END AS "state"
FROM "linked_names" "n" WHERE "n"."kind" IN ('company', 'trust')
)
SELECT
  "items"."link" AS "link",
  'str' AS "scope",
  count(*) FILTER (WHERE "items"."state" = 'reviewed')::INTEGER AS "reviewed",
  count(*) FILTER (WHERE "items"."state" = 'by_rule')::INTEGER AS "by_rule",
  count(*) FILTER (WHERE "items"."state" = 'conflict')::INTEGER AS "conflict",
  count(*) FILTER (WHERE "items"."state" = 'unlinked')::INTEGER AS "unlinked",
  count(*) FILTER (WHERE "items"."state" = 'not_applicable')::INTEGER AS "not_applicable"
FROM "items" WHERE "items"."is_active" GROUP BY "items"."link"
UNION ALL
SELECT
  "items"."link" AS "link",
  'all' AS "scope",
  count(*) FILTER (WHERE "items"."state" = 'reviewed')::INTEGER AS "reviewed",
  count(*) FILTER (WHERE "items"."state" = 'by_rule')::INTEGER AS "by_rule",
  count(*) FILTER (WHERE "items"."state" = 'conflict')::INTEGER AS "conflict",
  count(*) FILTER (WHERE "items"."state" = 'unlinked')::INTEGER AS "unlinked",
  count(*) FILTER (WHERE "items"."state" = 'not_applicable')::INTEGER AS "not_applicable"
FROM "items"  GROUP BY "items"."link";
--> statement-breakpoint
COMMENT ON VIEW "linkage_coverage" IS 'How many of each kind of link are made by a reviewer, by_rule, in conflict, unlinked or not_applicable. scope str: behind active short-term rentals; all: every one.';
