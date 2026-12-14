# `@anchorage-housing/permits-client`

Lists and parses the Muni's monthly building permit activity reports, and
reads the permits on its Dwelling Units Dashboard, in memory. It returns typed records and never touches DuckDB;
`packages/permits-scraper` stores them.

- `reports.ts`: the Permit Activity Reports page, the detailed reports it
  links, and paced, retried downloads
- `report.ts`: one detailed report, a PDF, parsed into its permits and totals
- `dashboard.ts`: the Dwelling Units Dashboard's permits, read from Power BI

## The source

Development Services publishes two PDFs a month on its
[Permit Activity Reports](https://www.muni.org/departments/public_works_infrastructure/development_services/permits_inspections/permit_activity_reports.php)
page: a "Detail" report and a "Summary" report. The detailed report,
"Building Permit Activity Detail", lists every building permit processed that
month, one line each, with its permit number, work type, who it was issued to, address,
parcel id, units, legal description and declared valuation, under section
headings ("Commercial Application", "Residential Application", and in some
months "Other"), and ends with the report's own record count and total
valuation. Its header reads "Issued:" with the month's dates, but the
permits are those processed that month: every new building in both this
report and the Muni's Dwelling Units Dashboard is listed in the month of its
processed date, and is often issued weeks later.

The page links detailed reports from January 2019. As of 2026-12-14 it lacks
February and April 2020, and its 2023 folder links the 2022 reports for
October to December, so October to December 2023 are missing.

These reports cover building permits as the Muni counts them: new buildings,
additions, alterations, reroofs, decks, demolitions, changes of use, signs,
elevators, fire systems and earthquake repairs. Most trade permits
(mechanical, electrical, plumbing) are not in them; the Muni's per-permit
lookup at `bsd.muni.org/Inspandreview` has those (see
[the research note](../../docs/research/muni-building-permits.md)).

muni.org is behind Cloudflare, which refuses curl's default User-Agent and
answers Node's `fetch`.

## The Dwelling Units Dashboard

The reports page also links the Dwelling Units Dashboard, a public Power BI
report on the US Government cloud. Its model holds one table: one row per
permit for a new residential building since 2011, 4,203 on 2026-12-14, with
its status, processed and issue dates, dwelling units and occupancy. The
Muni refreshes it daily at about 15:08 UTC.

`dashboard.ts` asks the Power BI viewer's API, with only the report's
resource key, for the model id and refresh time, then runs one query for
every row and decodes Power BI's data-shape answer: repeat and null
bitmasks and per-column value dictionaries. An answer the decoder does not
expect, including one cut short for size, throws `DashboardFormatError`.
This API is not a published one; Power BI can change it. See
[the research note](../../docs/research/muni-building-permits.md#the-dwelling-units-dashboard).

## Parsing

The PDFs are printed from Excel, with real text. `report.ts` reads PDF.js's
text items with their positions and places each under the header column it
starts under. Its header comment lists the layout cases. Every case is in a
published report, and `test/report.test.ts` parses one report per case.

A layout the parser does not recognize throws `ReportLayoutError`. Each
parsed report also carries the report's own totals, which the scraper checks
the parsed permits against.

## Tests

`pnpm test` downloads real reports from muni.org and reads the live
dashboard: those tests need the network. `test/dashboard.test.ts` also
decodes fixed answers offline.
