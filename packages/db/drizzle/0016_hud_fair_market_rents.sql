CREATE TABLE "hud_fair_market_rents" (
	"fiscal_year" integer NOT NULL,
	"county_fips" varchar NOT NULL,
	"county_name" varchar NOT NULL,
	"fmr_area_code" varchar NOT NULL,
	"fmr_area_name" varchar NOT NULL,
	"bedrooms" integer NOT NULL,
	"fair_market_rent" integer NOT NULL,
	"scrape_date" date NOT NULL,
	CONSTRAINT "hud_fair_market_rents_fiscal_year_county_fips_bedrooms_pk" PRIMARY KEY("fiscal_year","county_fips","bedrooms")
);
--> statement-breakpoint
CREATE TABLE "hud_scrape_runs" (
	"scrape_date" date NOT NULL,
	"run_started_at" timestamp NOT NULL,
	"run_finished_at" timestamp,
	"source" varchar NOT NULL,
	"rows_written" integer,
	"error_summary" varchar
);
