# License terminology

The vocabulary of the Muni's CityView license pages, for the terms that only
those pages have. Terms shared across sources — registration, registrant,
licensee, parcel, active, lapsed — are in the
[root terminology](../../docs/TERMINOLOGY.md), whose rules apply here.

**License**:
The Muni business license a registration is issued under, read from its
CityView page. It carries what the registration layer lacks: the licensee's
own description of the business, parcel ids, and every certificate issued.
One license holds exactly one STR Certificate, so a license and a
registration are the same thing seen from two systems — see **Three ids, one
license** below. The portal publishes licenses of other types under the same
ids — Business and Alcohol among them — and those hold no registration.
_Avoid_: registration, permit, licence

**Issuance**:
One row of a license page's Issuances table: a certificate or license
issued under the license, with its type (`STR Certificate`, `Business
License`), dates, status and number. An STR Certificate's number is the
`registration_id`.
_Avoid_: certificate (except for the STR Certificate itself), permit

**Submittal**:
One row of a license page's Submittals table: something the licensee filed
for the Muni to review, such as `1 Private Detective 10/13/2026`, `Pending`.
_Avoid_: document, attachment, filing

**Hidden license id**:
A `cityview_license_id` whose page is the portal's "Invalid License" page
("License Not Found"): never issued, or not public. Most ids are hidden. A
hidden id is a result of reading it, not a failed read.
_Avoid_: invalid license, missing license, deleted license

**Three ids, one license**:
A registration, the license it was issued under, and that license's CityView
page are one record under three numbering systems. Echo Ridge Mountain
Retreat, read 2026-09-15:

| Id | Value | Where it comes from | Who sees it |
| --- | --- | --- | --- |
| `registration_id` | `STR20260309` | the STR Certificate issued under the license | printed on the Airbnb listing — the only one the public sees |
| `license_id` | `LC260500349` | the license page's "Licensee Number", and the layer's `ApplicationNumber` | anyone opening the license page |
| `cityview_license_id` | `13923` | the `licenseId` in that page's URL | nobody — CityView's internal row id |

The three are one-to-one-to-one. That is about the three numbering systems
and nothing else: it says these ids name one record, not that the record
names one dwelling, one room, one listing or one registrant. What a registration covers is
the question above, and the answer there is that it has no fixed grain.
On 2026-09-15 the layer held 2,564
registrations, 2,564 distinct `license_id`s and 2,564 distinct
`cityview_license_id`s, with no value of any one shared across two of
another, so joining on any of them is equivalent.

**The `LC` id names the license, not the licensee**:
Which is why it is `license_id` and not `licensee_id`, despite the portal
labelling it "Licensee Number". Every one of the 312 business names holding
more than one registration holds a separate one for each: SWITZER SUITES has
STR20260008-11 under LC260500044-47 and CityView ids 13615-18 — four
licenses, not one licensee with four registrations. Never group by it to
count operators.

**Valid**:
Of a license: today is on or before its `expires_date`. A date test, not a
status — every STR license expires 2027-04-30 whatever month it was issued
in, so a license issued in August is valid for nine months and one issued in
May for twelve. The page's own `Active` text is the Muni's word, stored
verbatim in `license_status`, and is not this one.
_Avoid_: active, current, live, in force, good standing

**Expired**:
Of a license: past its `expires_date`. Says nothing about the
certificate's status: expired is a date test, lapsed the Muni's status, and a
registration can be either without the other until a renewal is observed.
_Avoid_: lapsed, inactive, retired, dead, invalid
