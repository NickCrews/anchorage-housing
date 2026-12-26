-- A name can link to several people, so the primary key gains linked_id.
-- DuckDB cannot change a primary key, so the table is made again with its rows.
CREATE TEMP TABLE kept_name_links AS SELECT * FROM derived_name_links;--> statement-breakpoint
DROP TABLE derived_name_links;--> statement-breakpoint
CREATE TABLE "derived_name_links" (
	"name_key" varchar NOT NULL,
	"address_key" varchar NOT NULL,
	"linked_id" varchar NOT NULL,
	"rule" varchar NOT NULL,
	CONSTRAINT "derived_name_links_name_key_address_key_linked_id_pk" PRIMARY KEY("name_key","address_key","linked_id")
);
--> statement-breakpoint
INSERT INTO derived_name_links SELECT * FROM kept_name_links;--> statement-breakpoint
DROP TABLE kept_name_links;
