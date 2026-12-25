CREATE TABLE "curated_dwelling_file_loads" (
	"loaded_at" timestamp NOT NULL,
	"git_commit" varchar,
	"facts" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "curated_dwellings" (
	"parcel_id" varchar NOT NULL,
	"unit" varchar,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"note" varchar
);
--> statement-breakpoint
CREATE TABLE "curated_listing_dwellings" (
	"listing_id" bigint NOT NULL,
	"parcel_id" varchar NOT NULL,
	"unit" varchar,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"note" varchar
);
--> statement-breakpoint
CREATE TABLE "curated_listing_registrations" (
	"listing_id" bigint NOT NULL,
	"registration_id" varchar NOT NULL,
	"verdict" varchar NOT NULL,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"note" varchar,
	CONSTRAINT "curated_listing_registrations_listing_id_registration_id_pk" PRIMARY KEY("listing_id","registration_id")
);
--> statement-breakpoint
CREATE TABLE "curated_registration_dwellings" (
	"registration_id" varchar PRIMARY KEY NOT NULL,
	"parcel_id" varchar NOT NULL,
	"unit" varchar,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"note" varchar
);
--> statement-breakpoint
CREATE TABLE "dwelling_links" (
	"source" varchar NOT NULL,
	"source_id" varchar NOT NULL,
	"dwelling_id" varchar NOT NULL,
	"parcel_id" varchar,
	"street" varchar,
	"unit" varchar,
	"room" varchar,
	"rule" varchar NOT NULL,
	"evidence" varchar,
	"decided_on" date,
	"decided_by" varchar,
	"note" varchar,
	CONSTRAINT "dwelling_links_source_source_id_dwelling_id_pk" PRIMARY KEY("source","source_id","dwelling_id")
);
--> statement-breakpoint
CREATE TABLE "dwelling_resolve_runs" (
	"run_started_at" timestamp NOT NULL,
	"run_finished_at" timestamp,
	"dwellings" integer,
	"links" integer,
	"error_summary" varchar
);
