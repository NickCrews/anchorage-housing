-- Phase 1 of the export validator: every file is present.
--
-- Variables: `bundle`, the bundle folder; `spec`, the path to spec/v1.json.
-- Results go to the temporary table `validation`, one row per check:
-- `failures` is how many rows, values or columns break the rule, 0 when it
-- passes.

CREATE OR REPLACE TEMP TABLE validation (
  check_name VARCHAR,
  severity VARCHAR,
  rule VARCHAR,
  failures BIGINT,
  examples VARCHAR[]
);

CREATE OR REPLACE TEMP TABLE spec_columns AS
SELECT 'post_occurrences' AS table_name, c.name, c.type, c.nullable
FROM (SELECT unnest(tables.post_occurrences.columns) AS c FROM read_json(getvariable('spec')))
UNION ALL
SELECT 'groups', c.name, c.type, c.nullable
FROM (SELECT unnest(tables.groups.columns) AS c FROM read_json(getvariable('spec')))
UNION ALL
SELECT 'fetch_windows', c.name, c.type, c.nullable
FROM (SELECT unnest(tables.fetch_windows.columns) AS c FROM read_json(getvariable('spec')));

CREATE OR REPLACE TEMP TABLE bundle_files AS
SELECT DISTINCT table_name || '.csv' AS file FROM spec_columns
UNION ALL SELECT 'manifest.json';

INSERT INTO validation
SELECT 'files_present', 'error',
  'manifest.json, post_occurrences.csv, groups.csv and fetch_windows.csv are all in the bundle',
  count(*), (list(f.file ORDER BY f.file))[1:5]
FROM bundle_files f
WHERE NOT EXISTS (
  SELECT 1 FROM glob(getvariable('bundle') || '/*') g
  WHERE g.file = getvariable('bundle') || '/' || f.file
);
