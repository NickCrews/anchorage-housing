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
