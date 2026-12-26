CREATE TABLE "linkage_history" (
	"day" date NOT NULL,
	"link" varchar NOT NULL,
	"scope" varchar NOT NULL,
	"reviewed" integer NOT NULL,
	"by_rule" integer NOT NULL,
	"conflict" integer NOT NULL,
	"unlinked" integer NOT NULL,
	"not_applicable" integer NOT NULL,
	CONSTRAINT "linkage_history_day_link_scope_pk" PRIMARY KEY("day","link","scope")
);
