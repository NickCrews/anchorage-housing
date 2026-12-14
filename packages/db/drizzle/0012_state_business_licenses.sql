CREATE TABLE "state_business_license_scrape_runs" (
	"scrape_date" date NOT NULL,
	"run_started_at" timestamp NOT NULL,
	"run_finished_at" timestamp,
	"licenses_written" integer,
	"error_summary" varchar
);
--> statement-breakpoint
CREATE TABLE "state_business_licenses" (
	"license_number" varchar PRIMARY KEY NOT NULL,
	"owners" varchar,
	"business_name" varchar,
	"status" varchar,
	"issue_date" date,
	"renew_date" date,
	"expire_date" date,
	"physical_line1" varchar,
	"physical_line2" varchar,
	"physical_city" varchar,
	"physical_state" varchar,
	"physical_zip" varchar,
	"physical_country" varchar,
	"mailing_line1" varchar,
	"mailing_line2" varchar,
	"mailing_city" varchar,
	"mailing_state" varchar,
	"mailing_zip" varchar,
	"mailing_country" varchar,
	"community_name" varchar,
	"lat" double precision,
	"lng" double precision,
	"scrape_date" date NOT NULL
);
