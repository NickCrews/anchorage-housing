CREATE TABLE "derived_name_links" (
	"name_key" varchar NOT NULL,
	"address_key" varchar NOT NULL,
	"linked_id" varchar NOT NULL,
	"rule" varchar NOT NULL,
	CONSTRAINT "derived_name_links_name_key_address_key_pk" PRIMARY KEY("name_key","address_key")
);
