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
