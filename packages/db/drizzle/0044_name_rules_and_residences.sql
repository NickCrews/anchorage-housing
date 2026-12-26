-- A name can link to several people, so the primary key gains linked_id.
-- DuckDB cannot change a primary key, so the table is made again with its rows.
CREATE TEMP TABLE kept_name_links AS SELECT * FROM derived_name_links;--> statement-breakpoint
DROP TABLE derived_name_links;--> statement-breakpoint
CREATE TABLE "derived_name_links" (
	"name_key" varchar NOT NULL,
	"address_key" varchar NOT NULL,
	"linked_id" varchar NOT NULL,
	"rule" varchar NOT NULL,
	"unlinked_people" varchar[],
	CONSTRAINT "derived_name_links_name_key_address_key_linked_id_pk" PRIMARY KEY("name_key","address_key","linked_id")
);
--> statement-breakpoint
INSERT INTO derived_name_links BY NAME SELECT * FROM kept_name_links;--> statement-breakpoint
DROP TABLE kept_name_links;--> statement-breakpoint
CREATE TABLE "nicknames" (
	"name" varchar NOT NULL,
	"nickname" varchar NOT NULL,
	CONSTRAINT "nicknames_name_nickname_pk" PRIMARY KEY("name","nickname")
);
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
"ruled" AS (
SELECT
  "dl"."name_key" AS "name_key",
  "dl"."address_key" AS "address_key",
  list("dl"."linked_id" ORDER BY "dl"."linked_id") AS "linked_ids",
  any_value("dl"."rule") AS "rule",
  any_value("dl"."unlinked_people") AS "unlinked_people"
FROM "derived_name_links" "dl" GROUP BY "dl"."name_key", "dl"."address_key"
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
            WHEN "links"."status" IS NULL THEN "ruled"."linked_ids" END AS "linked_ids",
  CASE WHEN "links"."status" = 'conflict' THEN "links"."linked_ids" END AS "conflict_ids",
  CASE WHEN "links"."status" IS NULL THEN "ruled"."unlinked_people" END AS "unlinked_people",
  coalesce("links"."rule", "ruled"."rule") AS "rule",
  coalesce("links"."status", CASE WHEN "ruled"."name_key" IS NOT NULL THEN 'linked' END, 'unlinked') AS "status"
FROM "m"
          LEFT JOIN "links" ON "links"."name_key" = "m"."name_key" AND "links"."address_key" = "m"."address_key"
          LEFT JOIN "ruled" ON "ruled"."name_key" = "m"."name_key" AND "ruled"."address_key" = "m"."address_key";
--> statement-breakpoint
COMMENT ON VIEW "name_mentions_resolved" IS 'name_mentions with the people and organizations its evidence key is linked to (linked_ids), the rule that links it (reviewed_at_address, reviewed_name, or a rule: one_filing, one_voter, each_voter, only_voter, owner_registered or host_first_name), the people it lists whom a rule found nobody for (unlinked_people), and status: linked, conflict, ignored or unlinked.';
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
WITH "muni_districts" AS (
SELECT
  ltrim(split_part("v"."district_precinct", '-', 1), '0') AS "district"
FROM "state_voters" "v" WHERE NOT upper("v"."residence_address") = 'PRIVATE' GROUP BY ltrim(split_part("v"."district_precinct", '-', 1), '0')
          HAVING avg((upper(trim("v"."residence_city")) IN ('ANCHORAGE', 'EAGLE RIVER', 'CHUGIAK', 'GIRDWOOD', 'INDIAN', 'BIRD CREEK', 'PETERS CREEK', 'EKLUTNA', 'JBER'))::INTEGER) > 0.95
),
"voters" AS (
SELECT
  "e"."linked_id" AS "linked_id",
  upper("v"."residence_address") = 'PRIVATE' AS "confidential",
  regexp_replace(regexp_replace(upper("v"."residence_address"), '\bLP\b', 'LOOP', 'g'), '\bWY\b', 'WAY', 'g') AS "residence",
  "v"."residence_city" AS "residence_city",
  ltrim(split_part("v"."district_precinct", '-', 1), '0') AS "district",
  "v"."mailing_address1" AS "mail",
  "v"."mailing_city" AS "mail_city",
  "v"."mailing_state" AS "mail_state",
  "v"."list_date"::VARCHAR AS "list_date"
FROM "linked_names" "e" JOIN "state_voters" "v" ON 'psnvoter' || "v"."voter_id" = "e"."linked_id"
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
  CASE WHEN "keyed"."basis" = 'voter_residence' AND "keyed"."linked_id" IN (SELECT "voters"."linked_id" FROM "voters" WHERE "voters"."confidential")
            THEN (SELECT 'House District ' || "voters"."district" || CASE WHEN "voters"."district" IN (FROM "muni_districts") THEN ', Anchorage' ELSE '' END
              FROM "voters" WHERE "voters"."linked_id" = "keyed"."linked_id")
            WHEN nullif(trim("keyed"."city"), '') IS NOT NULL THEN concat_ws(', ', nullif(array_to_string(list_transform(list_filter(string_split_regex(lower("keyed"."city"), '\s+'), lambda w: w <> ''), lambda w: CASE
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
COMMENT ON VIEW "linked_places" IS 'Where each person or organization lives, works or gets mail, no finer than a community council, a city or, for a confidential voter, a State House district: a row per linked id, basis (voter_residence, voter_mail, owner_mail, license_office, license_mail) and place.';
--> statement-breakpoint
COMMENT ON COLUMN "linked_places"."community_council" IS 'The council of the parcel at the address, in the Muni. NULL for a post office box, an address outside the Muni or one no parcel has.';
--> statement-breakpoint
COMMENT ON COLUMN "linked_places"."confidential" IS 'The voter list withholds this residence, so place is the State House district it gives.';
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
  "name_mentions_resolved"."unlinked_people" AS "unlinked_people",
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
  count(*) FILTER (WHERE "m"."status" = 'linked' AND NOT starts_with("m"."rule", 'reviewed'))::INTEGER AS "linked_by_rule",
  count(*) FILTER (WHERE "m"."status" = 'conflict')::INTEGER AS "conflict",
  count(*) FILTER (WHERE "m"."status" = 'ignored')::INTEGER AS "ignored",
  count(*) FILTER (WHERE "m"."status" = 'unlinked')::INTEGER AS "unlinked",
  count(*) FILTER (WHERE "m"."str_active")::INTEGER AS "str_mentions",
  count(*) FILTER (WHERE "m"."str_active" AND "m"."status" = 'linked')::INTEGER AS "str_linked",
  count(*) FILTER (WHERE "m"."str_active" AND "m"."status" = 'linked' AND NOT starts_with("m"."rule", 'reviewed'))::INTEGER AS "str_linked_by_rule",
  count(*) FILTER (WHERE "m"."str_active" AND "m"."status" = 'unlinked')::INTEGER AS "str_unlinked"
FROM "name_mentions_resolved" "m" GROUP BY "m"."source", "m"."role";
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
CREATE OR REPLACE VIEW "parcel_owner_voters" AS
WITH "links" AS (
SELECT
  "nl"."record_key" AS "record_key",
  "nl"."linked_id" AS "linked_id"
FROM "name_links" "nl" WHERE "nl"."source" = 'property_parcels'
),
"owned" AS (
SELECT DISTINCT
  "p"."parcel_id" AS "parcel_id",
  "links"."linked_id" AS "linked_id",
  CASE WHEN nullif(trim(regexp_replace(regexp_replace(upper("v"."residence_address"), '\bLP\b', 'LOOP', 'g'), '\bWY\b', 'WAY', 'g')), '') IS NULL THEN ''
    ELSE trim(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper(regexp_replace(regexp_replace(upper("v"."residence_address"), '\bLP\b', 'LOOP', 'g'), '\bWY\b', 'WAY', 'g')), '[.,#]', ' ', 'g'), '\bP\s*O\s*BOX\b|\bPOST OFFICE BOX\b', 'PO BOX', 'g'), '\bAVENUE\b', 'AVE', 'g'), '\bSTREET\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bCIRCLE\b', 'CIR', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bLANE\b', 'LN', 'g'), '\bCOURT\b', 'CT', 'g'), '\bPLACE\b', 'PL', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\bTERRACE\b', 'TER', 'g'), '\bNORTHEAST\b', 'NE', 'g'), '\bNORTHWEST\b', 'NW', 'g'), '\bSOUTHEAST\b', 'SE', 'g'), '\bSOUTHWEST\b', 'SW', 'g'), '\bNORTH\b', 'N', 'g'), '\bSOUTH\b', 'S', 'g'), '\bEAST\b', 'E', 'g'), '\bWEST\b', 'W', 'g'), '\b(SUITE|STE|UNIT|APT|APARTMENT|NO)\b', ' ', 'g'), '\s+', ' ', 'g')) || ' ' || coalesce(left(regexp_replace(NULL, '[^0-9]', '', 'g'), 5), '') || coalesce(' PMB ' || NULL, '')) END AS "home",
  CASE WHEN nullif(trim("p"."parcel_address"), '') IS NULL THEN ''
    ELSE trim(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("p"."parcel_address"), '[.,#]', ' ', 'g'), '\bP\s*O\s*BOX\b|\bPOST OFFICE BOX\b', 'PO BOX', 'g'), '\bAVENUE\b', 'AVE', 'g'), '\bSTREET\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'), '\bROAD\b', 'RD', 'g'), '\bCIRCLE\b', 'CIR', 'g'), '\bBOULEVARD\b', 'BLVD', 'g'), '\bLANE\b', 'LN', 'g'), '\bCOURT\b', 'CT', 'g'), '\bPLACE\b', 'PL', 'g'), '\bHIGHWAY\b', 'HWY', 'g'), '\bPARKWAY\b', 'PKWY', 'g'), '\bTERRACE\b', 'TER', 'g'), '\bNORTHEAST\b', 'NE', 'g'), '\bNORTHWEST\b', 'NW', 'g'), '\bSOUTHEAST\b', 'SE', 'g'), '\bSOUTHWEST\b', 'SW', 'g'), '\bNORTH\b', 'N', 'g'), '\bSOUTH\b', 'S', 'g'), '\bEAST\b', 'E', 'g'), '\bWEST\b', 'W', 'g'), '\b(SUITE|STE|UNIT|APT|APARTMENT|NO)\b', ' ', 'g'), '\s+', ' ', 'g')) || ' ' || coalesce(left(regexp_replace(NULL, '[^0-9]', '', 'g'), 5), '') || coalesce(' PMB ' || NULL, '')) END AS "street"
FROM "links" JOIN "property_parcels" "p" ON "p"."parcel_id" = "links"."record_key"
          JOIN "state_voters" "v" ON 'psnvoter' || "v"."voter_id" = "links"."linked_id"
          WHERE NOT upper("v"."residence_address") = 'PRIVATE'
)
SELECT
  "owned"."parcel_id" AS "parcel_id",
  "owned"."linked_id" AS "linked_id",
  CASE
            WHEN "owned"."home" = "owned"."street" OR starts_with("owned"."home", "owned"."street" || ' ')
              THEN CASE WHEN count(*) OVER (PARTITION BY "owned"."linked_id", "owned"."street") = 1 THEN true END
            WHEN string_split("owned"."home", ' ')[:2] <> string_split("owned"."street", ' ')[:2] THEN false END AS "votes_here"
FROM "owned" WHERE regexp_matches("owned"."home", '^[0-9]') AND regexp_matches("owned"."street", '^[0-9]+ [^ ]');
--> statement-breakpoint
COMMENT ON VIEW "parcel_owner_voters" IS 'Whether each owner of a parcel who is a voter is registered to vote at it. No row for a confidential residence.';
--> statement-breakpoint
COMMENT ON COLUMN "parcel_owner_voters"."votes_here" IS 'NULL where the addresses are too alike, or too many parcels share one, to say.';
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
"nickname_lists" AS (
SELECT
  "n"."name" AS "name",
  list("n"."nickname") AS "others"
FROM "nicknames" "n" GROUP BY "n"."name"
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
  string_split(trim(regexp_replace(regexp_replace(upper(coalesce("s"."middle_name", '')), '[''’]', '', 'g'), '[^A-Z0-9]+', ' ', 'g')), ' ') AS "middle_words",
  coalesce("nickname_lists"."others", []) AS "nicknames"
FROM "state_voters" "s" LEFT JOIN "nickname_lists" ON "nickname_lists"."name" = string_split(trim(regexp_replace(regexp_replace(upper(coalesce("s"."first_name", '')), '[''’]', '', 'g'), '[^A-Z0-9]+', ' ', 'g')), ' ')[1] WHERE 'psnvoter' || "s"."voter_id" NOT IN (SELECT "known"."linked_id" FROM "linked_names" "known")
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
  "voters"."middle_words" AS "middle_words",
  "voters"."nicknames" AS "nicknames"
FROM "person_words"
          JOIN "voters" ON "voters"."last_words"[1] = "person_words"."word"
          JOIN "persons" ON "persons"."linked_id" = "person_words"."linked_id"
          WHERE "voters"."first_words"[1] <> '' AND (
            list_has_all("persons"."words", "voters"."first_words")
              AND list_has_all(list_filter("persons"."words", lambda x: NOT list_contains("voters"."first_words", x)), "voters"."last_words")
            OR list_has_all("persons"."words", "voters"."last_words")
              AND list_has_any(list_filter("persons"."words", lambda x: NOT list_contains("voters"."last_words", x)), "voters"."nicknames"))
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
  "matched"."nicknames" AS "nicknames",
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
            AND NOT list_contains("matched"."last_words", x) AND NOT list_contains("matched"."nicknames", x) AND x NOT IN ('JR', 'SR', 'II', 'III', 'IV')) AS "middle_words_of_name"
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
  "keyed"."nicknames" AS "nicknames",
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
