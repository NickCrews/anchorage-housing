-- A listing of several dwellings has a placement in each, like any other
-- record, so `relation` ('is' or 'covers') goes: `dwelling_members` counts how
-- many dwellings a record is in. The rule takes its place in the primary key.
--
-- DuckDB cannot change a primary key, so the table is made again from a copy.
-- Placements that differed only in `relation` become one, open if any was.
CREATE TEMP TABLE "dwelling_assignments_copy" AS
SELECT * EXCLUDE ("relation") FROM "dwelling_assignments"
QUALIFY row_number() OVER (
  PARTITION BY "source", "source_id", "dwelling_id", "rule", "assigned_on"
  ORDER BY "ended_on" DESC NULLS FIRST, "relation"
) = 1;--> statement-breakpoint
DROP TABLE "dwelling_assignments";--> statement-breakpoint
CREATE TABLE "dwelling_assignments" (
	"assigned_on" date NOT NULL,
	"source" varchar NOT NULL,
	"source_id" varchar NOT NULL,
	"dwelling_id" varchar NOT NULL,
	"room" varchar,
	"rule" varchar NOT NULL,
	"evidence" varchar,
	"ended_on" date,
	CONSTRAINT "dwelling_assignments_source_source_id_dwelling_id_rule_assigned_on_pk" PRIMARY KEY("source","source_id","dwelling_id","rule","assigned_on")
);--> statement-breakpoint
INSERT INTO "dwelling_assignments" SELECT * FROM "dwelling_assignments_copy";--> statement-breakpoint
DROP TABLE "dwelling_assignments_copy";--> statement-breakpoint
UPDATE "curated_dwelling_decisions" SET "verdict" = 'is' WHERE "verdict" = 'covers';
