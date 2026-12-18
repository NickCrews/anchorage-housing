# `@anchorage-housing/permits-scraper`

The permit scrape: stores Development Services' monthly permit reports,
every building permit processed since January 2019, in `muni_permit_reports`
and `muni_permits`. The reports are listed, downloaded and parsed by
`packages/permits-client`.

- `scrape.ts`: the scrape: list the reports, read the new ones, check, store
- `store.ts`: which reports are stored, the writes and the run log
- `checks.ts`: the checks each report must pass before it is stored, and the
  checks on the stored reports

```sh
pnpm scrape permits
pnpm scrape permits --db /tmp/scratch.duckdb --verbose
```

## What a scrape does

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

## What a scrape stores

From the November 2026 report (see `packages/permits-client` for the PDF
lines these come from), `muni_permits` holds one row per line:

| period_start | line | permit_id | application | work_type | issued_to | address | parcel_id | units | legal | valuation |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-11-01 | 1 | F26-1442 | Commercial | Fire | ACCEL FIRE SYSTEM INC '28 | 1725 ABBOTT | 01426345000 | | EAST DIMOND CENTER TR B-6 FRAG LT 1 G:2333 | 28190.00 |
| 2026-11-01 | 3 | C26-2011 | Commercial | Reroof | CHINOOK FIRE PROTECTION INC '28 | 409 TAYLOR | 00403608000 | | MOUNTAIN VIEW BLK 12 LT 3 M3 W2 G:1135 | 23000.00 |
| 2026-11-01 | 4 | C26-2012 | Commercial | ChangeUse | PANEDA | 8540 CRYSTAL | 01227220000 | | FOSTER BLK 1 LT 8 G:2326 | 34866.00 |
| 2026-11-01 | 96 | C26-2093 | Commercial | BldgNew | TBA '28 | 3341 LAKESHORE | 01018105000 | | T13N R4W SEC 26 SE4SW4SE4SW4 LESS APPROX 190?X G:1726 | 3727467.64 |
| 2026-11-01 | 146 | R26-3089 | Residential | BldgNew | SPINELL HOMES INC *R'28 | 12011 SHORE | 01910108000 | 1 | SHORE CREST BLK 1 LT 7 G:2728 | 462939.33 |

C26-2093 is a 21-unit apartment building; Commercial lines print no units
from December 2022 on.

`muni_permit_reports` holds one row per report file:

| report_url | scrape_date | period_start | period_end | total_records | total_valuation |
| --- | --- | --- | --- | --- | --- |
| `https://www.muni.org/.../Permit%20activity%20reports/2026/26NovDetailRpt.pdf?t=202612021245360` | 2026-12-14 | 2026-11-01 | 2026-11-30 | 174 | 26664337.48 |

and `muni_permit_scrape_runs` one row per scrape, here the first scrape
and the next day's:

| scrape_date | reports_listed | reports_stored | reports_failed | permits_written | error_summary |
| --- | --- | --- | --- | --- | --- |
| 2026-12-14 | 93 | 93 | 0 | 28258 | |
| 2026-12-15 | 93 | 0 | 0 | 0 | |

The first scrape wrote 28,258 lines and kept 27,640: the October to
December 2022 reports are linked twice, and the second copy of each
replaced the first.

## Checks

| check | severity | fails when |
| --- | --- | --- |
| per report | error | its permit lines differ in number from its `Total Records:`, its valuations sum to more than $1 off its `Total Value:`, its period is not one calendar month, or a parcel id is not 11 digits |
| `permit_report_recent` | warn | the newest stored month started more than 75 days before the scrape date |
| `permit_month_one_report` | error | a month's rows come from more than one report |

The parser itself throws on a layout it does not recognize; see
`packages/permits-client`.

## Tests

`pnpm test` in this package runs offline: `test/scrape.test.ts` injects the
report list and the reports.
