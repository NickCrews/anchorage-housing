-- Phase 3 of the export validator, run once the columns and types match the
-- spec: the values. Each check counts the rows that break its rule and keeps
-- up to five of them as examples. Reads the typed views from tables.sql.

-- ---- manifest ---------------------------------------------------------------

INSERT INTO validation
SELECT 'spec_version', 'error', 'manifest.spec_version is 1, the version this validator checks',
  count(*), list(coalesce(spec_version::VARCHAR, 'NULL'))[1:5]
FROM bundle_manifest WHERE spec_version IS DISTINCT FROM 1;

-- ---- post occurrences -------------------------------------------------------

INSERT INTO validation
SELECT 'unique_occurrences', 'error', 'post_occurrence_id is unique',
  count(*), (list(post_occurrence_id ORDER BY post_occurrence_id))[1:5]
FROM (SELECT post_occurrence_id FROM bundle_post_occurrences GROUP BY 1 HAVING count(*) > 1);

INSERT INTO validation
SELECT 'surface_values', 'error', 'surface is ''group'' or ''marketplace''',
  count(*), (list(post_occurrence_id || ': ' || coalesce(surface, 'NULL') ORDER BY post_occurrence_id))[1:5]
FROM bundle_post_occurrences WHERE surface NOT IN ('group', 'marketplace');

INSERT INTO validation
SELECT 'surface_ids', 'error',
  'a group post has group_id and source_post_id and no marketplace_query; a Marketplace listing has marketplace_query and source_listing_id and no group_id',
  count(*), (list(post_occurrence_id ORDER BY post_occurrence_id))[1:5]
FROM bundle_post_occurrences
WHERE (surface = 'group' AND (group_id IS NULL OR source_post_id IS NULL OR marketplace_query IS NOT NULL))
   OR (surface = 'marketplace' AND (marketplace_query IS NULL OR source_listing_id IS NULL OR group_id IS NOT NULL));

INSERT INTO validation
SELECT 'id_digits', 'error', 'group_id, source_post_id, source_listing_id and author_id are Facebook ids: digits only',
  count(*), (list(post_occurrence_id ORDER BY post_occurrence_id))[1:5]
FROM bundle_post_occurrences
WHERE NOT regexp_full_match(coalesce(group_id, '0'), '[0-9]+')
   OR NOT regexp_full_match(coalesce(source_post_id, '0'), '[0-9]+')
   OR NOT regexp_full_match(coalesce(source_listing_id, '0'), '[0-9]+')
   OR NOT regexp_full_match(coalesce(author_id, '0'), '[0-9]+');

INSERT INTO validation
SELECT 'known_groups', 'error', 'every post''s group_id is in groups',
  count(*), (list(DISTINCT group_id))[1:5]
FROM bundle_post_occurrences p
WHERE p.group_id IS NOT NULL AND p.group_id NOT IN (SELECT group_id FROM bundle_groups);

INSERT INTO validation
SELECT 'known_windows', 'error',
  'every occurrence but a recovery row has a fetch_window_id in fetch_windows, for the same group or Marketplace query',
  count(*), (list(p.post_occurrence_id || ': ' || coalesce(p.fetch_window_id, 'NULL') ORDER BY p.post_occurrence_id))[1:5]
FROM bundle_post_occurrences p LEFT JOIN bundle_fetch_windows w USING (fetch_window_id)
WHERE p.recovers_occurrence_id IS NULL
  AND (w.fetch_window_id IS NULL
    OR p.group_id IS DISTINCT FROM w.group_id
    OR p.marketplace_query IS DISTINCT FROM w.marketplace_query);

INSERT INTO validation
SELECT 'recovery_rows', 'error',
  'a recovery row has no fetch_window_id and names another occurrence; when that occurrence is in this bundle, it is not itself a recovery row and has the same surface, group or query, and post or listing id',
  count(*), (list(r.post_occurrence_id ORDER BY r.post_occurrence_id))[1:5]
FROM bundle_post_occurrences r LEFT JOIN bundle_post_occurrences o ON o.post_occurrence_id = r.recovers_occurrence_id
WHERE r.recovers_occurrence_id IS NOT NULL
  AND (r.fetch_window_id IS NOT NULL
    OR r.recovers_occurrence_id = r.post_occurrence_id
    OR (o.post_occurrence_id IS NOT NULL AND (
         o.recovers_occurrence_id IS NOT NULL
      OR o.surface IS DISTINCT FROM r.surface
      OR o.group_id IS DISTINCT FROM r.group_id
      OR o.marketplace_query IS DISTINCT FROM r.marketplace_query
      OR o.source_post_id IS DISTINCT FROM r.source_post_id
      OR o.source_listing_id IS DISTINCT FROM r.source_listing_id)));

INSERT INTO validation
SELECT 'media_and_body_source', 'error',
  'media_type is ''text'', ''share'', ''photo'', ''video'' or ''link''; body_source is ''api'', ''browser'' or ''ocr'' and is set exactly when body is',
  count(*), (list(post_occurrence_id ORDER BY post_occurrence_id))[1:5]
FROM bundle_post_occurrences
WHERE media_type NOT IN ('text', 'share', 'photo', 'video', 'link')
   OR body_source NOT IN ('api', 'browser', 'ocr')
   OR (body IS NULL) <> (body_source IS NULL);

INSERT INTO validation
SELECT 'facebook_urls', 'error', 'url is on facebook.com and contains the post''s or listing''s id',
  count(*), (list(post_occurrence_id || ': ' || coalesce(url, 'NULL') ORDER BY post_occurrence_id))[1:5]
FROM bundle_post_occurrences
WHERE NOT regexp_matches(coalesce(url, ''), '^https://([a-z]+\.)?facebook\.com/')
   OR NOT contains(coalesce(url, ''), coalesce(source_post_id, source_listing_id, url));

INSERT INTO validation
SELECT 'plausible_dates', 'error',
  'posted_at is after Facebook launched (2004-02-04) and before fetched_at; fetched_at is before exported_at',
  count(*), (list(post_occurrence_id ORDER BY post_occurrence_id))[1:5]
FROM bundle_post_occurrences, bundle_manifest m
WHERE posted_at < TIMESTAMP '2004-02-04'
   OR posted_at > fetched_at + INTERVAL 1 DAY
   OR fetched_at > m.exported_at + INTERVAL 1 DAY;

INSERT INTO validation
SELECT 'non_negative', 'error', 'listing_price, listing_bedrooms, listing_bathrooms and listing_sqft are not negative',
  count(*), (list(post_occurrence_id ORDER BY post_occurrence_id))[1:5]
FROM bundle_post_occurrences
WHERE listing_price < 0 OR listing_bedrooms < 0 OR listing_bathrooms < 0 OR listing_sqft < 0;

-- The examples count the empty occurrences by media_type, so shares, photo
-- posts and deleted posts can be told apart.
INSERT INTO validation
SELECT 'content_present', 'warn',
  'an occurrence has a title, a body or a photo, or a recovery row in this bundle supplies its text',
  coalesce(sum(n), 0), (list(media_type || ': ' || n ORDER BY n DESC, media_type))[1:5]
FROM (
  SELECT coalesce(p.media_type, 'NULL') AS media_type, count(*) AS n
  FROM bundle_post_occurrences p
  WHERE nullif(trim(coalesce(p.title, '')), '') IS NULL
    AND nullif(trim(coalesce(p.body, '')), '') IS NULL
    AND coalesce(len(p.photo_urls), 0) = 0
    AND NOT EXISTS (SELECT 1 FROM bundle_post_occurrences r WHERE r.recovers_occurrence_id = p.post_occurrence_id)
  GROUP BY 1
);

INSERT INTO validation
SELECT 'posted_at_resolved', 'warn', 'posted_at is set when posted_at_text is',
  count(*), (list(post_occurrence_id || ': ' || posted_at_text ORDER BY post_occurrence_id))[1:5]
FROM bundle_post_occurrences WHERE posted_at IS NULL AND posted_at_text IS NOT NULL;

INSERT INTO validation
SELECT 'repeated_in_fetch', 'warn',
  'a post or listing appears once per fetch time; repeats suggest a paging bug',
  count(*), (list(id ORDER BY id))[1:5]
FROM (
  SELECT coalesce(source_post_id, source_listing_id) AS id
  FROM bundle_post_occurrences
  WHERE recovers_occurrence_id IS NULL
  GROUP BY surface, coalesce(group_id, marketplace_query), coalesce(source_post_id, source_listing_id), fetched_at
  HAVING count(*) > 1
);

INSERT INTO validation
SELECT 'covered_by_window', 'warn',
  'each post''s posted_at falls in its fetch window',
  count(*), (list(p.post_occurrence_id ORDER BY p.post_occurrence_id))[1:5]
FROM bundle_post_occurrences p JOIN bundle_fetch_windows w USING (fetch_window_id)
WHERE p.posted_at NOT BETWEEN w.window_start AND w.window_end;

-- ---- groups -------------------------------------------------------------------

INSERT INTO validation
SELECT 'unique_groups', 'error', 'group_id is unique',
  count(*), (list(group_id ORDER BY group_id))[1:5]
FROM (SELECT group_id FROM bundle_groups GROUP BY group_id HAVING count(*) > 1);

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
SELECT 'unique_windows', 'error', 'fetch_window_id is unique',
  count(*), (list(fetch_window_id ORDER BY fetch_window_id))[1:5]
FROM (SELECT fetch_window_id FROM bundle_fetch_windows GROUP BY fetch_window_id HAVING count(*) > 1);

INSERT INTO validation
SELECT 'windows_valid', 'error',
  'each window names exactly one group or query, has a keyword only for a group, starts before it ends, has a stop_reason from the list and a known group, and keeps no more occurrences than it returned posts',
  count(*), (list(fetch_window_id ORDER BY fetch_window_id))[1:5]
FROM bundle_fetch_windows
WHERE (group_id IS NULL) = (marketplace_query IS NULL)
   OR (keyword IS NOT NULL AND group_id IS NULL)
   OR window_start > window_end
   OR stop_reason NOT IN ('complete', 'page_cap', 'result_cap', 'rate_limited', 'error', 'unknown')
   OR (group_id IS NOT NULL AND group_id NOT IN (SELECT group_id FROM bundle_groups))
   OR pages_fetched < 0 OR posts_returned < 0 OR occurrences_kept < 0
   OR occurrences_kept > posts_returned;

INSERT INTO validation
SELECT 'occurrences_kept_match', 'warn',
  'a window''s occurrences_kept equals the rows in post_occurrences.csv attributed to it',
  count(*), (list(w.fetch_window_id || ': ' || w.occurrences_kept || ' kept, ' || coalesce(p.n, 0) || ' sent' ORDER BY w.fetch_window_id))[1:5]
FROM bundle_fetch_windows w
LEFT JOIN (SELECT fetch_window_id, count(*) AS n FROM bundle_post_occurrences GROUP BY 1) p USING (fetch_window_id)
WHERE w.occurrences_kept IS DISTINCT FROM coalesce(p.n, 0) AND w.occurrences_kept IS NOT NULL;

INSERT INTO validation
SELECT 'every_group_fetched', 'warn', 'every group has at least one fetch window',
  count(*), (list(group_id ORDER BY group_id))[1:5]
FROM bundle_groups g
WHERE NOT EXISTS (SELECT 1 FROM bundle_fetch_windows w WHERE w.group_id = g.group_id);

INSERT INTO validation
SELECT 'windows_complete', 'warn',
  'every fetch window read every post in it, or every post matching its keyword (stop_reason ''complete'')',
  count(*), (list(fetch_window_id || ': ' || stop_reason ORDER BY fetch_window_id))[1:5]
FROM bundle_fetch_windows WHERE stop_reason <> 'complete';
