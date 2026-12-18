CREATE TABLE "state_voter_list_loads" (
	"scrape_date" date NOT NULL,
	"run_started_at" timestamp NOT NULL,
	"run_finished_at" timestamp,
	"source_name" varchar NOT NULL,
	"list_date" date,
	"voters_written" integer,
	"error_summary" varchar
);
--> statement-breakpoint
CREATE TABLE "state_voters" (
	"voter_id" varchar PRIMARY KEY NOT NULL,
	"un" varchar,
	"party" varchar,
	"district_precinct" varchar,
	"last_name" varchar,
	"first_name" varchar,
	"middle_name" varchar,
	"suffix_name" varchar,
	"registration_date" date,
	"original_registration_date" date,
	"district_date" date,
	"residence_address" varchar,
	"residence_city" varchar,
	"residence_zip" varchar,
	"mailing_address1" varchar,
	"mailing_address2" varchar,
	"mailing_address3" varchar,
	"mailing_city" varchar,
	"mailing_state" varchar,
	"mailing_zip" varchar,
	"mailing_country" varchar,
	"gender" varchar,
	"vote_history" "VARCHAR"[],
	"list_date" date NOT NULL
);
