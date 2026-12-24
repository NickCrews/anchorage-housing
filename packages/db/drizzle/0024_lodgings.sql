CREATE TABLE "curated_lodging_decisions" (
	"seq" integer PRIMARY KEY NOT NULL,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"source" varchar NOT NULL,
	"source_id" varchar NOT NULL,
	"verdict" varchar NOT NULL,
	"lodging_id" varchar,
	"note" varchar
);
--> statement-breakpoint
CREATE TABLE "curated_lodgings" (
	"lodging_id" varchar PRIMARY KEY NOT NULL,
	"name" varchar NOT NULL,
	"lodging_kind" varchar NOT NULL,
	"parcel_id" varchar NOT NULL,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"evidence" varchar NOT NULL
);

--> statement-breakpoint
CREATE OR REPLACE VIEW "listing_lodgings" AS
WITH "latest" AS (
SELECT
  "d"."seq" AS "seq",
  "d"."decided_on" AS "decided_on",
  "d"."decided_by" AS "decided_by",
  "d"."source" AS "source",
  "d"."source_id" AS "source_id",
  "d"."verdict" AS "verdict",
  "d"."lodging_id" AS "lodging_id",
  "d"."note" AS "note"
FROM "curated_lodging_decisions" "d" QUALIFY row_number() OVER (PARTITION BY "d"."source", "d"."source_id" ORDER BY "d"."seq" DESC) = 1
),
"judged" AS (
SELECT
  "l"."listing_id" AS "listing_id",
  "l"."building_type" AS "building_type",
  CASE WHEN "of_listing"."verdict" IS NOT NULL THEN 'listing'
            WHEN "of_host"."verdict" IS NOT NULL THEN 'host'
            WHEN ("l"."registration_id" IS NULL AND ("l"."listing_type" = 'hotel_room'
      OR "l"."building_type" IN ('HOTEL', 'BOUTIQUE_HOTEL', 'HOSTEL'))) THEN 'airbnb_type' END AS "linked_by",
  coalesce("of_listing"."verdict", "of_host"."verdict", 'is') AS "verdict",
  CASE WHEN "of_listing"."verdict" IS NOT NULL THEN "of_listing"."lodging_id" ELSE "of_host"."lodging_id" END AS "lodging_id"
FROM "listings" "l"
          LEFT JOIN "latest" "of_listing" ON "of_listing"."source" = 'listing' AND "of_listing"."source_id" = "l"."listing_id"::VARCHAR
          LEFT JOIN "latest" "of_host" ON "of_host"."source" = 'host' AND "of_host"."source_id" = "l"."host_id"::VARCHAR
          WHERE "l"."valid_to" IS NULL
)
SELECT
  "judged"."listing_id" AS "listing_id",
  "judged"."linked_by" AS "linked_by",
  "g"."lodging_id" AS "lodging_id",
  "g"."name" AS "lodging_name",
  coalesce("g"."lodging_kind", CASE WHEN "judged"."building_type" = 'HOSTEL' THEN 'hostel' ELSE 'hotel' END) AS "lodging_kind",
  "g"."parcel_id" AS "parcel_id",
  "p"."parcel_address" AS "parcel_address",
  "p"."land_use" AS "parcel_land_use",
  "g"."evidence" AS "evidence"
FROM "judged"
          LEFT JOIN "curated_lodgings" "g" ON "g"."lodging_id" = "judged"."lodging_id"
          LEFT JOIN "property_parcels" "p" ON "p"."parcel_id" = "g"."parcel_id"
          WHERE "judged"."linked_by" IS NOT NULL AND "judged"."verdict" = 'is';
--> statement-breakpoint
COMMENT ON VIEW "listing_lodgings" IS 'One row per listing, active or not, in a hotel, motel, inn, hostel or other lodging. linked_by says why: a decision in dwellings/lodging_decisions.csv about the listing or its host, or airbnb_type, Airbnb''s own type for a listing that shows no registration. Only a decision gives the lodging''s name, parcel and evidence. A decision that a listing is not in a lodging leaves it out.';
