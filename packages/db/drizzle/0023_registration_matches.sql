CREATE TABLE "curated_registration_matches" (
	"seq" integer PRIMARY KEY NOT NULL,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"listing_id" bigint NOT NULL,
	"registration_id" varchar NOT NULL,
	"verdict" varchar NOT NULL,
	"note" varchar
);
--> statement-breakpoint
ALTER TABLE "curated_dwelling_load_runs" ADD COLUMN "registration_matches" integer;