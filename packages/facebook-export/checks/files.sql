-- Phase 1 of the export validator: every file is present and every table has
-- exactly the spec's columns and types. Later phases read columns by name, so
-- they run only when this phase passes.
--
-- Variables: `bundle`, the bundle folder; `spec`, the path to spec/v1.json.
-- Results go to the temporary table `validation`, one row per check:
-- `failures` is how many rows or columns break the rule, 0 when it passes.

CREATE OR REPLACE TEMP TABLE validation (
  check_name VARCHAR,
  severity VARCHAR,
  rule VARCHAR,
  failures BIGINT,
  examples VARCHAR[]
);

CREATE OR REPLACE TEMP TABLE spec_columns AS
SELECT 'posts' AS table_name, 'posts.parquet' AS file, c.name, c.type
FROM (SELECT unnest(tables.posts.columns) AS c FROM read_json(getvariable('spec')))
UNION ALL
SELECT 'groups', 'groups.parquet', c.name, c.type
FROM (SELECT unnest(tables.groups.columns) AS c FROM read_json(getvariable('spec')))
UNION ALL
SELECT 'fetch_windows', 'fetch_windows.parquet', c.name, c.type
FROM (SELECT unnest(tables.fetch_windows.columns) AS c FROM read_json(getvariable('spec')));

CREATE OR REPLACE TEMP TABLE bundle_files AS
SELECT DISTINCT file FROM spec_columns
UNION ALL SELECT 'manifest.json';

INSERT INTO validation
SELECT 'files_present', 'error',
  'manifest.json, posts.parquet, groups.parquet and fetch_windows.parquet are all in the bundle',
  count(*), (list(f.file ORDER BY f.file))[1:5]
FROM bundle_files f
WHERE NOT EXISTS (
  SELECT 1 FROM glob(getvariable('bundle') || '/*') g
  WHERE g.file = getvariable('bundle') || '/' || f.file
     OR g.file = getvariable('bundle') || f.file
);
