# `@anchorage-housing/facebook-export`

The format this repo accepts Facebook housing posts in, and the validator
that checks it. The scraper that reads Facebook lives outside this repo;
`spec/v1.json` and `validate.sql` are what its author implements against.

An export is a **bundle**: a folder holding

- `manifest.json`: `spec_version` (1), `bundle_id`, `exported_at`,
  `scraper_name`, `scraper_version`, `notes`.
- `posts.parquet`: one row per **post occurrence**, a post as seen in one
  group or one Marketplace search. Facebook's ids, the URL, when it was
  posted and fetched, the author's id and name, the title, body, price and
  location lines, Marketplace's structured fields, and photo URLs.
- `groups.parquet`: one row per group read.
- `fetch_windows.parquet`: one row per stretch of time a group or search
  was read for, and why reading stopped, so a count of posts can be divided
  by what was looked at.

`spec/v1.json` lists every column, its type and whether it may be NULL.
A bundle holds personal information and is never committed or published;
the Facebook import keeps bundles in `data/private/facebook/exports/`.

## Validating a bundle

With the DuckDB CLI, from this folder:

```sh
duckdb -c "SET VARIABLE bundle = '/path/to/bundle'; SET VARIABLE spec = 'spec/v1.json'" -c ".read validate.sql"
```

It prints one row per check, failures first: `checks/files.sql` (the
files exist), `checks/columns.sql` (columns and types match the spec, the
manifest has its fields) and `checks/values.sql` (values: ids are digits,
URLs are Facebook's and contain the post's id, dates are plausible, every
post's group is described, windows cover the posts). An `error` check
failing means the import rejects the bundle; a `warn` check is reported.

From TypeScript, `validateBundle(dir)` in `src/validate.ts` runs the same
SQL in phases and returns `CheckResult`s; `readBundle` in `src/bundle.ts`
reads a validated bundle into typed records.

## Converting the tracker workbook

The first exports came from a spreadsheet tracker, not a scraper.
`bundleFromWorkbook` in `src/fromWorkbook.ts` turns one into a bundle:
it skips the summary rows (legacy migrations and group samples), builds a
post URL from the group and post ids when the sheet links only the group,
and makes one fetch window per group or search, with `stop_reason`
`unknown`.

```sh
node -e "import('./src/fromWorkbook.ts').then(m => m.bundleFromWorkbook({workbookPath: 'tracker.xlsx', outDir: '../../data/private/facebook/exports/<bundle_id>', bundleId: '<bundle_id>'})).then(console.log)"
```

## Tests

`pnpm --filter @anchorage-housing/facebook-export test` builds synthetic
bundles (`test/fixtures.ts`) and checks that each kind of fault is caught.
