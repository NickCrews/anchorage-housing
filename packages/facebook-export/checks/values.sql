-- Phase 3 of the export validator, run once the columns match the spec: the
-- values. Each check counts the rows that break its rule and keeps up to five
-- of them as examples.

CREATE OR REPLACE TEMP VIEW bundle_posts AS
SELECT * FROM read_parquet(getvariable('bundle') || '/posts.parquet');
CREATE OR REPLACE TEMP VIEW bundle_groups AS
SELECT * FROM read_parquet(getvariable('bundle') || '/groups.parquet');
CREATE OR REPLACE TEMP VIEW bundle_fetch_windows AS
SELECT * FROM read_parquet(getvariable('bundle') || '/fetch_windows.parquet');
CREATE OR REPLACE TEMP TABLE bundle_manifest AS
SELECT
  try_cast(json->>'spec_version' AS INTEGER) AS spec_version,
  try_cast(json->>'exported_at' AS TIMESTAMP) AS exported_at
FROM read_json_objects(getvariable('bundle') || '/manifest.json');

-- ---- manifest ---------------------------------------------------------------

INSERT INTO validation
SELECT 'spec_version', 'error', 'manifest.spec_version is 1, the version this validator checks',
  count(*), list(coalesce(spec_version::VARCHAR, 'NULL'))[1:5]
FROM bundle_manifest WHERE spec_version IS DISTINCT FROM 1;

-- ---- posts --------------------------------------------------------------------

INSERT INTO validation
SELECT 'unique_occurrences', 'error', 'post_occurrence_id is unique',
  count(*), (list(post_occurrence_id ORDER BY post_occurrence_id))[1:5]
FROM (SELECT post_occurrence_id FROM bundle_posts GROUP BY 1 HAVING count(*) > 1);

INSERT INTO validation
SELECT 'posts_required', 'error', 'post_occurrence_id, surface, url and fetched_at are never NULL',
  count(*), (list(coalesce(post_occurrence_id, '(no id)') ORDER BY post_occurrence_id))[1:5]
FROM bundle_posts
WHERE post_occurrence_id IS NULL OR surface IS NULL OR url IS NULL OR fetched_at IS NULL;

INSERT INTO validation
SELECT 'surface_values', 'error', 'surface is ''group'' or ''marketplace''',
  count(*), (list(post_occurrence_id || ': ' || coalesce(surface, 'NULL') ORDER BY post_occurrence_id))[1:5]
FROM bundle_posts WHERE surface NOT IN ('group', 'marketplace');

INSERT INTO validation
SELECT 'surface_ids', 'error',
  'a group post has group_id and source_post_id and no marketplace_query; a Marketplace listing has marketplace_query and source_listing_id and no group_id',
  count(*), (list(post_occurrence_id ORDER BY post_occurrence_id))[1:5]
FROM bundle_posts
WHERE (surface = 'group' AND (group_id IS NULL OR source_post_id IS NULL OR marketplace_query IS NOT NULL))
   OR (surface = 'marketplace' AND (marketplace_query IS NULL OR source_listing_id IS NULL OR group_id IS NOT NULL));

INSERT INTO validation
SELECT 'id_digits', 'error', 'group_id, source_post_id, source_listing_id and author_id are Facebook ids: digits only',
  count(*), (list(post_occurrence_id ORDER BY post_occurrence_id))[1:5]
FROM bundle_posts
WHERE NOT regexp_full_match(coalesce(group_id, '0'), '[0-9]+')
   OR NOT regexp_full_match(coalesce(source_post_id, '0'), '[0-9]+')
   OR NOT regexp_full_match(coalesce(source_listing_id, '0'), '[0-9]+')
   OR NOT regexp_full_match(coalesce(author_id, '0'), '[0-9]+');

INSERT INTO validation
SELECT 'known_groups', 'error', 'every post''s group_id is in groups',
  count(*), (list(DISTINCT group_id))[1:5]
FROM bundle_posts p
WHERE p.group_id IS NOT NULL AND p.group_id NOT IN (SELECT group_id FROM bundle_groups);

INSERT INTO validation
SELECT 'facebook_urls', 'error', 'url is on facebook.com and contains the post''s or listing''s id',
  count(*), (list(post_occurrence_id || ': ' || coalesce(url, 'NULL') ORDER BY post_occurrence_id))[1:5]
FROM bundle_posts
WHERE NOT regexp_matches(coalesce(url, ''), '^https://([a-z]+\.)?facebook\.com/')
   OR NOT contains(coalesce(url, ''), coalesce(source_post_id, source_listing_id, url));

INSERT INTO validation
SELECT 'plausible_dates', 'error',
  'posted_at is after Facebook launched (2004-02-04) and before fetched_at; fetched_at is before exported_at',
  count(*), (list(post_occurrence_id ORDER BY post_occurrence_id))[1:5]
FROM bundle_posts, bundle_manifest m
WHERE posted_at < TIMESTAMP '2004-02-04'
   OR posted_at > fetched_at + INTERVAL 1 DAY
   OR fetched_at > m.exported_at + INTERVAL 1 DAY;

INSERT INTO validation
SELECT 'non_negative', 'error', 'listing_price, listing_bedrooms, listing_bathrooms and listing_sqft are not negative',
  count(*), (list(post_occurrence_id ORDER BY post_occurrence_id))[1:5]
FROM bundle_posts
WHERE listing_price < 0 OR listing_bedrooms < 0 OR listing_bathrooms < 0 OR listing_sqft < 0;

INSERT INTO validation
SELECT 'content_present', 'warn', 'a post has a title, a body or a photo',
  count(*), (list(post_occurrence_id ORDER BY post_occurrence_id))[1:5]
FROM bundle_posts
WHERE nullif(trim(coalesce(title, '')), '') IS NULL
  AND nullif(trim(coalesce(body, '')), '') IS NULL
  AND coalesce(len(photo_urls), 0) = 0;

INSERT INTO validation
SELECT 'posted_at_resolved', 'warn', 'posted_at is set when posted_at_text is',
  count(*), (list(post_occurrence_id || ': ' || posted_at_text ORDER BY post_occurrence_id))[1:5]
FROM bundle_posts WHERE posted_at IS NULL AND posted_at_text IS NOT NULL;

INSERT INTO validation
SELECT 'repeated_in_fetch', 'warn',
  'a post or listing appears once per fetch time; repeats suggest a paging bug',
  count(*), (list(id ORDER BY id))[1:5]
FROM (
  SELECT coalesce(source_post_id, source_listing_id) AS id
  FROM bundle_posts
  GROUP BY surface, coalesce(group_id, marketplace_query), coalesce(source_post_id, source_listing_id), fetched_at
  HAVING count(*) > 1
);

INSERT INTO validation
SELECT 'covered_by_window', 'warn',
  'each post''s posted_at falls in a fetch window for its group or Marketplace query',
  count(*), (list(post_occurrence_id ORDER BY post_occurrence_id))[1:5]
FROM bundle_posts p
WHERE p.posted_at IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM bundle_fetch_windows w
    WHERE (w.group_id = p.group_id OR w.marketplace_query = p.marketplace_query)
      AND p.posted_at BETWEEN w.window_start AND w.window_end
  );

-- ---- groups -------------------------------------------------------------------

INSERT INTO validation
SELECT 'groups_required', 'error', 'group_id, name and url are never NULL, and group_id is unique',
  count(*), (list(coalesce(group_id, '(no id)') ORDER BY group_id))[1:5]
FROM (
  SELECT group_id FROM bundle_groups WHERE group_id IS NULL OR name IS NULL OR url IS NULL
  UNION ALL
  SELECT group_id FROM bundle_groups GROUP BY group_id HAVING count(*) > 1
);

INSERT INTO validation
SELECT 'groups_values', 'error',
  'group_id is digits, url is facebook.com/groups/<group_id>, visibility is ''public'' or ''private'', member_count is not negative',
  count(*), (list(group_id ORDER BY group_id))[1:5]
FROM bundle_groups
WHERE NOT regexp_full_match(coalesce(group_id, ''), '[0-9]+')
   OR NOT regexp_matches(coalesce(url, ''), '^https://([a-z]+\.)?facebook\.com/groups/' || coalesce(group_id, '') || '/?$')
   OR visibility NOT IN ('public', 'private')
   OR member_count < 0;

-- ---- fetch windows ----------------------------------------------------------

INSERT INTO validation
SELECT 'windows_valid', 'error',
  'each window names exactly one group or query, starts before it ends, has a stop_reason from the list, and a known group',
  count(*), (list(coalesce(group_id, marketplace_query, '(neither)') || ' ' || coalesce(window_start::VARCHAR, 'NULL')))[1:5]
FROM bundle_fetch_windows
WHERE (group_id IS NULL) = (marketplace_query IS NULL)
   OR window_start IS NULL OR window_end IS NULL OR window_start > window_end
   OR stop_reason IS NULL
   OR stop_reason NOT IN ('complete', 'page_cap', 'result_cap', 'rate_limited', 'error', 'unknown')
   OR (group_id IS NOT NULL AND group_id NOT IN (SELECT group_id FROM bundle_groups))
   OR pages_fetched < 0 OR posts_returned < 0;

INSERT INTO validation
SELECT 'every_group_fetched', 'warn', 'every group has at least one fetch window',
  count(*), (list(group_id ORDER BY group_id))[1:5]
FROM bundle_groups g
WHERE NOT EXISTS (SELECT 1 FROM bundle_fetch_windows w WHERE w.group_id = g.group_id);

INSERT INTO validation
SELECT 'windows_complete', 'warn', 'every fetch window read every post in it (stop_reason ''complete'')',
  count(*), (list(coalesce(group_id, marketplace_query) || ': ' || stop_reason ORDER BY group_id, marketplace_query))[1:5]
FROM bundle_fetch_windows WHERE stop_reason <> 'complete';
