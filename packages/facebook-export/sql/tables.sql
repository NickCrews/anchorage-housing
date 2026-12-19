-- Each table of a bundle with its spec types, for a bundle whose columns
-- phase passed. Reads macros from read.sql.

CREATE OR REPLACE TEMP VIEW bundle_post_occurrences AS
SELECT
  post_occurrence_id, recovers_occurrence_id, fetch_window_id, surface, group_id, marketplace_query,
  facebook_id, url, media_type, utc(posted_at) AS posted_at, utc(fetched_at) AS fetched_at,
  author_id, author_name, title, body, body_source, price_text, location_text, listing_address,
  CAST(listing_bedrooms AS DOUBLE) AS listing_bedrooms,
  CAST(listing_bathrooms AS DOUBLE) AS listing_bathrooms,
  CAST(listing_sqft AS DOUBLE) AS listing_sqft,
  CAST(photo_count AS INTEGER) AS photo_count,
  CAST(json_extract_string(photo_urls, '$[*]') AS VARCHAR[]) AS photo_urls
FROM bundle_csv('post_occurrences');

CREATE OR REPLACE TEMP VIEW bundle_groups AS
SELECT group_id, name, CAST(member_count AS INTEGER) AS member_count, place_hint
FROM bundle_csv('groups');

CREATE OR REPLACE TEMP VIEW bundle_fetch_windows AS
SELECT
  fetch_window_id, group_id, marketplace_query, keyword,
  utc(window_start) AS window_start, utc(window_end) AS window_end,
  CAST(posts_returned AS INTEGER) AS posts_returned,
  CAST(occurrences_kept AS INTEGER) AS occurrences_kept,
  stop_reason
FROM bundle_csv('fetch_windows');

CREATE OR REPLACE TEMP TABLE bundle_manifest AS
SELECT
  try_cast(json->>'spec_version' AS INTEGER) AS spec_version,
  json->>'bundle_id' AS bundle_id,
  try_cast(rtrim(json->>'exported_at', 'Z') AS TIMESTAMP) AS exported_at,
  json->>'scraper_name' AS scraper_name,
  json->>'scraper_version' AS scraper_version,
  json->>'notes' AS notes
FROM read_json_objects(getvariable('bundle') || '/manifest.json');
