# `@anchorage-housing/state-business-scraper`

The state business scrape: copies the State of Alaska's business licenses,
corporations and LLCs, and their officials and registered agents from the
Division of Corporations, Business and Professional Licensing's database
downloads into `state_business_licenses`, `state_entities` and
`state_entity_officials`. Like `packages/parcels-scraper` it keeps only the
current state, and reads its source with DuckDB.

- `scrape.ts`: the scrape: download, stage, check, replace the tables
- `store.ts`: the downloads, the CSV-to-table conversion, the writes and the run log
- `checks.ts`: the checks the downloads must pass before the tables are replaced

```sh
pnpm scrape state-business
pnpm scrape state-business --db /tmp/scratch.duckdb --verbose
```

## The source

The Division publishes its databases as four CSV files at
`https://www.commerce.alaska.gov/cbp/main/dbDownload/<name>`, linked from
<https://www.commerce.alaska.gov/cbp/main>. They are public and need no key
or cookie, though the site sits behind DataDome. On 2026-12-14:

| download | rows | table |
| --- | --- | --- |
| `BusinessLicenseDownload` | 99,871 | `state_business_licenses` |
| `CorporationsDownload` | 104,228 | `state_entities` |
| `OfficialsDownload` | 367,857 | `state_entity_officials` |
| `AgentsDownload` | 101,300 | `state_entity_officials`, `official_title = 'Registered Agent'` |

The Division's ArcGIS layer
(`Economics_Related/Business_Licenses/MapServer/2`) is not used: it drops
licenses whose physical address is outside Alaska or in a city it cannot
match to a community, about 14% of them.

**Licenses.** Active licenses only, wherever the business is: 12% have a
physical address outside Alaska. `Owners` is the licensee: a person, several
people separated by `;`, or a company. There is no entity number; a
company's name usually matches `state_entities.legal_name`. `PhysicalZip`
and `PhysicalZipPlus` are joined as `99501-1234`, and the mailing zip
likewise. A business with several locations has one physical address.

**Entities.** Corporations, LLCs, partnerships, nonprofits and business
name registrations in good standing, non-compliant, or (for names) active.
`DURATIONEXPIRATIONDATE` is a date or `Perpetual`, stored as
`duration_expiration_date` and `is_perpetual`. The entity's own addresses
and its registered agent's are each a mailing and a physical address.

**Officials and agents.** One row per title: a person who is both member
and manager has two. `OfficialLastOrEntityName` is a person's last name or
an entity's whole name; `OfficialEntityNumber` is set when the official is
itself a registered entity. 698 officials belonged to trademarks and service
marks, whose parent is not in `state_entities`. 246 official rows and one
agent row are exact repeats; they are kept.

Dates are `M/D/YYYY`. A few license issue dates carry a local time of day
(`10/4/2016 8:25:04 AM`), which is dropped. About 1% of licenses, the
oldest, have no issue date.

### How current the files are

The responses have no `Last-Modified` or `ETag` and are `Cache-Control:
private`, so a scrape cannot ask whether a file changed. Two downloads
minutes apart were identical, and on 2026-12-14 (UTC) the newest license
was issued 2026-12-13, with licenses issued on weekends too: the files look
like a nightly export. Each run records the newest license issue date as
`state_scrape_runs.newest_license_issue_date`, and `state_downloads_fresh`
warns when it is more than a week old.

## What a scrape does

1. Downloads each file to a temporary directory, one at a time, retried.
2. Reads each with DuckDB's `read_csv`, every column as text, into a staging
   table, and converts those into one staging table per output table: text
   trimmed, blanks as NULL, dates parsed.
3. Runs the checks below.
4. If every error-severity check passed, one transaction drops and recreates
   the three tables, inserts the staged rows, and logs the
   `state_scrape_runs` row.

A download that fails a check, can't be read as a CSV, or fails to download
leaves every table as it was and logs a run whose `error_summary` says why;
the scrape exits non-zero, which stops the workflow before it publishes. It
takes about 5 seconds after the downloads.

## Checks

| check | severity | fails when |
| --- | --- | --- |
| `state_csv_columns` | error | a download lacks a column the scrape reads |
| `state_<download>_count` | error | a download has fewer rows than `MIN_ROWS` |
| `state_business_licenses_key_unique` | error | a license number appears twice, or a row has none |
| `state_entities_key_unique` | error | an entity number appears twice, or a row has none |
| `state_dates_parse` | error | a date column holds something other than `M/D/YYYY` (or `Perpetual`) |
| `state_licenses_all_active` | warn | a license's status is not `Active` |
| `state_downloads_fresh` | warn | the newest license was issued more than 7 days before the scrape |

## Tests

- `test/scrape.test.ts` scrapes fake downloads, offline: a replace, each
  kind of failed check, a failed download, a download that is not a CSV,
  and that the staged columns match the schema.
- `test/downloads.live.test.ts` runs the scrape on the live files and
  audits what it wrote: counts, keys, statuses, completeness, date order,
  zips, how current the files are, and how officials and agents tie to
  entities. It is stricter than the scrape's checks and fails when the files
  change in a way the tables or their readers may not expect. It needs the
  network and downloads about 115 MB.
