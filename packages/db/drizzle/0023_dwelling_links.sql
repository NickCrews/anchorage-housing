-- A listing of several dwellings has a placement in each, like any other
-- record, so `relation` ('is' or 'covers') goes: `dwelling_members` counts how
-- many dwellings a record is in. The rule takes its place in the primary key.
--
-- DuckDB cannot change a primary key, so the table is made again from a copy.
-- Placements that differed only in `relation` become one, open if any was.
CREATE TEMP TABLE "dwelling_assignments_copy" AS
SELECT * EXCLUDE ("relation") FROM "dwelling_assignments"
QUALIFY row_number() OVER (
  PARTITION BY "source", "source_id", "dwelling_id", "rule", "assigned_on"
  ORDER BY "ended_on" DESC NULLS FIRST, "relation"
) = 1;--> statement-breakpoint
DROP TABLE "dwelling_assignments";--> statement-breakpoint
CREATE TABLE "dwelling_assignments" (
	"assigned_on" date NOT NULL,
	"source" varchar NOT NULL,
	"source_id" varchar NOT NULL,
	"dwelling_id" varchar NOT NULL,
	"room" varchar,
	"rule" varchar NOT NULL,
	"evidence" varchar,
	"ended_on" date,
	CONSTRAINT "dwelling_assignments_source_source_id_dwelling_id_rule_assigned_on_pk" PRIMARY KEY("source","source_id","dwelling_id","rule","assigned_on")
);--> statement-breakpoint
INSERT INTO "dwelling_assignments" SELECT * FROM "dwelling_assignments_copy";--> statement-breakpoint
DROP TABLE "dwelling_assignments_copy";--> statement-breakpoint
UPDATE "curated_dwelling_decisions" SET "verdict" = 'is' WHERE "verdict" = 'covers';--> statement-breakpoint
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
  "a"."room" AS "room",
  "a"."rule" AS "rule",
  "a"."evidence" AS "evidence",
  "a"."ended_on" AS "ended_on"
FROM "dwelling_assignments" "a" WHERE "a"."ended_on" IS NULL AND NOT EXISTS (
          SELECT 1 FROM "decided"
          WHERE "decided"."source" = "a"."source" AND "decided"."source_id" = "a"."source_id"
            AND ("decided"."dwelling_id" = "a"."dwelling_id" OR ("decided"."verdict" = 'is' AND "a"."source" <> 'parcel'))
        )
        QUALIFY CASE WHEN "a"."rule" IN ('combo@1', 'combo@2') THEN 1 WHEN "a"."rule" = 'unlinked@1' THEN 3 ELSE 2 END = min(CASE WHEN "a"."rule" IN ('combo@1', 'combo@2') THEN 1 WHEN "a"."rule" = 'unlinked@1' THEN 3 ELSE 2 END) OVER (PARTITION BY "a"."source", "a"."source_id")
),
"placed" AS (
SELECT
  "rule_rows"."source" AS "source",
  "rule_rows"."source_id" AS "source_id",
  "rule_rows"."dwelling_id" AS "dwelling_id",
  "rule_rows"."room" AS "room",
  "rule_rows"."rule" AS "rule",
  "rule_rows"."assigned_on" AS "since",
  NULL::VARCHAR AS "decided_by",
  "rule_rows"."evidence" AS "evidence"
FROM "rule_rows"
UNION ALL
SELECT
  "decided"."source" AS "source",
  "decided"."source_id" AS "source_id",
  "decided"."dwelling_id" AS "dwelling_id",
  "decided"."room" AS "room",
  'decision' AS "rule",
  "decided"."decided_on" AS "since",
  "decided"."decided_by" AS "decided_by",
  "decided"."note" AS "evidence"
FROM "decided" WHERE "decided"."verdict" = 'is'
),
"merged" AS (
SELECT
  "placed"."source" AS "source",
  "placed"."source_id" AS "source_id",
  coalesce("m"."merged_into", "placed"."dwelling_id") AS "dwelling_id",
  "placed"."room" AS "room",
  "placed"."rule" AS "rule",
  "placed"."since" AS "since",
  "placed"."decided_by" AS "decided_by",
  "placed"."evidence" AS "evidence",
  "placed"."dwelling_id" AS "assigned_dwelling_id"
FROM "placed" LEFT JOIN "dwelling_merge_targets" "m" ON "m"."dwelling_id" = "placed"."dwelling_id"
          QUALIFY row_number() OVER (
            PARTITION BY coalesce("m"."merged_into", "placed"."dwelling_id"), "placed"."source", "placed"."source_id" ORDER BY "placed"."since" DESC
          ) = 1
)
SELECT
  "merged"."dwelling_id" AS "dwelling_id",
  "merged"."assigned_dwelling_id" AS "assigned_dwelling_id",
  "merged"."source" AS "source",
  "merged"."source_id" AS "source_id",
  (count(*) OVER (PARTITION BY "merged"."source", "merged"."source_id"))::INTEGER AS "record_dwellings",
  "merged"."room" AS "room",
  "merged"."rule" AS "rule",
  "merged"."since" AS "since",
  "merged"."decided_by" AS "decided_by",
  "merged"."evidence" AS "evidence"
FROM "merged";
--> statement-breakpoint
COMMENT ON VIEW "dwelling_members" IS 'A step other views share; read dwelling_listings, dwelling_registrations and dwellings.parcel_id instead. One row per record (parcel, registration, listing) and dwelling it belongs to, after decisions and merges. record_dwellings: how many dwellings the record is in. rule: the rule that placed it, or decision. A parcel''s rows are what the Muni''s count of living units says, before corrections.';
--> statement-breakpoint
CREATE OR REPLACE VIEW "dwellings" AS
WITH "members" AS (
SELECT
  "dwelling_members"."dwelling_id" AS "dwelling_id",
  "dwelling_members"."assigned_dwelling_id" AS "assigned_dwelling_id",
  "dwelling_members"."source" AS "source",
  "dwelling_members"."source_id" AS "source_id",
  "dwelling_members"."record_dwellings" AS "record_dwellings",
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
  mode(CASE WHEN "listing"."bedrooms" = 'Studio' THEN 0 ELSE try_cast(split_part("listing"."bedrooms", ' ', 1) AS INTEGER) END) FILTER (WHERE "members"."record_dwellings" = 1 AND "listing"."listing_type" = 'entire_home') AS "bedrooms",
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
  coalesce("lists"."shared_listings", 0) AS "shared_listings",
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
COMMENT ON VIEW "dwellings" IS 'One row per dwelling not merged into another, with members or created by hand: its address and parcel with corrections applied, its members, its STR status (listed_whole, listed_rooms, registered, none), listing_ids, every active listing that rents it out, alone or together with other dwellings, bedrooms and listing counts from the listings of it alone, its parcel''s facts and owner of record, and the entities linked to its owner, registrants and hosts. counted_only: nothing but the Muni''s count of living units says it exists, so on a parcel with several, which of them it is is not known.';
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
            JOIN "dwelling_members" "m" ON "m"."dwelling_id" = "d"."dwelling_id" AND "m"."source" = 'registration'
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
  "a"."source" || ' ' || "a"."source_id" AS "detail"
FROM "dwelling_assignments" "a"
UNION ALL
SELECT
  "a"."dwelling_id" AS "dwelling_id",
  "a"."ended_on" AS "on_date",
  'left' AS "event",
  "a"."rule" AS "actor",
  "a"."source" || ' ' || "a"."source_id" AS "detail"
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
CREATE OR REPLACE VIEW "dwelling_listings" AS
SELECT
  "m"."dwelling_id" AS "dwelling_id",
  "m"."source_id"::BIGINT AS "listing_id",
  "m"."record_dwellings" AS "dwellings_in_listing",
  "m"."room" AS "room",
  "m"."rule" AS "rule",
  "m"."since" AS "since",
  "m"."decided_by" AS "decided_by",
  "m"."evidence" AS "evidence"
FROM "dwelling_members" "m" WHERE "m"."source" = 'listing';
--> statement-breakpoint
COMMENT ON VIEW "dwelling_listings" IS 'One row per dwelling and listing that rents it out, or a room in it, active or not. dwellings_in_listing: how many dwellings the listing rents out together; 1 for a listing of this dwelling alone. room: the room, when its registration names one. rule: the rule that linked them, or decision. evidence: what the rule matched on, or the note on the decision.';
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
          WHERE "a"."dwelling_id" IN (SELECT "gone"."dwelling_id" FROM "gone") AND "a"."source" <> 'parcel'
          QUALIFY "a"."ended_on" = max("a"."ended_on") OVER (PARTITION BY "a"."dwelling_id")
),
"now_in" AS (
SELECT
  "last_members"."dwelling_id" AS "dwelling_id",
  mode("m"."dwelling_id") AS "redirect_to"
FROM "last_members"
          JOIN "dwelling_members" "m" ON "m"."source" = "last_members"."source" AND "m"."source_id" = "last_members"."source_id" AND "m"."record_dwellings" = 1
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
--> statement-breakpoint
CREATE OR REPLACE VIEW "dwelling_registrations" AS
SELECT
  "m"."dwelling_id" AS "dwelling_id",
  "m"."source_id" AS "registration_id",
  "m"."room" AS "room",
  "m"."rule" AS "rule",
  "m"."since" AS "since",
  "m"."decided_by" AS "decided_by",
  "m"."evidence" AS "evidence"
FROM "dwelling_members" "m" WHERE "m"."source" = 'registration';
--> statement-breakpoint
COMMENT ON VIEW "dwelling_registrations" IS 'One row per dwelling and registration for it, or for a room in it, active or not. room: the room its address names. rule: the rule that linked them, or decision. evidence: what the rule matched on, or the note on the decision.';
