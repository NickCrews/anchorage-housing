# A source for the Muni's building permits

Measured 2026-12-14 from the sandbox, anonymous requests.

**Summary:** Two public sources. Development Services' monthly permit
reports list every building permit processed since January 2019, with parcel
id and declared valuation, as PDFs with real text; `pnpm scrape permits`
stores them (see `packages/permits-client`). They leave out most trade
permits, and since December 2022 they print no unit counts for apartment
buildings.

The per-permit lookup,
`https://bsd.muni.org/Inspandreview/`, serves one page per permit at
`PermitInfo.aspx?apbldgkey=<n>` with no session or cookie. Each page has the
permit's type, address, **parcel id**, free-text work description, status,
inspections, reviews and contacts. Renovations are permits like any other:
alterations, additions, reroofs, interior demolitions and changes of use,
plus trade permits for replacing boilers, water heaters and panels. Recent
keys are assigned in date order, about 15,000 a year, so reading every key
past the newest stored one lists every new permit, the same way
`licenses-scraper` lists licenses. The pages have no valuation, no unit count
and no issue date field.

## Other places permits appear

- **CityView** (`/CityViewPortal/Permit/Locator`) answers "a license error
  is preventing it from being viewed". The portal only offers licenses,
  planning cases and properties.
- **PermitCenter** (`https://permitcenter.muni.org/PermitCenter`), linked
  from Development Services as the "Dynamic Portal", is Infor's portal
  behind a sign-in page with a "Sign in Anonymously" option. Not explored.
- **ArcGIS Online**, `ADU_Tables_Hosted` (the data behind the Muni's
  "ADU / Permit Dashboard"), has annual counts only:
  - layer 0, `ADU_Data_2005_2026`: ADUs permitted per year in the Anchorage
    Bowl, Girdwood and Chugiak–Eagle River, 22 rows;
  - layer 1, `BuildingPermit_Counts_2014_2024`: new single-family, duplex
    and multi-unit units per year, 13 rows.

  Both cite "MOA Long Range Planning".
- **Permit Activity Reports**
  (`permits_inspections/permit_activity_reports.php` on muni.org): a
  "Detail" and a "Summary" PDF for each month, January 2019 to November
  2026, and a weekly valuation summary. Cloudflare answers some networks'
  requests for muni.org's HTML pages with a challenge, whatever the client.
  The detailed report is described in
  the next section. Visser Construction's 2026 map of "the municipality's
  reported permit activity", with columns sized by valuation, is built from
  these.

## The monthly detailed reports

Each is a PDF printed from Excel (one from Distiller, with rotated pages),
"Building Permit Activity Detail", with the columns `Permit #`, `Worktype`,
`Issued To`, `Address`, `Parcel`, `Units`, `Legal` and `Valuation` under
section headings "Commercial Application", "Residential Application" and in
some months "Other", and a closing `Total Records:` and `Total Value:`.

All 93 detailed reports on 2026-12-14 parse to their own record count and
to within 5 cents of their own total. Across the 90 months they cover:

| Year | Permits | Valuation | Residential renovations | Residential new buildings |
| --- | --- | --- | --- | --- |
| 2019 | 3,452 | $447M | 1,649 | 233 |
| 2020 | 2,934 | $364M | 1,455 | 227 |
| 2021 | 3,331 | $408M | 1,402 | 209 |
| 2022 | 3,314 | $491M | 1,210 | 196 |
| 2023 | 2,857 | $396M | 1,287 | 163 |
| 2024 | 3,846 | $748M | 1,616 | 198 |
| 2025 | 4,407 | $655M | 2,258 | 190 |
| 2026 to November | 3,499 | $714M | 1,650 | 166 |

Renovations are the `BldgAlter`, `BldgAdd`, `Reroof`, `Deck`, `QuakeRep`
and `FireRehab` work types. 98.2% of the parcel ids match a
parcel in `property_parcels`.

What they lack:

- **Most trade permits.** The per-permit sample below was 58% mechanical,
  electrical and plumbing permits; in the reports they are 5%.
- **Apartment dwelling counts since December 2022.** Apartment buildings
  are permitted in the Commercial section, and from the December 2022 report
  on, that section's `Units` column is empty in the PDF: 5 of its 6,519 lines
  to November 2026 print a value. The 60 apartment permits since then that
  are also on the Dwelling Units Dashboard (below) hold 679 dwellings there.
  Before then, and for houses throughout, `Units` agrees with the dashboard
  on almost every permit. On new buildings in the Residential section it is
  filled on 90 to 99% of lines each year; the exceptions are some 0s and
  five July 2024 lines holding square footage (`2990`). It is negative on
  some demolitions (`-3`).
- **Missing months.** The page lacks February and April 2020, and its 2023
  folder links the 2022 reports for October to December in place of 2023's:
  `2023/2022OOCTOBERDETAILED.pdf` and the rest, identical to the 2022
  folder's files. Every file on the page was uploaded on 2026-08-18, so the
  mix-up likely came with the site's move to its new pages. The 2023 names
  the other months follow (`2023/2023OCTOBERDETAILED.pdf`, ...) answer 404.
- **Issue dates, status and completion.** A report lists a permit once, in
  the month it was processed, despite its "Issued:" header: all 1,610 new
  buildings in both it and the Dwelling Units Dashboard (below) are in the
  month of their processed date, and 495 in the month of their issue date.

## The Dwelling Units Dashboard

The reports page links a "Dwelling Units Dashboard", a published Power BI
report (`app.powerbigov.us/view?r=…`, resource key
`7f3241fa-a727-4d10-8c1c-b7419d9e38df`, on the US Government cloud). Its
model, `permits-report-2025`, refreshed 2026-12-13, holds one table, `CDR
Building Permit Number Of D`, one row per new-building permit since 2011:

| Column | Example |
| --- | --- |
| AP NO | `R26-3089`, the permit id in the monthly reports |
| AP NAME | usually empty |
| AP TYPE, WORK TYPE, SUB WORK TYPE | `RESBLDG`, `BldgNew`, `None` |
| AP STATUS | `Closed`, `Issued`, `Open` |
| PROCESSED DT, ISSUE DT | `2019-10-14` |
| DWELLING UNITS | `1`, `24` |
| Proposed Use, Existing Use | building code occupancy: `R-3`, `R-2` |
| Town House | `Y`, `N` |

The viewer's own API answers anonymously with the resource key as a
header: `GET https://wabi-us-gov-iowa-api.analysis.usgovcloudapi.net/public/reports/<key>/modelsAndExploration`
for the model id, then `POST …/public/reports/querydata` with a semantic
query selecting every column. One query returned all 4,203 rows,
compressed in Power BI's data-shape format (repeat and null bitmasks, value
dictionaries).

It has only `BldgNew` permits: no renovations, addresses, parcels or
valuations. What it adds is a dwelling count on every row, status and the
issue date. Summed by processed year, its units equal the Muni's published
annual counts (`BuildingPermit_Counts_2014_2024`) exactly for 2019 to
2025: 298, 437, 301, 399, 261, 289, 401. Of the 1,953 `BldgNew` lines in
the monthly reports, 1,609 are in it; for all 1,610 permits in both, the
report's month is the processed month, and their units agree on 1,506.

The query API is the viewer's, not a published one: it can change with
Power BI, and the model or its key can change with the dashboard.

## The permit page

```
GET https://bsd.muni.org/Inspandreview/PermitInfo.aspx?apbldgkey=270374
```

Labelled values, then tables:

| Field | Example |
| --- | --- |
| Permit Number | `R26-1107`, `C25-1596`, `RETROM261606`, `03 0657` |
| Permit Type | `RESBLDG - Demolition - Interior`: class, work type, sub work type |
| Address | `1850 E 72ND AVE COND 000003` |
| Location | usually empty |
| Work Description | `DEMO/CC - FLOOD LOSE-REMOVE AFFECTED AREAS - MM` |
| Parcel | `01413488003`, the same id as `property_parcels.parcel_id` |
| Legal | `CHUGACH MEADOWS BLK 2 LT 14A CHUGACH VILLA G:2133` |
| Status | `Issued`, `Open`, `Closed` |

- **Subpermit Applications**
- **Inspections**: type (`Final Structural`, `Final Zoning`), scheduled,
  assigned to, completed date, result, inspection number
- **Reviews**: type (`Application Pre-Screen`, `Counter Review to Issue
  Permit`, `Structural`, `Zoning`, `Flood`), number, completed by, date,
  result, comments
- **Permit Contacts**: type (`Property Owner`, `Licensed Contact`), name,
  phone, email, primary permittee
- **Change Orders**

Dates exist only on reviews and inspections. The completed date of `Counter
Review to Issue Permit` stands in for the issue date, and a final
inspection's completed date for completion. The number's prefix gives the
year (`R26`, `C25`, `E26`, `RETROM26…`).

Square footage, ADUs and dwelling counts appear only in the work
description: `NEW SIGNLE FAMILY W/ ADU - 2727 SF LIVING & 728 SF …`,
`NEW 2360sf LIVING, 725sf FIN BSMT, 135sf UNFIN BSMT, 271sf GARAGE
ADDITION`. Legacy records put the old system's fields there as text:
`permittype = NEW S/F, status = EXPIRED, …`, `permittype = 6, units =`.

A key with no permit returns HTTP 200 with every value empty.

The search page is an ASP.NET form posting back with `__VIEWSTATE`, by
permit number or by street number, direction and name; each result links to
`PermitInfo.aspx?apbldgkey=`. It is not needed to read pages by key.

## Keys

| apbldgkey | Permit | Date on page |
| --- | --- | --- |
| 270374 | `03 0657` | reviewed 2003 |
| 380000 | `97 9129` | none |
| 400000 | `96E3253` | none |
| 450000 | `07 9795` | none |
| 500000 | `X17-1341` | none |
| 605692 | `RETROM242814` | 2024 |
| 625692 | `RETROM261606` | 2026 |
| 635687 | `E26-2182` | newest found |
| 635741 and up | none | |

Keys up to about 500,000 hold records migrated from earlier systems in no
date order. From at least 605,692 on, keys follow the permit year: about
30,000 keys span 2024 to December 2026.

## What a sample holds

150 keys, every 100th from 620,000 to 634,900: 3 empty, 147 permits, every
one with a parcel id.

| Kind | Permits | Work types |
| --- | --- | --- |
| Building, residential (`RESBLDG`) | 29 | BldgAlter 10, Reroof 9, Demolition 5, BldgNew 3, BldgAdd 2 |
| Building, commercial (`COMMBLDG`) | 10 | BldgNew 2, BldgAlter 2, Demolition 2, ChangeUse, Reroof, BldgAdd, Elevator |
| Trade (`RES`, `COM`, `RETRO`, `DPRETRO`) | 95 | Mechanical, Electrical, Plumbing, Fire, HotWater |
| Well and septic (`OnSite`, `COSA`) | 13 | Septic, SepticTank, Well, Variance |

Change orders (`X25-…`, sub work type `ChangeOrdr`) are their own keys.

Residential BldgAlter descriptions in the sample: water damage rehab,
framing and sheetrock repair, slab repair, window replacement, a deck and
stairs, a beam replacement, a bathroom remodel.

## Cost of reading the per-permit pages

At the license reader's pace, about 2 pages a second:

- 2024 to now, about 30,000 keys: about 4 hours, once.
- Daily: the new keys since the last run, about 40, and a re-read of every
  permit not yet `Closed` to record status changes and inspections.
- Every key to 636,000: about 90 hours. Older permits would need a reason.

## Privacy

Contacts name the property owner, sometimes with a phone number, and the
contractor with phone and email. The owner is already in `property_parcels`
by parcel. Contacts' phone numbers and email addresses are not needed for any
question in the README.
