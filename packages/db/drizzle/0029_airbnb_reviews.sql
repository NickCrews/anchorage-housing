CREATE TABLE "airbnb_review_reads" (
	"listing_id" bigint NOT NULL,
	"scrape_date" date NOT NULL,
	"review_count" integer NOT NULL,
	CONSTRAINT "airbnb_review_reads_listing_id_scrape_date_pk" PRIMARY KEY("listing_id","scrape_date")
);
--> statement-breakpoint
CREATE TABLE "airbnb_reviews" (
	"review_id" bigint PRIMARY KEY NOT NULL,
	"listing_id" bigint NOT NULL,
	"created_at" timestamp NOT NULL,
	"stay_length" varchar
);
--> statement-breakpoint
ALTER TABLE "airbnb_scrape_runs" ADD COLUMN "review_fetch_attempted" integer;--> statement-breakpoint
ALTER TABLE "airbnb_scrape_runs" ADD COLUMN "review_fetch_failed" integer;