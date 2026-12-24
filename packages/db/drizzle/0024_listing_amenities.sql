CREATE TABLE "airbnb_listing_amenities" (
	"listing_id" bigint NOT NULL,
	"valid_from" date NOT NULL,
	"amenities" STRUCT(id VARCHAR, code VARCHAR, title VARCHAR, available BOOLEAN)[] NOT NULL,
	CONSTRAINT "airbnb_listing_amenities_listing_id_valid_from_pk" PRIMARY KEY("listing_id","valid_from")
);
