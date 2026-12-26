ALTER TABLE "property_parcels" ADD COLUMN "condo_unit_number" varchar;--> statement-breakpoint
ALTER TABLE "property_parcels" ADD COLUMN "appraised_land_value" double precision;--> statement-breakpoint
ALTER TABLE "property_parcels" ADD COLUMN "appraised_building_value" double precision;--> statement-breakpoint
ALTER TABLE "property_parcels" ADD COLUMN "year_built" integer;