CREATE TABLE "muni_permit_reports" (
	"report_url" varchar PRIMARY KEY NOT NULL,
	"scrape_date" date NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"total_records" integer NOT NULL,
	"total_valuation" double precision NOT NULL
);
--> statement-breakpoint
CREATE TABLE "muni_permit_scrape_runs" (
	"scrape_date" date NOT NULL,
	"run_started_at" timestamp NOT NULL,
	"run_finished_at" timestamp,
	"reports_listed" integer,
	"reports_stored" integer,
	"reports_failed" integer,
	"permits_written" integer,
	"error_summary" varchar
);
--> statement-breakpoint
CREATE TABLE "muni_permits" (
	"period_start" date NOT NULL,
	"line" integer NOT NULL,
	"permit_id" varchar NOT NULL,
	"application" varchar NOT NULL,
	"work_type" varchar,
	"issued_to" varchar,
	"address" varchar,
	"parcel_id" varchar,
	"units" integer,
	"legal" varchar,
	"valuation" double precision,
	"report_url" varchar NOT NULL,
	CONSTRAINT "muni_permits_period_start_line_pk" PRIMARY KEY("period_start","line")
);
