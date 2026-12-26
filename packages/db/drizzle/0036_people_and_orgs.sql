CREATE TABLE "curated_former_ids" (
	"former_id" varchar PRIMARY KEY NOT NULL,
	"linked_id" varchar NOT NULL
);
--> statement-breakpoint
CREATE TABLE "curated_host_links" (
	"host_id" bigint NOT NULL,
	"linked_id" varchar NOT NULL,
	"verdict" varchar NOT NULL,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"note" varchar,
	CONSTRAINT "curated_host_links_host_id_linked_id_pk" PRIMARY KEY("host_id","linked_id")
);
--> statement-breakpoint
CREATE TABLE "curated_ignored_names" (
	"name_key" varchar PRIMARY KEY NOT NULL,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"note" varchar
);
--> statement-breakpoint
CREATE TABLE "curated_name_links" (
	"name_key" varchar NOT NULL,
	"address_key" varchar NOT NULL,
	"linked_id" varchar NOT NULL,
	"verdict" varchar NOT NULL,
	"example_name" varchar,
	"example_address" varchar,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"note" varchar,
	CONSTRAINT "curated_name_links_name_key_address_key_linked_id_pk" PRIMARY KEY("name_key","address_key","linked_id")
);
--> statement-breakpoint
CREATE TABLE "curated_name_load_runs" (
	"loaded_at" timestamp NOT NULL,
	"git_commit" varchar,
	"facts" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "curated_org_relations" (
	"linked_id" varchar NOT NULL,
	"relation" varchar NOT NULL,
	"org_id" varchar NOT NULL,
	"verdict" varchar NOT NULL,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"note" varchar,
	CONSTRAINT "curated_org_relations_linked_id_relation_org_id_pk" PRIMARY KEY("linked_id","relation","org_id")
);
--> statement-breakpoint
CREATE TABLE "curated_orgs" (
	"org_id" varchar PRIMARY KEY NOT NULL,
	"kind" varchar,
	"name" varchar,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"note" varchar
);
--> statement-breakpoint
CREATE TABLE "curated_people" (
	"person_id" varchar PRIMARY KEY NOT NULL,
	"name" varchar,
	"decided_on" date NOT NULL,
	"decided_by" varchar NOT NULL,
	"note" varchar
);
