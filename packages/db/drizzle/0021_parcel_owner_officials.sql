CREATE OR REPLACE VIEW "parcel_owner_officials" AS
WITH RECURSIVE "filed" AS (
SELECT
  "se"."entity_number" AS "entity_number",
  "se"."legal_name" AS "legal_name",
  nullif(array_to_string(list_sort(list_distinct(string_split(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(upper("se"."legal_name"), '[''’]', '', 'g'), '\d+(\.\d+)?\s*%\s*(EACH\b|EA\b)?', ' ', 'g'), '%.*$', '', 'g'), '\bPMB\s*#?\s*\S+', ' ', 'g'), '\(TOD\)', ' ', 'g'), '[^A-Z0-9& ]', ' ', 'g'), '\bL L C\b|\bLIMITED LIABILITY (COMPANY|CO)\b|\bLTD LIABILITY (COMPANY|CO)\b', 'LLC', 'g'), '\bINCORPORATED\b', 'INC', 'g'), '\bCORPORATION\b', 'CORP', 'g'), '\bCOMPANY\b', 'CO', 'g'), '\b(THE|AND)\b|&', ' ', 'g'), '\s+', ' ', 'g')), ' '))), ' '), '') AS "name_key"
FROM "state_entities" "se" WHERE "se"."entity_type" NOT IN ('Business Name Registration', 'Name Reservation', 'Foreign Corporate Name Registration')
),
"named" AS (
SELECT
  "filed"."name_key" AS "name_key",
  any_value("filed"."entity_number") AS "entity_number"
FROM "filed" WHERE "filed"."name_key" IS NOT NULL GROUP BY "filed"."name_key" HAVING count(*) = 1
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
