# `@anchorage-housing/permits-scraper`

Two scrapes of Development Services' permits, read by
`packages/permits-client`:

- the permit scrape stores its monthly permit reports, every building
  permit processed since January 2019, in `muni_permit_reports` and
  `muni_permits`;
- the new-housing scrape stores its Dwelling Units Dashboard, every permit
  for a new residential building since 2011, with each permit's history,
  in `muni_permit_new_housing`.

- `scrape.ts`: the scrape: list the reports, read the new ones, check, store
- `store.ts`: which reports are stored, the writes and the run log
- `newHousingScrape.ts`, `newHousingStore.ts`: the new-housing scrape, its
  versioned writes and its run log
- `checks.ts`: the checks each report and the dashboard must pass before
  they are stored, and the checks on what is stored

```sh
pnpm scrape permits
pnpm scrape permits --db /tmp/scratch.duckdb --verbose
pnpm scrape new-housing --db /tmp/scratch.duckdb --verbose
```

## What a permit scrape does

1. Lists the detailed reports the Permit Activity Reports page links: 93 on
   2026-12-14, January 2019 to November 2026.
2. Downloads and parses each report whose URL is not in
   `muni_permit_reports`, oldest first, at one request a second. A URL keeps
   the page's `?t=` upload stamp, so a re-uploaded report is new.
3. Checks each against itself (below). A report that cannot be read or
   fails a check is not stored and is tried again the next scrape.
4. In one transaction, stores each report that passed, replacing its
   month's rows in `muni_permits`, and logs the run in
   `muni_permit_scrape_runs`.
5. Runs the checks on the stored reports.

The first scrape reads every report, 17 MB of PDFs, in about two minutes.
After that a scrape reads only the page until the Muni posts the next
month's report, a few days into the month after.

The scrape exits non-zero when any report was not stored or an
error-severity check failed. Reports that passed are stored either way.

The page links the 2022 reports for October to December twice, from its
2022 and its 2023 folders. Both are stored in `muni_permit_reports`; the
month's rows come from the one read last, and the two are identical.

### Checks

| check | severity | fails when |
| --- | --- | --- |
| per report | error | its permit lines differ in number from its `Total Records:`, its valuations sum to more than $1 off its `Total Value:`, its period is not one calendar month, or a parcel id is not 11 digits |
| `permit_report_recent` | warn | the newest stored month started more than 75 days before the scrape date |
| `permit_month_one_report` | error | a month's rows come from more than one report |

The parser itself throws on a layout it does not recognize; see
`packages/permits-client`.

## What a new-housing scrape does

1. Reads the dashboard: its refresh time and every permit, in two requests.
2. Checks the permits (below). Permits that fail are not stored, the run is
   logged with the problems, and the scrape fails.
3. In one transaction, records the permits in `muni_permit_new_housing`
   and logs the run in `muni_permit_new_housing_scrape_runs`:
   - a permit whose values all match its current version is left alone;
   - a permit with any value changed has its current version closed
     (`valid_to` is the scrape date) and a new version opened (`valid_from`
     is the scrape date);
   - a new permit gets its first version;
   - a permit the dashboard no longer lists has its current version closed.

   Re-running a day first undoes that day's writes, so the result is the
   same as one run.
4. Runs the checks on the stored versions.

A day the Muni changes nothing writes only the run log row.

### Checks

| check | severity | fails when |
| --- | --- | --- |
| per dashboard | error | it lists fewer than 4,000 permits, a permit id more than once, or dwelling units that are not whole numbers of at least 0 |
| `new_housing_refresh_recent` | warn | the Muni last refreshed the dashboard more than 7 days before the scrape date |
| `new_housing_one_current_version` | error | a permit has more than one current version |
| `new_housing_versions_ordered` | error | two of a permit's versions overlap |

## Tests

`pnpm test` in this package runs offline: `test/scrape.test.ts` injects the
report list and the reports, and `test/newHousingScrape.test.ts` the
dashboard.
