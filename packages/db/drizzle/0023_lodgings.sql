CREATE TABLE "curated_lodging_decisions" (
	"seq" integer PRIMARY KEY NOT NULL,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"source" varchar NOT NULL,
	"source_id" varchar NOT NULL,
	"verdict" varchar NOT NULL,
	"lodging_id" varchar,
	"note" varchar
);
--> statement-breakpoint
CREATE TABLE "curated_lodgings" (
	"lodging_id" varchar PRIMARY KEY NOT NULL,
	"name" varchar NOT NULL,
	"lodging_kind" varchar NOT NULL,
	"parcel_id" varchar NOT NULL,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"evidence" varchar NOT NULL
);
