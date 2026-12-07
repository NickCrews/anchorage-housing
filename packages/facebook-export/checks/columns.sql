-- Phase 2 of the export validator, run once every file is present: each table
-- has exactly the spec's columns, with the spec's types.

CREATE OR REPLACE TEMP TABLE bundle_columns AS
SELECT 'posts' AS table_name, column_name AS name, column_type AS type
FROM (DESCRIBE FROM read_parquet(getvariable('bundle') || '/posts.parquet'))
UNION ALL
SELECT 'groups', column_name, column_type
FROM (DESCRIBE FROM read_parquet(getvariable('bundle') || '/groups.parquet'))
UNION ALL
SELECT 'fetch_windows', column_name, column_type
FROM (DESCRIBE FROM read_parquet(getvariable('bundle') || '/fetch_windows.parquet'));

INSERT INTO validation
SELECT 'columns_and_types', 'error',
  'every table has exactly the columns spec/v1.json lists, with its types',
  count(*), (list(problem ORDER BY problem))[1:5]
FROM (
  SELECT s.table_name || '.' || s.name || ' is missing' AS problem
  FROM spec_columns s ANTI JOIN bundle_columns b USING (table_name, name)
  UNION ALL
  SELECT b.table_name || '.' || b.name || ' is not in the spec'
  FROM bundle_columns b ANTI JOIN spec_columns s USING (table_name, name)
  UNION ALL
  SELECT s.table_name || '.' || s.name || ' is ' || b.type || ', not ' || s.type
  FROM spec_columns s JOIN bundle_columns b USING (table_name, name)
  WHERE s.type <> b.type
);

-- The manifest is JSON, so its types are checked by casting each field.
INSERT INTO validation
SELECT 'manifest_fields', 'error',
  'manifest.json has spec_version, bundle_id, exported_at, scraper_name and scraper_version, each of the right type',
  count(*), (list(problem ORDER BY problem))[1:5]
FROM (
  SELECT unnest(list_filter([
    CASE WHEN try_cast(m->>'spec_version' AS INTEGER) IS NULL THEN 'spec_version is missing or not a whole number' END,
    CASE WHEN nullif(m->>'bundle_id', '') IS NULL THEN 'bundle_id is missing' END,
    CASE WHEN try_cast(m->>'exported_at' AS TIMESTAMP) IS NULL THEN 'exported_at is missing or not a timestamp' END,
    CASE WHEN nullif(m->>'scraper_name', '') IS NULL THEN 'scraper_name is missing' END,
    CASE WHEN nullif(m->>'scraper_version', '') IS NULL THEN 'scraper_version is missing' END
  ], lambda x: x IS NOT NULL)) AS problem
  FROM (SELECT json AS m FROM read_json_objects(getvariable('bundle') || '/manifest.json'))
);
