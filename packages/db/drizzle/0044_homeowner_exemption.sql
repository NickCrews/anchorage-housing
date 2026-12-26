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
  coalesce("p"."exemption_types_all" ILIKE '%PRIMARY RES%', false) AS "has_homeowner_exemption",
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
  coalesce("p"."exemption_types_all" ILIKE '%PRIMARY RES%', false) AS "has_homeowner_exemption",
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
