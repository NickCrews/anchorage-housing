CREATE TABLE "derived_combined_owners" (
	"parcel_id" varchar PRIMARY KEY NOT NULL,
	"combined_owner_id" varchar NOT NULL,
	"combined_owner_name" varchar NOT NULL,
	"owner_kind" varchar NOT NULL,
	"living_units" integer NOT NULL,
	"rules" "VARCHAR"[] NOT NULL
);
