-- Readers shared by the validator and `readBundle`: each table's CSV file as
-- text, exactly as written, and the conversion of a spec TIMESTAMP.
--
-- Variable: `bundle`, the bundle folder.

-- Every field as VARCHAR, an empty field as NULL. A file that is not valid
-- RFC 4180 CSV under this spec, or not UTF-8, fails to read.
CREATE OR REPLACE TEMP MACRO bundle_csv(name) AS TABLE
SELECT * FROM read_csv(
  getvariable('bundle') || '/' || name || '.csv',
  header = true, all_varchar = true, delim = ',', quote = '"', escape = '"',
  strict_mode = true, comment = '', skip = 0
);

-- '2026-12-01T18:00:00Z' as a naive UTC TIMESTAMP.
CREATE OR REPLACE TEMP MACRO utc(value) AS CAST(rtrim(value, 'Z') AS TIMESTAMP);

CREATE OR REPLACE TEMP MACRO is_utc_text(value) AS
  regexp_full_match(value, '[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?Z')
  AND try_cast(rtrim(value, 'Z') AS TIMESTAMP) IS NOT NULL;
