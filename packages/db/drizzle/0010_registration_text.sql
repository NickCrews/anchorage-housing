-- The listing page's "Registration Details" text, verbatim. Earlier rows keep
-- NULL: the text was not stored before.
ALTER TABLE "airbnb_listing_observations" ADD COLUMN "registration_text" varchar;
