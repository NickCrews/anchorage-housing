CREATE TABLE "nicknames" (
	"name" varchar NOT NULL,
	"nickname" varchar NOT NULL,
	CONSTRAINT "nicknames_name_nickname_pk" PRIMARY KEY("name","nickname")
);
--> statement-breakpoint
ALTER TABLE "derived_name_links" ADD COLUMN "unlinked_people" "VARCHAR"[];