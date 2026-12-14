CREATE TABLE "curated_load_runs" (
	"loaded_at" timestamp NOT NULL,
	"git_commit" varchar,
	"parties" integer NOT NULL,
	"decisions" integer NOT NULL,
	"relations" integer NOT NULL,
	"mail_drops" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "curated_mail_drops" (
	"address_key" varchar PRIMARY KEY NOT NULL,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"note" varchar
);
--> statement-breakpoint
CREATE TABLE "curated_parties" (
	"party_id" varchar PRIMARY KEY NOT NULL,
	"kind" varchar NOT NULL,
	"name" varchar NOT NULL,
	"note" varchar
);
--> statement-breakpoint
CREATE TABLE "curated_party_decisions" (
	"seq" integer PRIMARY KEY NOT NULL,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"name_key" varchar NOT NULL,
	"address_key" varchar NOT NULL,
	"verdict" varchar NOT NULL,
	"party_id" varchar NOT NULL,
	"example_name" varchar,
	"example_address" varchar,
	"note" varchar
);
--> statement-breakpoint
CREATE TABLE "curated_party_relations" (
	"seq" integer PRIMARY KEY NOT NULL,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"party_id" varchar NOT NULL,
	"relation" varchar NOT NULL,
	"other_party_id" varchar NOT NULL,
	"verdict" varchar NOT NULL,
	"note" varchar
);
--> statement-breakpoint
CREATE TABLE "derived_address_keys" (
	"line" varchar NOT NULL,
	"zip" varchar NOT NULL,
	"pmb" varchar NOT NULL,
	"address_key" varchar NOT NULL,
	CONSTRAINT "derived_address_keys_line_zip_pmb_pk" PRIMARY KEY("line","zip","pmb")
);
--> statement-breakpoint
CREATE TABLE "derived_name_keys" (
	"name" varchar PRIMARY KEY NOT NULL,
	"name_key" varchar
);
--> statement-breakpoint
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
