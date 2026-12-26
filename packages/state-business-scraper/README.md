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

## What the data means

[`docs/research/state-business/notebook.py`](../../docs/research/state-business/notebook.py)
checks every statement in this section against the data as it runs, and
shows the tables behind it. Open it on molab:
<https://molab.marimo.io/github/NickCrews/anchorage-housing/blob/main/docs/research/state-business/notebook.py>.
Its static preview shows the outputs from the committed session; *Run*
starts a server that downloads the files live. The WebAssembly preview
(append `/wasm`) reads the `state_` tables from the published database
instead, since the Division's server sends no CORS headers. Locally:

```sh
uvx marimo edit --sandbox docs/research/state-business/notebook.py
```

Figures below are from 2026-12-14 to 2026-12-18.

### `state_business_licenses`

- **Rows.** One row per active license, keyed by `license_number` (digits).
  `status` is always `Active`: a license that lapses drops out of the file,
  so there is no history and no record of closed businesses.
- **Where.** 12% of licenses are for businesses with a physical address
  outside Alaska. That's why the ArcGIS layer has 14% fewer licenses: it
  keeps only Alaska addresses it can match to a DCRA community.
  `physical_city` is free text in any case (`Anchorage`, `ANCHORAGE`,
  `anchorage`). The Muni's communities appear under their own
  names: `ANCHORAGE`, `EAGLE RIVER`, `CHUGIAK`, `GIRDWOOD`, `JBER`,
  `INDIAN`, `BIRD CREEK`, and a few under `ELMENDORF AFB`, `PETERS CREEK`
  or `FORT RICHARDSON`. To select the Muni, match those case-insensitively
  or geocode the address. A zip prefix doesn't work. A business with
  several locations has one physical address. Address lines hold whatever
  was typed, phone numbers included.
- **Terms.** Every license expires on December 31, one or two years after
  it was issued or last renewed. `renew_date` is NULL for a license never
  renewed, and every such license was issued since mid-2023.
  `issue_date` is NULL for about 1% (1,082), the oldest licenses. A third
  of licenses (33,563) expire on 2026-12-31, so the count may dip each
  January until renewals are entered; `MIN_ROWS.licenses` leaves room for
  that.
- **Owners.** `owners` is the licensee in one of three forms. 58% are a
  company with a suffix (`LLC`, `INC`, ...). 37% are a person, or a
  company without a suffix. 5% are several people separated by `;`, often
  with a trailing `;` and doubled spaces. `business_name` equals `owners`
  for 41%, mostly companies; a person usually trades under another name.
  Most owners hold one license (84,162 of 90,579 distinct owners). Chains
  hold many: `Acrisure, LLC` has 144.
- **Telemedicine.** `has_telemedicine` is always set; 2.7% say yes.

### `state_entities`

- **Rows.** One row per registered entity, keyed by `entity_number`:
  - 68% LLCs, 18% business corporations, 8% nonprofits
  - business name registrations, limited partnerships, professional
    corporations and a few others
- **Status.** Every entity is in good standing, non-compliant (2,391 LLCs,
  539 nonprofits, 312 corporations) or, for names, active. Dissolved and
  withdrawn entities are not in the file; see *Missing companies* below.
- **Home state.** 79% were formed in Alaska; the rest are registered there
  from elsewhere, 8% from Delaware. Use `home_state`, not the entity
  number's suffix. Older numbers end in `D` (domestic), `F` (foreign), `PD`
  or `PF` (partnerships), but newer numbers are all digits, wherever the
  entity was formed.
- **Business names.** A *Business Name Registration* is a registered name,
  not a company; its holder is its `Owner` official. `assumed_name` is set
  for 829 entities.
- **Duration.** `is_perpetual` is true for 94% of entities. Otherwise
  `duration_expiration_date` is set; 12 entities have neither.

### `state_entity_officials`

- **Rows.** One row per official per title, so a person who is president
  and director has two rows. Registered agents come from the agents file
  as `official_title = 'Registered Agent'`. There is no key: 732 rows (299
  officials, 433 agents) repeat exactly after trimming, and they are kept.
- **Titles by entity type:**
  - LLCs: `Member` and `Manager`, sometimes `Organizer`
  - corporations: `Director`, `President`, `Secretary`, `Treasurer`,
    `Vice President`, `Shareholder`, `Incorporator`, and `Alien Affiliate`
    for a foreign affiliate
  - partnerships: `General Partner` and `Limited Partner`
  - business names: `Owner`
- **People and companies.** A person has `official_first_name` and
  `official_last_or_entity_name`. A company has its whole name in
  `official_last_or_entity_name` and no first name.
- **Coverage.** Most entities name one or two officials. 3,141 of 70,579
  LLCs name no member or manager.
- **Registered agents.** These are concentrated: Corporation Service
  Company, C T Corporation System, LMRA Services, Registered Agents Inc and
  Northwest Registered Agent serve over 26,000 entities between them. An
  agent tells you little about who is behind an entity.
  `state_entities.registered_agent` is the agent official's name, first
  then last, for 93.5% of agent rows.
- **Parents outside `state_entities`.** About 700 officials belong to
  trademarks and service marks, which are not entities.

## Using the tables

- **License to entity.** A license has no entity number; the only link is
  the owner's name. `upper(owners) = upper(legal_name)` matches 91% of
  company licensees. Comparing only letters and digits
  (`regexp_replace(upper(x), '[^A-Z0-9]', '', 'g')`) matches 95%, because
  `ACME, L.L.C.` then equals `ACME LLC`. People and several-people owners
  match almost nothing, as they should: a sole proprietor has no entity.
- **Ambiguous names.** Legal names are nearly unique. 22 names, case
  ignored, belong to two entities each: mostly the same name formed in two
  states (`EMS, LLC` in Alaska and Delaware), and a few that look
  registered twice. 13 licenses therefore match two entities.
  `state_entity_names_unique` warns if more than 100 names are shared.
- **Entity to officials.** `state_entity_officials.parent_entity_number =
  state_entities.entity_number`.
- **Official to its own entity.** When an official is itself an entity,
  `official_entity_number` is usually its entity number: 55,190 of 55,675
  set numbers are in `state_entities`. It isn't always set: 3,451 officials
  with neither a first name nor an entity number have an entity's exact
  legal name (`Iridium Holdings LLC`, below). Follow those by name. Doing
  this repeatedly walks a chain of holding companies to the people at the
  top.
- **Missing companies.** A dissolved company can still be the name on an
  active STR registration or a parcel, and these tables then have neither
  it nor its officials. Alaska Rental Management LLC (entity 10184868,
  involuntarily dissolved) is one: it is the registrant of STR20260315 and
  STR20260418. On 2026-12-22, 68 of the 421 companies on active STR
  registrations, and 823 of the 3,754 owning parcels, matched no
  `legal_name` or `assumed_name` by letters and digits. Some of those are
  misspelled rather than dissolved. So no match does not mean no such
  company: look it up in the
  [state's search](https://www.commerce.alaska.gov/cbp/main/search/entities),
  which includes dissolved entities and their officials but has a CAPTCHA,
  so it is a lookup by hand. See
  [#133](https://github.com/NickCrews/anchorage-housing/issues/133).
- **Snapshots only.** Every table is replaced whole by each scrape. A
  change of officials or a lapsed license leaves no trace. An entity that
  leaves the file, as a dissolved one does, is kept in
  `former_state_entities`, with its officials.

## Example rows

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

## How current the files are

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
