# `@anchorage-housing/state-licenses-scraper`

The state business license scrape: copies every active Alaska business
license from the State's public ArcGIS layer into `state_business_licenses`.
It is the list of businesses and their owners, out-of-state licensees
included, with a mailing address for each. Like `packages/parcels-scraper`
it keeps only the current state, and like `packages/licenses-scraper` it
reads ArcGIS through `muni-gis-client`'s `fetchLayer`.

- `scrape.ts`: the scrape: fetch the layer, check it, replace the table
- `store.ts`: converting features to rows, the write and the run log
- `checks.ts`: the checks the layer must pass before the table is replaced

```sh
pnpm scrape state-licenses
pnpm scrape state-licenses --db /tmp/scratch.duckdb --verbose
```

## The source

The Division of Corporations, Business and Professional Licensing publishes
active business licenses as layer 2 of
`https://maps.commerce.alaska.gov/server/rest/services/Economics_Related/Business_Licenses/MapServer`,
one point per license at its physical address. It is a public map service
and needs no key. It held 85,918 licenses on 2026-12-14.

| layer field | column | notes |
| --- | --- | --- |
| `LicenseNumber` | `license_number` | digits; unique |
| `Owners` | `owners` | the licensee: a person, a company, or several people separated by `;` |
| `BusinessName` | `business_name` | the name the business trades under |
| `Status` | `status` | always `Active`: the layer lists nothing else |
| `IssueDate`, `RenewDate`, `ExpireDate` | `issue_date`, `renew_date`, `expire_date` | see below |
| `Physical*` | `physical_*` | always in Alaska |
| `Mailing*` | `mailing_*` | anywhere; about 3% outside Alaska |
| `PhysicalZipOut`, `MailingZipOut` | `physical_zip`, `mailing_zip` | `99501` or `99501-1234` |
| `CommunityName` | `community_name` | the Division's community for the physical address: `Anchorage`, `Girdwood` |
| the point | `lat`, `lng` | requested in WGS84 |

`CommunityID`, `created_date` and `OBJECTID` are not kept.

Dates are epoch milliseconds. Most are Alaska midnight. About 2% carry the
time of day the record was entered, and an evening entry is the next day in
UTC, so `toRow` takes each date in Alaska time. About 1% of licenses, the
oldest, have no `IssueDate`.

The layer does not say who is behind a company: no members, officers or
registered agent. Those are in the Division's corporations search
(`commerce.alaska.gov/cbp`), which serves a CAPTCHA to scripts and headless
browsers, so nothing here reads it.

A query filtered with `LIKE` returns an HTML error page from the server's
firewall rather than JSON, so the scrape pages through `where=1=1`, 2,000
features a request (the layer's `maxRecordCount`), one request a second:
about 45 requests, under a minute.

## What a scrape does

1. Asks the layer for its count, then fetches every page, with geometry.
2. Converts each feature to a row (`toRow`): text trimmed, blanks as NULL,
   dates as Alaska dates.
3. Runs the checks below.
4. If every error-severity check passed, one transaction drops and recreates
   `state_business_licenses`, appends the rows, and logs the
   `state_business_license_scrape_runs` row.

A layer that fails a check, or a fetch that fails, leaves the table as it
was and logs a run whose `error_summary` says why; the scrape exits
non-zero, which stops the workflow before it publishes.

## Checks

| check | severity | fails when |
| --- | --- | --- |
| `state_license_fields` | error | the layer lacks a field the table takes |
| `state_license_count` | error | fewer than 60,000 licenses |
| `state_license_number_unique` | error | a license number appears twice, or a row has none |
| `state_license_all_active` | warn | a license's status is not `Active` |

## Tests

- `test/scrape.test.ts` scrapes a fake layer, offline: a replace, a layer
  that fails its checks, a fetch that fails.
- `test/store.test.ts` covers `toRow`, offline.
- `test/layer.live.test.ts` audits the live layer: its metadata and field
  types, that every page arrives, and the shape, completeness and
  distribution of every license (identity, dates and their order, zips,
  countries, communities, points inside Alaska, owner separators). It is
  stricter than the scrape's checks and fails when the layer changes in a
  way the table or its readers may not expect. It needs the network and
  takes about a minute.
