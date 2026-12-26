CREATE TABLE "curated_cohost_links" (
	"host_profile_id" bigint NOT NULL,
	"linked_id" varchar NOT NULL,
	"verdict" varchar NOT NULL,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"note" varchar,
	CONSTRAINT "curated_cohost_links_host_profile_id_linked_id_pk" PRIMARY KEY("host_profile_id","linked_id")
);
--> statement-breakpoint
ALTER TABLE "airbnb_listing_observations" ADD COLUMN "host_profile_id" bigint;--> statement-breakpoint
ALTER TABLE "airbnb_listing_observations" ADD COLUMN "cohosts" STRUCT(host_profile_id BIGINT, name VARCHAR)[];