CREATE TABLE "curated_entities" (
	"entity_id" varchar PRIMARY KEY NOT NULL,
	"kind" varchar NOT NULL,
	"name" varchar NOT NULL,
	"note" varchar
);
--> statement-breakpoint
CREATE TABLE "curated_entity_decisions" (
	"seq" integer PRIMARY KEY NOT NULL,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"name_key" varchar NOT NULL,
	"address_key" varchar NOT NULL,
	"verdict" varchar NOT NULL,
	"entity_id" varchar NOT NULL,
	"example_name" varchar,
	"example_address" varchar,
	"note" varchar
);
--> statement-breakpoint
CREATE TABLE "curated_entity_relations" (
	"seq" integer PRIMARY KEY NOT NULL,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"entity_id" varchar NOT NULL,
	"relation" varchar NOT NULL,
	"other_entity_id" varchar NOT NULL,
	"verdict" varchar NOT NULL,
	"note" varchar
);
--> statement-breakpoint
CREATE TABLE "curated_load_runs" (
	"loaded_at" timestamp NOT NULL,
	"git_commit" varchar,
	"entities" integer NOT NULL,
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
