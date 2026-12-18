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
an entity's whole name; `OfficialEntityNumber` is set for some officials that
are themselves registered entities, not all. 698 officials belonged to trademarks and service
marks, whose parent is not in `state_entities`. 246 official rows and one
agent row are exact repeats; they are kept.

Dates are `M/D/YYYY`. A few license issue dates carry a local time of day
(`10/4/2016 8:25:04 AM`), which is dropped. About 1% of licenses, the
oldest, have no issue date.

### Example rows

From the scrape of 2026-12-15, without `scrape_date`. Text is as published,
case, stray spacing and phone numbers in address lines included.

`state_business_licenses`: a licensee outside Alaska; two people, as
`Owners` lists several (note the trailing `;`), with no issue date; and an
LLC, whose entity and officials follow.

| `license_number` | `173` | `165321` | `1073067` |
|---|---|---|---|
| `owners` | ALASKA AIRLINES, INC. | ROGER DEHEER; JULIE DEHEER; | ALASKA COTTAGE VACATION RENTALS, LLC |
| `business_name` | ALASKA AIRLINES, INC. | DEHEER RENTALS | ALASKA COTTAGE VACATION RENTALS, LLC |
| `status` | Active | Active | Active |
| `issue_date` | 1991-01-03 | NULL | 2018-05-24 |
| `renew_date` | 2026-12-09 | 2026-10-15 | 2025-10-06 |
| `expire_date` | 2028-12-31 | 2028-12-31 | 2027-12-31 |
| `has_telemedicine` | false | false | false |
| `physical_line1` | 19300 INTERNATIONAL BLVD | 5901 Orth cir                                             X 112333 | 520 E 3rd Avenue |
| `physical_line2` | NULL | NULL | 9072766060 |
| `physical_city` | SEATTLE | ANCHORAGE | Anchorage |
| `physical_state` | WA | AK | AK |
| `physical_zip` | 98188 | 99511 | 99520 |
| `physical_country` | UNITED STATES | UNITED STATES | UNITED STATES |
| `mailing_line1` | PO BOX 68900 | PO BOX 112333 | PO BOX 201114 |
| `mailing_line2` | ATTN:LICENSING-SEAZL | NULL | NULL |
| `mailing_city` | SEATTLE | ANCHORAGE | ANCHORAGE |
| `mailing_state` | WA | AK | AK |
| `mailing_zip` | 98168 | 99511 | 99520 |
| `mailing_country` | UNITED STATES | UNITED STATES | UNITED STATES |

`state_entities`: the Anchorage LLC above, and an LLC formed in Delaware.

| `entity_number` | `10085078` | `100741` |
|---|---|---|
| `entity_type` | Limited Liability Company | Limited Liability Company |
| `legal_name` | Alaska Cottage Vacation Rentals, LLC | Iridium Satellite LLC |
| `assumed_name` | NULL | NULL |
| `status` | Good Standing | Good Standing |
| `ak_formed_date` | 2018-05-24 | 2006-04-26 |
| `duration_expiration_date` | NULL | NULL |
| `is_perpetual` | true | true |
| `home_state` | ALASKA | DELAWARE |
| `home_country` | UNITED STATES | UNITED STATES |
| `next_biennial_report_due_date` | 2028-01-02 | 2028-01-02 |
| `registered_agent` | Christina Andresen | Corporation Service Company |
| `mailing_line1` | PO BOX 201114 | 1676 INTERNATIONAL DR STE 1100 |
| `mailing_line2` | NULL | NULL |
| `mailing_city` | ANCHORAGE | MCLEAN |
| `mailing_state` | AK | VA |
| `mailing_zip` | 99520-6060 | 22102 |
| `mailing_country` | UNITED STATES | UNITED STATES |
| `physical_line1` | 520 E 3RD AVENUE | 1676 INTERNATIONAL DR STE 1100 |
| `physical_line2` | NULL | NULL |
| `physical_city` | ANCHORAGE | MCLEAN |
| `physical_state` | AK | VA |
| `physical_zip` | 99501 | 22102 |
| `physical_country` | UNITED STATES | UNITED STATES |
| `agent_mailing_line1` | 6734 MULBERRY DRIVE | 8585 OLD DAIRY RD STE 208 |
| `agent_mailing_line2` | NULL | NULL |
| `agent_mailing_city` | ANCHORAGE | JUNEAU |
| `agent_mailing_state` | AK | AK |
| `agent_mailing_zip` | 99502 | 99801 |
| `agent_mailing_country` | UNITED STATES | UNITED STATES |
| `agent_physical_line1` | 6734 MULBERRY DRIVE | 8585 OLD DAIRY RD STE 208 |
| `agent_physical_line2` | NULL | NULL |
| `agent_physical_city` | ANCHORAGE | JUNEAU |
| `agent_physical_state` | AK | AK |
| `agent_physical_zip` | 99502 | 99801 |
| `agent_physical_country` | UNITED STATES | UNITED STATES |

`state_entity_officials`: every row for those two LLCs. A registered agent
can be a person or a company. `official_entity_number` is set for some
officials that are themselves registered entities, not all:
`Iridium Holdings LLC` is entity `10001034`, but its row here has none.

| `parent_entity_number` | `parent_entity_name` | `parent_entity_type` | `official_entity_number` | `official_last_or_entity_name` | `official_first_name` | `official_title` |
|---|---|---|---|---|---|---|
| 10085078 | Alaska Cottage Vacation Rentals, LLC | Limited Liability Company | NULL | Walker | Toni | Member |
| 10085078 | Alaska Cottage Vacation Rentals, LLC | Limited Liability Company | NULL | Andresen | Christina | Registered Agent |
| 100741 | Iridium Satellite LLC | Limited Liability Company | NULL | Desch | Matthew J. | Manager |
| 100741 | Iridium Satellite LLC | Limited Liability Company | NULL | Iridium Holdings LLC | NULL | Member |
| 100741 | Iridium Satellite LLC | Limited Liability Company | 46429F | Corporation Service Company | NULL | Registered Agent |

A license names its owner but not the entity's number, so the link from a
license to the people behind it goes through the name. Legal names are
nearly unique, not wholly: on 2026-12-14, 22 names (case ignored) belonged to
two entities each, mostly foreign companies with the same name formed in
different states (`EMS, LLC` in Alaska and in Delaware), and a few that look
registered twice. 13 licenses matched two entities, 55,825 one, and 44,033
none, mostly people trading under their own names.
`state_entity_names_unique` warns when more than 100 names are shared.

```sql
SELECT l.license_number, l.business_name, o.official_first_name,
       o.official_last_or_entity_name, o.official_title
FROM state_business_licenses l
JOIN state_entities e ON upper(e.legal_name) = upper(l.owners)
JOIN state_entity_officials o ON o.parent_entity_number = e.entity_number
WHERE l.license_number = '1073067';
```

| `license_number` | `business_name` | `official_first_name` | `official_last_or_entity_name` | `official_title` |
|---|---|---|---|---|
| 1073067 | ALASKA COTTAGE VACATION RENTALS, LLC | Toni | Walker | Member |
| 1073067 | ALASKA COTTAGE VACATION RENTALS, LLC | Christina | Andresen | Registered Agent |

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
| `state_entity_names_unique` | warn | more than 100 legal names, case ignored, belong to several entities |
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
