# `@anchorage-housing/permits-client`

Lists and parses the Muni's monthly building permit activity reports, in
memory. It returns typed records and never touches DuckDB;
`packages/permits-scraper` stores them.

- `reports.ts`: the Permit Activity Reports page, the detailed reports it
  links, and paced, retried downloads
- `report.ts`: one detailed report, a PDF, parsed into its permits and totals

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

muni.org is behind Cloudflare, which answers some networks' requests for
its HTML pages with a challenge (HTTP 403, `cf-mitigated: challenge`),
whatever the client. The PDFs have not been challenged. See
[docs/scraping-cloudflare.md](../../docs/scraping-cloudflare.md).

## Example

The top of the November 2026 report, the first of its 5 pages:

![The top of the November 2026 Building Permit Activity Detail report: the title, the Issued range 11/01/2026 to 11/30/2026, the Commercial Application heading, and five permit lines](docs/report-excerpt.png)

and a line from its Residential Application section, on page 4:

![A Residential Application line: permit R26-3089, BldgNew, Spinell Homes, 12011 Shore, 1 unit, valuation 462,939.33](docs/report-residential.png)

The report ends with `Total Records: 174` and `Total Value: $26,664,337.48`.
`parsePermitReport` returns, for those lines:

```ts
{
  periodStart: '2026-11-01',
  periodEnd: '2026-11-30',
  totalRecords: 174,
  totalValuation: 26664337.48,
  permits: [
    {
      permitId: 'F26-1442',
      application: 'Commercial',
      workType: 'Fire',
      issuedTo: "ACCEL FIRE SYSTEM INC '28",
      address: '1725 ABBOTT',
      parcelId: '01426345000',
      units: null,
      legal: 'EAST DIMOND CENTER TR B-6 FRAG LT 1 G:2333',
      valuation: 28190,
    },
    // C26-2011, the third line: a reroof
    {
      permitId: 'C26-2011',
      application: 'Commercial',
      workType: 'Reroof',
      issuedTo: "CHINOOK FIRE PROTECTION INC '28",
      address: '409 TAYLOR',
      parcelId: '00403608000',
      units: null,
      legal: 'MOUNTAIN VIEW BLK 12 LT 3 M3 W2 G:1135',
      valuation: 23000,
    },
    // ... 172 more, R26-3089 among them:
    {
      permitId: 'R26-3089',
      application: 'Residential',
      workType: 'BldgNew',
      issuedTo: "SPINELL HOMES INC *R'28",
      address: '12011 SHORE',
      parcelId: '01910108000',
      units: 1,
      legal: 'SHORE CREST BLK 1 LT 7 G:2728',
      valuation: 462939.33,
    },
  ],
}
```

Text is as printed, with runs of spaces collapsed. A blank column is `null`.
Valuations are numbers in dollars. `application` is the section heading the
line is under. Marks after a contractor's name, such as `*R` and `'28`,
are kept as printed.

## Parsing

The PDFs are printed from Excel, with real text. `report.ts` reads PDF.js's
text items with their positions and places each under the header column it
starts under. Its header comment lists the layout cases. Every case is in a
published report, and `test/report.test.ts` parses one report per case.

A layout the parser does not recognize throws `ReportLayoutError`. Each
parsed report also carries the report's own totals, which the scraper checks
the parsed permits against.

## Tests

`pnpm test` downloads real reports from muni.org. Those tests are tagged
`blocks-datacenter-ips`, because muni.org refuses many datacenter networks;
`--tags-filter='!blocks-datacenter-ips'` skips them.
