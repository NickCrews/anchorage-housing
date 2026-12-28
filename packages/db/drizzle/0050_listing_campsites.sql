CREATE TABLE "curated_listing_campsites" (
	"listing_id" bigint PRIMARY KEY NOT NULL,
	"verdict" varchar NOT NULL,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"note" varchar
);
