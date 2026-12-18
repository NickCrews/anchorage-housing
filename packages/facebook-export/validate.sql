-- Validates a Facebook export bundle with the DuckDB CLI alone:
--
--   cd packages/facebook-export
--   duckdb -c "SET VARIABLE bundle = '/path/to/bundle'; SET VARIABLE spec = 'spec/v1.json'" \
--          -c ".read validate.sql"
--
-- Run it from this folder: the .read lines below are relative to it. The
-- bundle passes when no 'error' check has failures. A missing file, a file
-- that is not valid CSV, or a missing column stops the run at that phase
-- with DuckDB's own error, since later checks read columns by name; the
-- import (`pnpm scrape facebook`) runs the same files and stops cleanly
-- instead.

.read sql/read.sql
.read sql/files.sql
.read sql/columns.sql
.read sql/tables.sql
.read sql/values.sql

SELECT
  CASE WHEN failures = 0 THEN 'PASS' ELSE 'FAIL (' || severity || ')' END AS status,
  check_name, failures, rule, examples
FROM validation
ORDER BY failures = 0, severity, check_name;
