-- Phase 2 of the export validator, run once every file is present: each CSV
-- reads, has exactly the spec's columns, and each value is written as its
-- column's type, with a value wherever the spec requires one.
--
-- Reads macros from read.sql.

CREATE OR REPLACE TEMP TABLE text_post_occurrences AS
SELECT row_number() OVER () AS row_number, * FROM bundle_csv('post_occurrences');
CREATE OR REPLACE TEMP TABLE text_groups AS
SELECT row_number() OVER () AS row_number, * FROM bundle_csv('groups');
CREATE OR REPLACE TEMP TABLE text_fetch_windows AS
SELECT row_number() OVER () AS row_number, * FROM bundle_csv('fetch_windows');

-- One row per field: table, row number, column name and the text written.
CREATE OR REPLACE TEMP TABLE bundle_text AS
SELECT 'post_occurrences' AS table_name, row_number, name, value
FROM text_post_occurrences UNPIVOT INCLUDE NULLS (value FOR name IN (COLUMNS(* EXCLUDE (row_number))))
UNION ALL
SELECT 'groups', row_number, name, value
FROM text_groups UNPIVOT INCLUDE NULLS (value FOR name IN (COLUMNS(* EXCLUDE (row_number))))
UNION ALL
SELECT 'fetch_windows', row_number, name, value
FROM text_fetch_windows UNPIVOT INCLUDE NULLS (value FOR name IN (COLUMNS(* EXCLUDE (row_number))));

CREATE OR REPLACE TEMP TABLE bundle_columns AS
SELECT 'post_occurrences' AS table_name, column_name AS name FROM (DESCRIBE text_post_occurrences) WHERE column_name <> 'row_number'
UNION ALL
SELECT 'groups', column_name FROM (DESCRIBE text_groups) WHERE column_name <> 'row_number'
UNION ALL
SELECT 'fetch_windows', column_name FROM (DESCRIBE text_fetch_windows) WHERE column_name <> 'row_number';

INSERT INTO validation
SELECT 'columns_match', 'error',
  'every CSV header names exactly the columns spec/v1.json lists for its table, in any order',
  count(*), (list(problem ORDER BY problem))[1:5]
FROM (
  SELECT s.table_name || '.' || s.name || ' is missing' AS problem
  FROM spec_columns s ANTI JOIN bundle_columns b USING (table_name, name)
  UNION ALL
  SELECT b.table_name || '.' || b.name || ' is not in the spec'
  FROM bundle_columns b ANTI JOIN spec_columns s USING (table_name, name)
);

INSERT INTO validation
SELECT 'value_types', 'error',
  'every value is written as its column''s type, as spec/v1.json''s csv.types describes',
  count(*),
  (list(table_name || '.' || name || ' row ' || row_number || ' is not ' || type || ': ' || left(value, 40)
    ORDER BY table_name, name, row_number))[1:5]
FROM bundle_text t JOIN spec_columns s USING (table_name, name)
WHERE value IS NOT NULL
  AND NOT CASE s.type
    WHEN 'VARCHAR' THEN true
    WHEN 'INTEGER' THEN regexp_full_match(value, '-?[0-9]+') AND try_cast(value AS INTEGER) IS NOT NULL
    WHEN 'DOUBLE' THEN coalesce(isfinite(try_cast(value AS DOUBLE)), false)
    WHEN 'TIMESTAMP' THEN is_utc_text(value)
    WHEN 'VARCHAR[]' THEN CASE
      WHEN json_valid(value) AND json_type(value) = 'ARRAY'
      THEN coalesce(list_bool_and(list_transform(json_extract(value, '$[*]'), x -> json_type(x) = 'VARCHAR')), true)
      ELSE false END
  END;

INSERT INTO validation
SELECT 'required_values', 'error',
  'every column spec/v1.json marks not nullable has a value in every row',
  count(*), (list(table_name || '.' || name || ' row ' || row_number ORDER BY table_name, name, row_number))[1:5]
FROM bundle_text t JOIN spec_columns s USING (table_name, name)
WHERE value IS NULL AND NOT s.nullable;

-- The manifest is JSON, so its types are checked field by field.
INSERT INTO validation
SELECT 'manifest_fields', 'error',
  'manifest.json has spec_version, bundle_id, exported_at, scraper_name and scraper_version, each of the right type',
  count(*), (list(problem ORDER BY problem))[1:5]
FROM (
  SELECT unnest(list_filter([
    CASE WHEN json_type(m, '$.spec_version') IS DISTINCT FROM 'UBIGINT' AND json_type(m, '$.spec_version') IS DISTINCT FROM 'BIGINT'
      THEN 'spec_version is missing or not a whole number' END,
    CASE WHEN nullif(m->>'bundle_id', '') IS NULL THEN 'bundle_id is missing' END,
    CASE WHEN NOT coalesce(is_utc_text(m->>'exported_at'), false)
      THEN 'exported_at is missing or not a UTC time like 2026-12-07T13:00:00Z' END,
    CASE WHEN nullif(m->>'scraper_name', '') IS NULL THEN 'scraper_name is missing' END,
    CASE WHEN nullif(m->>'scraper_version', '') IS NULL THEN 'scraper_version is missing' END
  ], lambda x: x IS NOT NULL)) AS problem
  FROM (SELECT json AS m FROM read_json_objects(getvariable('bundle') || '/manifest.json'))
);
