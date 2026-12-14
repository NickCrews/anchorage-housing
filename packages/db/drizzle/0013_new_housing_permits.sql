CREATE TABLE "muni_permit_new_housing" (
	"permit_id" varchar NOT NULL,
	"permit_name" varchar,
	"application_type" varchar,
	"work_type" varchar,
	"sub_work_type" varchar,
	"status" varchar,
	"processed_date" date,
	"issue_date" date,
	"dwelling_units" integer,
	"proposed_use" varchar,
	"existing_use" varchar,
	"town_house" varchar,
	"valid_from" date NOT NULL,
	"valid_to" date,
	CONSTRAINT "muni_permit_new_housing_permit_id_valid_from_pk" PRIMARY KEY("permit_id","valid_from")
);
--> statement-breakpoint
CREATE TABLE "muni_permit_new_housing_scrape_runs" (
	"scrape_date" date NOT NULL,
	"run_started_at" timestamp NOT NULL,
	"run_finished_at" timestamp,
	"model_refreshed_at" timestamp,
	"permits_read" integer,
	"permits_new" integer,
	"permits_changed" integer,
	"permits_removed" integer,
	"error_summary" varchar
);
