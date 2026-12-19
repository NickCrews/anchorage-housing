CREATE TABLE "curated_dwelling_corrections" (
	"seq" integer PRIMARY KEY NOT NULL,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"dwelling_id" varchar NOT NULL,
	"field" varchar NOT NULL,
	"value" varchar,
	"note" varchar
);
--> statement-breakpoint
CREATE TABLE "curated_dwelling_decisions" (
	"seq" integer PRIMARY KEY NOT NULL,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"source" varchar NOT NULL,
	"source_id" varchar NOT NULL,
	"verdict" varchar NOT NULL,
	"dwelling_id" varchar NOT NULL,
	"room" varchar,
	"note" varchar
);
--> statement-breakpoint
CREATE TABLE "curated_dwelling_load_runs" (
	"loaded_at" timestamp NOT NULL,
	"git_commit" varchar,
	"dwellings" integer NOT NULL,
	"decisions" integer NOT NULL,
	"corrections" integer NOT NULL,
	"merges" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "curated_dwelling_merges" (
	"seq" integer PRIMARY KEY NOT NULL,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"dwelling_id" varchar NOT NULL,
	"merged_into" varchar NOT NULL,
	"note" varchar
);
--> statement-breakpoint
CREATE TABLE "curated_dwellings" (
	"dwelling_id" varchar PRIMARY KEY NOT NULL,
	"created_on" date NOT NULL,
	"created_by" varchar NOT NULL,
	"street" varchar,
	"unit" varchar,
	"parcel_id" varchar,
	"note" varchar
);
--> statement-breakpoint
CREATE TABLE "dwelling_assign_runs" (
	"assigned_on" date NOT NULL,
	"run_started_at" timestamp NOT NULL,
	"run_finished_at" timestamp,
	"minted" integer,
	"assigned" integer,
	"ended" integer,
	"error_summary" varchar
);
--> statement-breakpoint
CREATE TABLE "dwelling_assignments" (
	"assigned_on" date NOT NULL,
	"source" varchar NOT NULL,
	"source_id" varchar NOT NULL,
	"dwelling_id" varchar NOT NULL,
	"relation" varchar NOT NULL,
	"room" varchar,
	"rule" varchar NOT NULL,
	"evidence" varchar,
	"ended_on" date,
	CONSTRAINT "dwelling_assignments_source_source_id_dwelling_id_relation_assigned_on_pk" PRIMARY KEY("source","source_id","dwelling_id","relation","assigned_on")
);
--> statement-breakpoint
CREATE TABLE "dwelling_ids" (
	"dwelling_id" varchar PRIMARY KEY NOT NULL,
	"minted_on" date NOT NULL,
	"minted_by" varchar NOT NULL,
	"street" varchar,
	"unit" varchar,
	"parcel_id" varchar
);
--> statement-breakpoint
ALTER TABLE "property_parcels" ADD COLUMN "community_council" varchar;