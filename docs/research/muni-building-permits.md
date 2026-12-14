# A source for the Muni's building permits

Measured 2026-12-14 from the sandbox, anonymous requests.

**Summary:** Development Services' public permit lookup,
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
- **Permit Activity Reports**: Development Services has a page of them
  (`permits_inspections/permit_activity_reports.php` on muni.org). Third-party
  directories describe monthly PDFs listing permit numbers, contractors and
  valuations since 2007. muni.org's new site refuses non-browser requests, so
  this was not checked. These would be the only source of valuation.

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

## Cost of reading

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
