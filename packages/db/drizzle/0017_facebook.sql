CREATE TABLE "facebook_fetch_windows" (
	"fetch_window_id" varchar PRIMARY KEY NOT NULL,
	"group_id" varchar,
	"marketplace_query" varchar,
	"keyword" varchar,
	"window_start" timestamp NOT NULL,
	"window_end" timestamp NOT NULL,
	"pages_fetched" integer,
	"posts_returned" integer,
	"occurrences_kept" integer,
	"stop_reason" varchar NOT NULL,
	"bundle_id" varchar NOT NULL
);
--> statement-breakpoint
CREATE TABLE "facebook_groups" (
	"group_id" varchar PRIMARY KEY NOT NULL,
	"name" varchar,
	"url" varchar,
	"visibility" varchar,
	"member_count" integer,
	"place_hint" varchar,
	"checked_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "facebook_import_runs" (
	"import_date" date NOT NULL,
	"run_started_at" timestamp NOT NULL,
	"run_finished_at" timestamp,
	"bundle_ids" varchar,
	"parser" varchar,
	"post_occurrences_written" integer,
	"offers_written" integer,
	"texts_parsed" integer,
	"texts_from_cache" integer,
	"addresses_geocoded" integer,
	"error_summary" varchar
);
--> statement-breakpoint
CREATE TABLE "facebook_offer_excerpts" (
	"post_occurrence_id" varchar NOT NULL,
	"offer_index" integer NOT NULL,
	"field" varchar NOT NULL,
	"excerpt" varchar NOT NULL,
	CONSTRAINT "facebook_offer_excerpts_post_occurrence_id_offer_index_field_pk" PRIMARY KEY("post_occurrence_id","offer_index","field")
);
--> statement-breakpoint
CREATE TABLE "facebook_offer_prices" (
	"post_occurrence_id" varchar NOT NULL,
	"offer_index" integer NOT NULL,
	"price_index" integer NOT NULL,
	"amount" double precision NOT NULL,
	"role" varchar NOT NULL,
	"period" varchar,
	CONSTRAINT "facebook_offer_prices_post_occurrence_id_offer_index_price_index_pk" PRIMARY KEY("post_occurrence_id","offer_index","price_index")
);
--> statement-breakpoint
CREATE TABLE "facebook_offers" (
	"post_occurrence_id" varchar NOT NULL,
	"offer_index" integer NOT NULL,
	"offer_kind" varchar NOT NULL,
	"offer_kind_confidence" double precision,
	"building_kind" varchar,
	"building_kind_confidence" double precision,
	"bedrooms" double precision,
	"bedrooms_confidence" double precision,
	"bathrooms" double precision,
	"bathrooms_confidence" double precision,
	"sqft" double precision,
	"sqft_confidence" double precision,
	"address" varchar,
	"address_confidence" double precision,
	"place_hint" varchar,
	"furnished" boolean,
	"utilities_included" boolean,
	CONSTRAINT "facebook_offers_post_occurrence_id_offer_index_pk" PRIMARY KEY("post_occurrence_id","offer_index")
);
--> statement-breakpoint
CREATE TABLE "facebook_post_classifications" (
	"post_occurrence_id" varchar NOT NULL,
	"question" varchar NOT NULL,
	"option" varchar NOT NULL,
	"probability" double precision NOT NULL,
	CONSTRAINT "facebook_post_classifications_post_occurrence_id_question_option_pk" PRIMARY KEY("post_occurrence_id","question","option")
);
--> statement-breakpoint
CREATE TABLE "facebook_post_occurrences" (
	"post_occurrence_id" varchar PRIMARY KEY NOT NULL,
	"fetch_window_id" varchar NOT NULL,
	"surface" varchar NOT NULL,
	"group_id" varchar,
	"marketplace_query" varchar,
	"source_post_id" varchar,
	"source_listing_id" varchar,
	"url" varchar NOT NULL,
	"media_type" varchar,
	"posted_at" timestamp,
	"fetched_at" timestamp NOT NULL,
	"author_key" varchar,
	"text_key" varchar,
	"normalized_text_key" varchar,
	"text_length" integer,
	"body_source" varchar,
	"recovered_by" varchar,
	"photo_count" integer,
	"housing_probability" double precision,
	"parser" varchar,
	"bundle_id" varchar NOT NULL
);
