ALTER TABLE "property_parcels" ADD COLUMN "appraisal_year" integer;--> statement-breakpoint
ALTER TABLE "property_parcels" ADD COLUMN "lot_size" double precision;--> statement-breakpoint
ALTER TABLE "property_parcels" ADD COLUMN "tax_district" varchar;--> statement-breakpoint
ALTER TABLE "property_parcels" ADD COLUMN "taxable_value" double precision;--> statement-breakpoint
ALTER TABLE "property_parcels" ADD COLUMN "homeowner_exemption" double precision;--> statement-breakpoint
ALTER TABLE "property_parcels" ADD COLUMN "personal_exemption" double precision;--> statement-breakpoint
ALTER TABLE "property_parcels" ADD COLUMN "deed_date" date;--> statement-breakpoint
ALTER TABLE "property_parcels" ADD COLUMN "land_value_previous" double precision;--> statement-breakpoint
ALTER TABLE "property_parcels" ADD COLUMN "building_value_previous" double precision;--> statement-breakpoint
ALTER TABLE "property_parcels" ADD COLUMN "total_value_previous" double precision;--> statement-breakpoint
ALTER TABLE "property_parcels" ADD COLUMN "land_value_previous_2" double precision;--> statement-breakpoint
ALTER TABLE "property_parcels" ADD COLUMN "building_value_previous_2" double precision;--> statement-breakpoint
ALTER TABLE "property_parcels" ADD COLUMN "total_value_previous_2" double precision;