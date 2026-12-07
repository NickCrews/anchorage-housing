# Anchorage STR

A daily record of short-term rentals in the Municipality of Anchorage, built
from Airbnb's public pages, the Municipality's STR registrations, and the
Muni's parcels. Airbnb and the Muni share no key but the registration id a
listing prints on its page; a registration's license names its parcel. See
[methodology](./methodology.md).

This file is the vocabulary the whole repo uses: table and column names, code
identifiers, comments, docs and UI copy. When a word here has an `_Avoid_`
list, the alternatives are not synonyms to reach for on a second mention —
they are wrong. Adding a concept means adding it here, or in the package
file it belongs to, first.

One exception: a source's own label, quoted as the source writes it, stays
verbatim — the ArcGIS field `RegistrationNumber`, the license page's
"Licensee Number", the ordinance's "STR Registration Number", Airbnb's
`Entire home/apt`. Name our column for the concept; quote theirs for the
field.

## Package terminology

This file holds the terms that cross sources or name our own tables and
views. A term only one source has — its own labels, and how its data
behaves — is in the terminology file of the client package that reads that
source:

- [Airbnb](../packages/airbnb-client/TERMINOLOGY.md): listing status,
  listing type, night, stay, exact and jittered, the states of a night
- [License pages](../packages/licenses-client/TERMINOLOGY.md): license,
  issuance, submittal, hidden license id, the three ids of one license, valid,
  expired

## Language

### What is rented

**Dwelling**:
Short for dwelling unit: a house, apartment, cabin or accessory unit that
could be rented long-term — Title 21's "separate residence for one household"
with its own sleeping, eating, cooking and sanitation. What it is used for is
a separate question: a dwelling may be a short-term rental, a long-term
rental, or owner-occupied, and nothing here sees the ones that are not STRs.
The cross-source concept: a dwelling may have listings on several platforms,
a registration, both, or neither. No table holds dwellings yet; see
[rental-units](./research/rental-units/README.md) for the design
([#40](https://github.com/NickCrews/anchorage-str-db/issues/40)).
_Avoid_: unit, property, rental, home, STR

**Room**:
A room inside a dwelling, rented on its own. Always part of exactly one
dwelling, and never rentable long-term by itself, so it takes no housing off
the long-term market unless its whole dwelling goes with it. Dwellings and
rooms are the only two kinds of thing a listing covers.
_Avoid_: unit, bedroom (except quoting a source), space

**STR**:
Short-term rental: a dwelling or room rented out for stays shorter than 30
days, which is what the Muni requires a registration for — the ordinance's
"separate and distinct living unit", which explicitly includes a bedroom. As
with dwellings above, this database cannot give an accurate picture of these;
estimate from listings and registrations, which are what it holds. An
adjective, not a countable thing: an "STR registration", never "2,600 STRs".
_Avoid_: using it to mean a listing, a dwelling or a room

**Listing**:
One Airbnb page a guest can book, identified by `listing_id`. Neither
direction is one-to-one, and both counterexamples are in the data rather than
hypothetical: one dwelling can carry several listings on one platform — 4011
Turnagain Blvd E Unit 4A is listed twice, by a property manager and by the
owner, from two host accounts — and one listing can cover several dwellings —
STR20261828's triplex is listed whole as well as by dwelling, and booking the
whole makes the others unavailable. See
[rental-units](./research/rental-units/README.md).
_Avoid_: room, rental, ad, property, STR, unit

**Combo listing**, **component listing**, **atomic listing**:
A **combo listing** covers two or more other listings. The listings it
covers are its **component listings**. An **atomic listing** covers no other
listing, and so covers exactly one dwelling or one room. Whether a listing
covers others and whether it is covered by one are independent questions,
and a listing can be a component of several combos, so this is a graph, not
a tree.

The 700 M St triplex (STR20261828), by bedroom count:

| Listing | Bedrooms | Covers | Covered by |
| --- | --- | --- | --- |
| Bootlegger's Bungalow | 2 | — (atomic) | 3BR Combo, 5BR Compound |
| Captain Cook's Condo | 1 | — (atomic) | 3BR Combo, 5BR Compound |
| Sleeping Lady Retreat | 2 | — (atomic) | 5BR Compound |
| M Street 3BR Combo | 3 | Bungalow, Condo | 5BR Compound |
| M Street Triplex \| Full 5BR Compound | 5 | all of the above | — |

The three atomic listings are the triplex's three dwellings. The 3BR Combo
is both a combo and a component. Nothing in the data marks a combo yet
([#38](https://github.com/NickCrews/anchorage-str-db/issues/38)); the sixth
listing at the address, Bootleggers Landing Villa, fits none of these slots
and is undecided.
_Avoid_: parent/child listing, bundle, package, divisible

### Who is involved

**Host**:
The Airbnb account a listing is run from, identified by `host_id` and stable
for the life of the account. The operator: often a property manager or rental
company listing for many owners, so a host is not necessarily an owner,
though they may be the same person. Co-hosts are not recorded.
_Avoid_: operator, owner, property manager, landlord, account, user

**Owner**:
The legal owner of a dwelling or room. What this database has is the
**owner of record**: `property_parcels.owner_name`, the name the Muni's parcel
records give the owner of a parcel, with their mailing address. It reaches a
listing only through the listing's registration and that registration's
parcel. A name, not an identity, and the owner of the whole parcel, which
may hold several dwellings. Never substitute host or registrant for it.
_Avoid_: using it for host or registrant; landlord, taxpayer

**Registrant**:
The entity named on a registration, as `business_name`. Typed text, not an
identity: the same business is spelled several ways, and it is blank or
`Airbnb` on some registrations.
_Avoid_: applicant, owner, host, business

**Licensee**:
The entity a license is issued to, named on the license page as
`business_name`. Like the owner, the licensee is a name in this data, not an
identity.
_Avoid_: applicant, registrant, business, license holder

**Portfolio**:
What one party holds. Both halves are ambiguous on their own, so name them
unless the sentence has already fixed both: whose it is (**host** or
**owner**) and what is counted (**listings** or **dwellings**). A host listing
portfolio and an owner dwelling portfolio are different measurements. This
database computes the first; the second can only be approximated, by
grouping registered parcels on the owner of record's name.

A portfolio is everything the party holds, wherever it is. A host running
forty dwellings from Palmer has a portfolio of forty, and that is the number an
operator question wants. No threshold separating a hobbyist from a commercial
operator is stored — that line is drawn downstream.

`host_listing_portfolios` does not yet hold that number. It counts only the
listings we scrape, which are the ones inside the Municipality, because
nothing Airbnb publishes to us carries a host's total — see
[#34](https://github.com/NickCrews/anchorage-str-db/issues/34). That is a gap
to close, not what the word means: until it closes, call what the view holds
an **Anchorage host listing portfolio** and never a portfolio unqualified.
_Avoid_: empire, holdings, inventory, tycoon

### The Municipality

**The Muni**:
The Municipality of Anchorage. "The Municipal Clerk" specifically for the
office that published the registration layer. Its boundary is the scope of
this database: the Airbnb scrape searches a padded bounding box that also takes
in Hope, Palmer and Wasilla, and drops every listing whose coordinate falls
outside the boundary itself, so every count here is a count inside the Muni.
_Avoid_: the city, Anchorage, MOA, the municipality

**Registration**:
One STR Certificate number on a Short-Term Rentals license page, identified
by `registration_id`. Required to operate a short-term rental; a listing
prints its id on the listing page, which is the only link between the two
sources. Registrations the archived registration layer holds and no license
page shows are registrations too, and are not active.
_Avoid_: permit, certificate, license, registration number, STR number

**What a registration covers** has no fixed grain, so do not treat any tuple
— (registrant, address), (registrant, address, listing type), or another — as
its key. The registrant decides what to file, and both directions occur:

- One registration, many rooms: STR20261701, the Ski Inn (189 Hightower
  Rd, Girdwood), covers 8 private-room listings.
- One registration, many dwellings: STR20261828 (700 M St) covers a
  triplex and the combo listings over it.
- Many registrations, one dwelling and one registrant: 7901 Highlander Dr holds
  four registrations under Nordic Lodgings LLC, all with the same address
  string, and 400 Turpin St Unit 8 holds one per bedroom.

The ordinance (AMC 10.90.010, from AO 2025-115(S-2)) asks for one
registration per "separate and distinct living unit", bedrooms included, so
Turpin St is the literal reading and the Ski Inn the exception; see
[rental-units](./research/rental-units/README.md).

On 2026-09-15, 115 (registrant, address) pairs held more than one of the
2,564 active registrations in the registration layer, covering 293 of them.

**Parcel**:
A Muni property record, identified by `parcel_id`: the Muni's 11-digit
Parcel_ID (`07606227000`), which a license page's Property location holds.
`property_parcels` holds each parcel's current state, copied daily from
anchorage-property; a license names its parcel by `parcel_id` when its page
lists exactly one.
_Avoid_: lot, property, tax record

**Parcel type**:
A registration's `parcel_type`, and a license's `parcel__property_type`: its
parcel's appraisal grouping, anchorage-property's `property_type`
(`RESIDENTIAL`, `CONDO`, `APARTMENT`, `VACANT LAND`, `COMMERCIAL`, ...). A
registration whose
license's parcel is not in `property_parcels` takes the archived
registration layer's `ParcelType` instead (`Residential`, `Commercial`),
which the Muni derived from the registered address. The two vocabularies
differ, so compare values within one. A registration with neither has none.
_Avoid_: property type (except quoting anchorage-property's column), land
use, zoning, class

**anchorage-property**:
A separate project,
[anchorage-property](https://github.com/NickCrews/anchorage-property), that
reads the Muni's parcel layer daily, keeps every parcel's history, and
publishes it as a DuckDB file. The source of `property_parcels` and the
`property_` tables. This repo copies its current parcels and reads nothing
about parcels from the Muni itself.
_Avoid_: the assessor, CAMA, the property database

**Community council**:
The Muni's neighborhood district containing a license's geocoded
coordinate, from the Muni's council polygons (`community_council`).
Licenses and their registrations have one, and a listing has its
registration's (`registration_community_council`).
_Avoid_: neighborhood, district, area

### Identifiers

**`_id`, not `_number`**:
Every identifier here is alphanumeric (`STR20260309`, `LC260500349`) or an
opaque integer, so it is an id. Reserve `_number` for something countable.
_Avoid_: `registration_number`, `application_number`, `licensee_number`

**`registration_id`**:
`STR20260309`. On a registration it is the Clerk's; on a listing it is what
the listing page prints, which may match no registration.

### Where a thing is

**Coordinate**:
A `lat`/`lng` pair. A listing's is Airbnb's (`location_lat`/`location_lng`);
a license's or registration's is the Muni geocoder's (`geocoded_lat`/`geocoded_lng`).
ArcGIS's own "point layer" stays verbatim, as a source's label does.
_Avoid_: point, location, position, pin, geo

**Address**:
A street address as text. A license's is `address`, either a property
record's or the licensee's typed text, and its registration carries it as
`registered_address`; a listing showing that registration's id carries it as
`registration_address`. Airbnb's own `location_exact_address` is set only
when the host published one, which almost none do. A parcel's is
`parcel_address`.
_Avoid_: location, street, place

**Geocoded**:
Of a license or registration: derived from its address by the Muni's
geocoder rather than given by the licensee — its coordinate,
`geocoded_address` (the address as the geocoder writes it), and the
`community_council` containing the coordinate. The license scrape asks the
geocoder about each license's address once (`muni_address_geocodes`). A
**match** places the address itself; an answer that places only its street,
or no answer, is no match, and the geocoded columns are NULL. A registration
whose license has no match takes the archived registration layer's
geocoding instead.
_Avoid_: located, mapped, resolved

### Lifecycle

**Operating**:
Of a dwelling or room: actually rented out as an STR. A fact about the
world, which this database can only estimate. A dwelling or room can
operate with no listing and no registration, and then it is invisible here. The nearest
thing we observe is an active listing, which is evidence of operating but
not proof: a listing can stay in search while its host takes no bookings.
Operating describes the dwelling or room; active describes a record.
_Avoid_: active, running, in business, live

**Active**:
Of a listing: still appearing in search, within `RETIREMENT_GRACE_DAYS` of
the latest completed run (`is_active`, `listings_active`). Of a registration:
its STR Certificate's status is `Active` on the latest read of its license
page. Of a license (`licenses.is_active`): its most recent issuance's status
is `Active` or `Issued`.
The word for "still out there" in schema and UI alike, at the grain of one
record: a listing was active from June 2025, a dwelling is operating. Licenses
are [valid or expired](../packages/licenses-client/TERMINOLOGY.md)
instead; neither is a synonym for this.
_Avoid_: current, live, operating, open, in service

**Inactive**:
Of a listing: no longer active. The Muni equivalent is lapsed. **Retire** is
the transition into it, five days (`RETIREMENT_GRACE_DAYS`) after the last
run that saw the listing; `airbnb_scrape_runs.listings_retired` counts the
listings that went inactive on that run. An observation, not Airbnb's
[listing status](../packages/airbnb-client/TERMINOLOGY.md), which we never
see: a host unlisting or removing a listing makes it inactive, and so does
search no longer returning a listed one.
_Avoid_: dead, gone, removed, unlisted, snoozed, deactivated, delisted,
expired

**Lapsed**:
Of a registration: not active. Its STR Certificate's status is something
other than `Active`, or no license page shows its number and only the
archived registration layer holds it. The Airbnb equivalent is inactive. Not
the same as [expired](../packages/licenses-client/TERMINOLOGY.md),
which is a date test on the license term rather than the Muni's status.
_Avoid_: departed, gone, expired, dropped, retired

**Version**:
One run of unchanged attributes on a listing or host, `valid_from` to
`valid_to`. Which attributes open a version is `VERSION_KEY_SQL`.
_Avoid_: revision, snapshot, record, change

**Current version**:
The latest version of a record — `valid_to IS NULL`, or
`airbnb_calendar_status.is_current`. Bookkeeping about a row, never a
statement about the listing: an inactive listing still has a current version.
_Avoid_: active, latest, newest

**Observation**:
One row recording what a source said about one entity on one run, in an
`*_observations` table. Append-only and never updated; everything else is
derived from them in views.
_Avoid_: snapshot, record, reading, sample, event

**Run**:
One execution of a pipeline, stamped with `scrape_date` and logged in a
`*_runs` table. Each source's run is its **scrape**, started with `pnpm
scrape <source>` and logged in `<source>_scrape_runs`: the **Airbnb scrape**
(`airbnb_scrape_runs`) reads Airbnb; the **license scrape**
(`muni_license_scrape_runs`) reads the Muni's license pages; the **parcel
scrape** (`property_parcel_scrape_runs`) copies anchorage-property's current
parcels. A **registry run**, logged in `muni_str_registry_runs`, read the
Clerk's registration layer; the layer answers only with a token, so those
rows are an archive. A run records a whole day or nothing.
_Avoid_: job, crawl, batch, pass (a pass is one stage within a run)

**Seen**:
Of a listing: present in a run's results. Of a registration: its number on
a license page read, or, for one only the archive holds, in a registry run's
layer (`first_seen_date`, `last_seen_date`). Distinct from read.
_Avoid_: found, observed, present

**Read**:
Of a page fetched one at a time — a listing page, host card or license page —
that parsed successfully (`page_fetch_ok`, `profile_read_ok`). A failed read
carries the previous value forward rather than blanking it.
_Avoid_: fetched, scraped, loaded, got

### Availability

**FREH**:
Frequently rented entire-home: the housing-research test for an entire home
probably being used mainly as a short-term rental, as opposed to someone's
home or long-term rental that is only rented out now and then. A FREH
listing is housing stock that is an opportunity for conversion to long-term
housing. Over 365 past nights, an
`Entire home/apt` listing open or booked at least 183 of them and booked at
least 90. Only the industry-standard definition, at the full 365 nights;
anything scaled or shortened is FREHM. "Booked" is an interpretation of not
available ([the states of a night](../packages/airbnb-client/TERMINOLOGY.md)),
so FREH is an estimate. A test of listings, not
dwellings: a dwelling with two listings counts twice, and a combo listing
counts on top of its component listings. `est_listing_frehm.is_freh` in the
viewer, NULL until a listing has 365 past nights on record.
_Avoid_: commercial STR, full-time STR, ghost hotel, lost unit

**FREHM**:
FREH modified: the FREH test over the past nights on record, up to the
last 365, with both thresholds scaled to that many nights. No answer below
28 nights. Equal to FREH at 365 nights. `est_listing_frehm.is_frehm` in
the viewer, one row per listing per model, with the counts the test reads
and the reason in words (`frehm_reason`).
_Avoid_: FREH (for this), provisional FREH, estimated FREH
