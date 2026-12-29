# Methodology

How the database is built: what each source contributes, how records from
different sources are linked to one another and to dwellings, people and
companies, how history is kept, and what the data cannot tell you. The words
used here are
defined in [TERMINOLOGY.md](./TERMINOLOGY.md); every table and column is in
[tables.md](tables.md).

Counts are marked with the run they come from. They change with every run;
the relationships do not.

## Sources

| Source | What it gives | How it is read | Tables |
| --- | --- | --- | --- |
| **Airbnb** | listings, their hosts, nightly availability, one price quote per listing | `pnpm scrape airbnb`, daily | `airbnb_*` |
| **The Muni's CityView license portal** | every business license, including each Short-Term Rentals license and its STR Certificate (the registration): registrant, address, parcel id, description, issuances | `pnpm scrape licenses`, daily | `muni_license_*` |
| **The Muni's geocoder** | a coordinate and community council for each license address | the license scrape's geocoding pass | `muni_address_geocodes` |
| **The Muni's permit reports** | every building permit Development Services has processed since January 2019: work type, contractor or owner, address, parcel, declared valuation | `pnpm scrape permits`, daily; a new report is posted monthly | `muni_permit*` |
| **anchorage-property** | every Muni parcel's current record: parcel type, living units, land use, zoning, owner of record, mailing address, exemptions, appraised value | `pnpm scrape parcels`, daily | `property_*` |
| **The State of Alaska's Division of Corporations** | every active Alaska business license (owner, trade name, physical and mailing address); every registered corporation, LLC and partnership; their members, officers and registered agents | `pnpm scrape state-business`, weekly | `state_*` |
| **The State of Alaska's voter list** | every registered voter: name, residence and mailing address, precinct, registration dates; not party, gender or voting history | a CSV the Division of Elections provides on request, loaded by `pnpm scrape voters` | `state_voters` |
| **HUD** | Fair Market Rents by bedroom count, every fiscal year since FY2017, for every borough and census area in Alaska | `pnpm scrape hud`, monthly, with a HUD User API token | `hud_*` |
| **Reviewers** | people and organizations, and which of them the names in the sources are; which dwelling a record belongs to, where the sources do not say or are wrong; lodgings; registrations matched to listings that do not show them | `curated/`, loaded by `pnpm names load` and `pnpm dwellings load` | `curated_*` |
| **The Clerk's registration layer** (archive) | registrations as the Municipal Clerk's ArcGIS layer published them, until it went private | nothing reads it now | `muni_str_*` |
| **Facebook** | posts offering or asking for housing in Anchorage-area groups and Marketplace: kind of offer, building, bedrooms, bathrooms, size, asking prices, and the address of an advertisement | `pnpm scrape facebook`, from private export bundles, whenever a new bundle arrives | `facebook_*` |

**Airbnb.** Each run searches the Muni's bounding box, split into price
bands so no query paginates
([why](research/airbnb/search-pagination.md)), and keeps the listings whose
coordinate falls inside the Muni's boundary. It then reads every listing's
page (exact-location flag, registration id or exemption claim, host and host
card, listing type, guest, bed, bedroom and bathroom counts, photos), its
twelve-month calendar, the price of its earliest bookable stay, and, about
weekly, when its newest reviews were posted and how long those guests stayed.
Reviews' text, ratings and authors are not collected.

**Licenses.** CityView numbers every license of every type from one
counter, and most ids are hidden. The license scrape reads new ids each
run, re-reads Short-Term Rentals licenses weekly and others monthly
([order](../packages/licenses-scraper/README.md)). A Short-Term Rentals
license holds exactly one STR Certificate, whose number is the
`registration_id`, so a registration and its license are one record
(see "Three ids, one license" in [TERMINOLOGY.md](./TERMINOLOGY.md)). The page
carries the license's address, either a Muni property record's address or
text the registrant typed, and a parcel id when the registrant picked a
property record.

**Parcels.** [anchorage-property](https://github.com/NickCrews/anchorage-property)
reads the Muni's parcel layer daily and keeps every parcel's history. This
repo copies only its current parcels (about 98,500) into `property_parcels`
and replaces the table each scrape.

**The archived registration layer** answered anonymous requests until
October 2026 ([research](research/muni-str-registry-source.md)). Its rows are
kept. `registrations` takes `submitted_date` from it, falls back to its
geocoding and parcel type when the license has none, and keeps the
registrations only it holds, as not active.

**Facebook.** A separate scraper, run by hand from a logged-in browser,
reads housing groups and Marketplace searches and writes an export bundle
in the format and validator defined in
[facebook-export](../packages/facebook-export/README.md). Bundles hold
names and full text, so they stay in `data/private/` and are never
published. The Facebook import parses each distinct text
([facebook-parser](../packages/facebook-parser/README.md)), keeps what the
parser read and a short excerpt behind each value, replaces the text
with hashes, and publishes no authors, photos or contact details
([facebook-import](../packages/facebook-import/README.md#what-is-published)).
A street address is published only on an advertisement to rent or sell,
and is geocoded with the Muni's geocoder like a license address; an offer
is matched to the parcel at its address in `facebook_offers_located`, by its
unit in a condo building. When the unit is not given, it gets the building's
median values and no `parcel_id`. Most posts give no street address, so most
offers have no parcel.

**HUD.** HUD sets a Fair Market Rent each fiscal year for each FMR area by
bedroom count. The HUD scrape reads every Alaska borough and census area
for every fiscal year from FY2017 through the HUD User API
([hud-scraper](../packages/hud-scraper/README.md)). A borough in a metro FMR
area carries that area's rents; Anchorage's metro area is the Muni alone.
HUD's ZIP-code Small Area FMRs are not read: the API does not serve them
for Alaska ([why](../packages/hud-scraper/README.md#rents-below-the-borough)).

## How a listing gets an address, a parcel and an owner

The sources share no key except the registration id a host prints on the
listing page:

```
Host 1 ── * Listing * ── 0..1 Registration 1 ── 1 License * ── 0..1 Parcel
                 registration_id                     parcel_id
```

1. **Listing → registration**, on `registration_id`. The host types the id;
   it is the only link the sources give between Airbnb and the Muni. A host
   can type `Exempt` instead (`claims_exempt`), which links to nothing. A
   listing that shows no id on file may have a
   [matched registration](#registrations-a-listing-does-not-show).
2. **Registration → license** is one-to-one: they are the same record.
   The license supplies the registered address, its geocoded coordinate and
   community council, the registrant's business name and description.
3. **License → parcel**, on `parcel_id`, when the license page names exactly
   one property record.
4. **Parcel → owner of record**: `property_parcels.owner_name` and the
   owner's mailing address, with the parcel's parcel type, living units
   and exemptions.

`listings_active_with_registration` does steps 1–3; join its
`registration_parcel_id` to `property_parcels.parcel_id` for step 4.

Active listings by how far the chain reaches (Airbnb run of 2026-11-27,
license scrape of 2026-11-28; the pages of the 120 listings with no id read
again on 2026-11-29 to tell exemption claims from the rest):

| Listing | Listings | Exact coordinate | What it gets |
| --- | --- | --- | --- |
| Registered, license names one parcel | 1,977 | 675 | address, community council, parcel, owner of record |
| Registered, license names no single parcel | 144 | 61 | address, community council |
| Shows an id not in the registry | 8 | 3 | Airbnb's coordinate only |
| Claims an exemption | 88 | 41 | Airbnb's coordinate only |
| Shows nothing | 32 | 32 | Airbnb's coordinate only |
| **Total** | **2,249** | **812** | |

So 94% of active listings have a street address and 88% an owner of record.
For the other 128, the coordinate is all there is. Where it is exact, a
nearest-parcel match is usually right
([`policy_questions.sql`](policy_questions.sql) has one); otherwise the
address is unknown ([research](research/airbnb/address-deanonymization.md)).
A jittered coordinate is offset by 0.0002° to 0.0012° on each axis, so the
true location is in a box around it, where every point is equally likely
([research](research/airbnb/jitter/README.md)).

An "id not in the registry" may be a typo, an id on a license whose page is
hidden, or one issued since the license scrape last read new ids, so it is
not proof the listing is unregistered.

An exemption claim is the word `Exempt` where the id would be. Hotels,
motels, inns, hostels, roominghouses, extended-stay lodgings and
recreational camps need not register, nor do rentals of 30 days or more;
bed and breakfasts must (see **Exempt lodging** in
[TERMINOLOGY.md](./TERMINOLOGY.md)). The Muni publishes no list of exempt
rentals, so a claim can only be judged by what the listing is. The 88 come
from 35 hosts: 48 are listings Airbnb types as `HOTEL`, `BOUTIQUE_HOTEL` or
`HOSTEL`, where the claim is plausible if the building is large enough to be
one in Title 21's terms. The other 40 are houses, apartments, cabins and the
like, where it is not: none takes only stays of 30 nights or more (the
longest minimum stay among them is 3 nights). The 32 that show nothing have
no Registration Details section on their page at all; every one is a private
room Airbnb types as `HOTEL`.

### The id is a claim

A registration id on a listing is what the host typed, not a verified
match. The address, parcel and owner it brings belong to the registration,
and are the listing's only if the host cited the right id. On 2026-09-14, 30
listings cited an id registered 1 km to 45 km away
([research](research/registration-location-mismatch/README.md)). Automatic
rules for a missing or wrong id are researched in
[registration-inference](research/registration-inference/README.md) and not
applied.

### Registrations a listing does not show

Some hosts register and leave the id off the listing, or type `Exempt` or a
wrong id. `curated/dwellings/listing_registrations.csv` records the registration found
for such a listing, with who decided and why, and
`listing_registration_matches` has the matches in force. The candidates are
active registrations that no listing cites, near the listing's coordinate. A
match needs more than nearness: the owner's or registrant's name fits the
host's, the business name fits the title, or the host's other listings account
for the neighboring registrations.

On 2,069 listings whose registration is known, picking the nearby registration
whose owner has the host's first name chose one for 740 and was right for 692
(93.5%). It says nothing about a listing whose host never registered: with the
true registration taken away, it still chose another for 133. So each match is
reviewed by hand, and one with several equal candidates is not recorded.

A match gives the listing its address, parcel, owner and dwelling
(`matched_id@1`). It never changes `registration_id`, and counts of listings
that show an active registration leave it out.

### Cardinalities

**Listing → registration: many-to-one, optional on both sides.** A listing
shows at most one id. A registration can be cited by any number of
listings. Active registrations by the active listings citing them
(2026-11-27 / 2026-11-28):

| Listings citing it | Registrations |
| --- | --- |
| 0 | 885 |
| 1 | 1,783 |
| 2–18 | 126 |

A registration cited by several listings can be private rooms in one house
(STR20261701, the Ski Inn, 8 listings), several dwellings under one id
(STR20261828, the 700 M St triplex), a combo listing and the component
listings it covers, or an id reused on a dwelling it does not cover. The data
does not tell these apart. A registration with no Airbnb listing may be
listed on another platform, belong to a listing that shows no id or claims
an exemption, or not be operating.

**What a registration covers has no fixed grain.** One registration may
cover many rooms or many dwellings, and one dwelling may hold several
registrations; see "What a registration covers" in
[TERMINOLOGY.md](./TERMINOLOGY.md).

**License → parcel: many-to-one, optional.** Several licenses can name one
parcel (a building with a registration per dwelling). A license whose page
names no parcel, or several, gets none.

**Host → listing: one-to-many.** Every listing has one primary host. On
2026-11-16, 1,120 hosts ran the 2,270 active listings; 331 had 2 or more and
22 had 10 or more.

**Co-host ↔ listing: many-to-many.** A listing can name several co-hosts, and a
co-host can be the host of other listings. `host_profiles` counts both for each.

**Host ↔ registration: many-to-many, through listings.** A host with many
listings cites many ids, and 17 ids were cited by listings from more than one
host on 2026-11-16 (a co-host, a change of manager, or a copied id).

## Host, registrant, owner of record

Three different parties, and none is an identity across sources:

- **Host**: the Airbnb account the listing runs from, often a property
  manager. Casago Alaska Retreats' 57 active listings cite 48 registrations
  under 47 business names (2026-11-16).
- **Registrant**: the `business_name` on the registration, typed by the
  registrant. 2,794 active registrations carry 1,791 distinct names, 27
  blank (2026-11-25), and one business is spelled several ways.
  `license_id` names the license, not the licensee, so grouping by it counts
  licenses, not licensees.
- **Owner of record**: `property_parcels.owner_name`, as the Muni's parcel
  records give it. Text, with no owner id: grouping by it approximates an
  owner dwelling portfolio, and only for the registered listings whose
  license names a parcel. The mailing address is where tax notices go, not
  necessarily where the owner lives; `exemption_types_all` containing
  `OWNERS PRIMARY RESIDENCE` or `SENIOR SELF: PRIMARY RESI`, the seniors' own,
  is the owner's claim to live there (801 active
  registrations' parcels, 2026-11-25).

### People and organizations

Reviewers record in `curated/names/` which person or organization a name is.
Rules link the names that can be only one. Each source's names are reduced to an evidence key:
the name with word order, punctuation and company-suffix spelling removed, and
the mailing address with street abbreviations and unit words normalized. A
reviewer, a person or an agent, says that a key is someone, includes them among
others (a couple on one deed), or is not them, and that applies to every mention
with the key, including ones a later scrape adds. Where no reviewer has said, a name is the
company when exactly one at the State has it, and the voter when exactly one with
that name lives or gets mail at the address. A couple on a deed is two voters, or
the one that is found. A registrant is the parcel's owner when they give that owner's name
or trade under theirs at the State, and a host or co-host is the one person of
their first name, or a nickname of it, behind their listings. A voter whose residence is confidential
is matched by mailing address only. `name_link_proposals` suggests
links from shared names, shared addresses that are not mail drops, and the
owners of a host's listings. The
owners and operators report goes further on its own: it also matches owners to
voters by name and address, lists where each likely lives and whether a
reviewer checked the match, and joins a small company to a person its State
filing names by name and mailing address.

A person on the State's voter list goes by the voter's id, and a company by its
State filing's; everyone else has an id made for them.

What they can tell you, in `people` and `orgs`:

- **Owner dwelling portfolio**: `parcels` and `living_units` count every
  Anchorage parcel whose owner of record is linked to the person or
  organization, STR or not. `owner_group_holdings` adds up a person's LLCs and
  trusts through `member_of` and `trustee_of` relations, counting each parcel
  once.
- **Who manages**: a host or registrant linked to one who owns none of the
  parcels they list or register. `owners_hosted_for` counts the owners of a
  host's listings.
- **Where the owner lives**: for a voter, the residence in the state voter list
  (`person_voters`), which a voter declares and the Division of Elections
  keeps; `PRIVATE` where the residence is confidential. Otherwise
  `homeowner_exemption_addresses`, the parcels where they claim the homeowner
  exemption, is the best evidence of a primary residence. `mailing_places` is
  where tax notices go, which may be an office, a manager or a mailbox store.

`name_link_stats` shows the coverage, by rule and by reviewer. An unlinked
mention is not someone of its own: nobody has said who it is.

The State's filings name a company's members, managers and officers
(`state_entity_officials`), and `parcel_owner_officials` follows them from each
company that owns a parcel, with no reviewer needed. The State's download leaves
out dissolved companies
([#133](https://github.com/NickCrews/anchorage-housing/issues/133)), so linking
one to the people behind it needs a shared mailing address or another source.

## Dwellings

A listing, a registration and a parcel are records; a **dwelling** is the place
they are about. A dwelling is **identified** when it can be told apart from the
others on its parcel. A parcel with one living unit is one by itself. On any
other, a registration, a listing or a reviewer has to single one out, and the
rest are only a number, the parcel's living units less those identified.

Which dwelling each record is for is worked out afresh on every run. A
registration is for the dwelling at its address, and a listing for the dwelling
of the registration it shows or was matched to. A listing with neither stands
for a dwelling of its own, unless it is in a hotel, hostel or other lodging,
which is not a dwelling. Where the sources say too little or are wrong, a
reviewer records a fact in `curated/dwellings/`, which outranks every rule. A
dwelling's id says what identified it, so it changes when a better fact
arrives. The tables are in [tables.md](tables.md#dwellings), and the ways the
rules go wrong are under [Limitations](#limitations).

## How history is kept

Airbnb and license runs append rows and keep the earlier ones; the views derive
everything else, so a bug in a derivation is fixed by editing a view. The
published file is the only copy of that archive. A permit run adds the new
months, and a report the Muni uploads again replaces its month. The other
sources are replaced by each run and hold only what their source says now.

- **Listings and hosts** are versioned: `listings` and `hosts` have one row
  per run of unchanged attributes (`valid_from`/`valid_to`). A listing is
  active while it has been seen within five days of the latest completed
  Airbnb run, since search occasionally omits a listing for a day. A failed
  page read carries the previous values forward.
- **The calendar** is stored change-only. `calendar_current` is each
  night's latest value, without the frozen future nights of listings that
  went inactive.
- **Registrations** are current as of each license's latest page read; a
  registration is active when its STR Certificate's status is `Active` or `Issued`.
- **Parcels, State records, the voter list and Facebook offers** are the
  current snapshot only, and HUD's rents are the current figures for each
  fiscal year. An old listing joined to `property_parcels` gets today's owner
  of record; ask anchorage-property for a parcel's history.
- **Freshness**: each source has its own schedule and can fail on its own.
  `source_freshness` gives each one's latest successful run.

Nothing is backfilled. History starts with the first scrape in the file.

## What the database leaves to analysis

The database records what the sources publish, and which records are about the
same dwelling, person or company. It holds no estimates of occupancy, earnings
or price. Facebook is the one source that
cannot be published as it was read, because its text names people, so
`facebook_offers` holds what an agent read in each post in place of the
text, with the excerpt each value came from. Which offers to use, and how to
treat reposts, are the price model's decisions. The site
([`packages/ui`](../packages/ui/README.md)) does the interpreting in the
browser, from the published tables:

- **Occupancy and revenue.** A night is available or not available; the
  calendar does not say whether a not-available night was booked or blocked
  by the host. The site gives each closed night a chance of having been booked,
  from which nights closed together and how closings like them were reviewed, prices
  them from the quotes, and gives low, middle and high estimates
  ([`packages/booking-model`](../packages/booking-model/README.md)). They are tested against reviews in
  [occupancy-backtest](research/occupancy-backtest/README.md).
- **Owner kind and residence**: company, trust or person from the owner
  name, and whether the mailing address is in the Muni.
- **Where a casual host ends and a commercial one begins.**
- **Rent and sale prices.** The price model
  ([`packages/price-model`](../packages/price-model/README.md)) fits rent and
  sale estimates from Facebook offers, HUD's Fair Market Rents and the
  parcels. It estimates any parcel, advertised or not, from what the Muni
  records of it, with every filter and threshold a setting the site's page
  on it (`/about/prices`) can change and re-fit.

## Limitations

- **Most of the detail is about short-term rentals.** Nothing here says
  whether another dwelling is rented long-term, lived in or empty, beyond its
  owner's homeowner exemption.
- **A source can be out of date.** Check `source_freshness`. muni.org
  [blocks](scraping-cloudflare.md) the license and permit scrapes at times, and
  a registration issued since the last license scrape looks like an id not in
  the registry.
- **Airbnb is the only rental platform.** Vrbo and direct bookings
  are not scraped. A registration
  with no Airbnb listing is not evidence it is not operating.
- **Not available is not booked.** See above. Any occupancy figure is an
  estimate with a range.
- **Prices are quotes for available stays.** Airbnb prices a stay only while
  it can be booked, so the nights that make revenue have no price. Each day
  records the price of one listing's earliest bookable stay
  ([research](research/airbnb/calendar-price.md)).
- **About two thirds of coordinates are jittered.** Filter
  `location_is_exact` before any spatial join, or match jittered ones within
  the box described in [research](research/airbnb/jitter/README.md).
- **Listings without a registered id have no address** (128 of 2,249
  above: an id not in the registry, an exemption claim, or nothing), and a
  registered listing's address is only as good as the id the host typed.
- **Many dwellings are only a number.** On a parcel with several living units,
  only those a registration, listing or reviewer singles out are identified,
  and nothing here tells the rest apart. The share of dwellings rented as STRs
  uses the parcels' living units (`council_housing`) as the denominator. Some
  condos and houses carry the count of their whole development; 3 or more on
  one is read as 1. With data to 2026-12-25 there are 115,100 dwellings, 39,505
  of them unidentified. 1,811 are listed whole, from 1,947 active entire-home
  listings; Girdwood's 245 are 14.2% of its 1,726 living units.
- **An owner's dwellings are a lower bound.** `derived_combined_owners` joins the
  parcels of one owner by name, mailing address and State filings. A company whose
  owners are not on file, or are only on file in another state, stays apart, so
  large owners can have more than it shows. A person with a common name and two
  mailing addresses counts as two. Owners who share a company count as one.
- **No homeowner exemption does not mean rented.** Some owners who live in
  their dwelling have not claimed it, and others leave the dwelling empty.
- **The rules that identify dwellings go wrong in known ways.**
  `dwelling_conflicts` lists each case for a reviewer:
  - Registrations at one address with no unit designator are taken for one
    dwelling, even where they are separate ones (81 dwellings have
    several active entire-home listings). This undercounts.
  - More dwellings identified than the parcel's living units (75 parcels): an
    accessory unit the parcel record does not count, rooms registered as
    dwellings, or a registration whose parcel is wrong.
  - A listing that leads to no registration stands for a dwelling of its own,
    even when it duplicates a registered one, and has no council unless a
    reviewer places it: most of Airbnb's coordinates are jittered. This
    overcounts.
  - Combos are found only among active listings with calendars, by the
    rule in the [combo research](research/combo-listings/README.md).
- **Host portfolios count Anchorage only.** A host with 2 listings here and
  40 elsewhere reads as 2.
- **Who does the most for a listing is not known.** Its host and co-hosts are
  equal evidence of managing it. A listing's page
  [names a co-host](https://www.airbnb.com/resources/hosting-homes/a/co-host-permissions-and-payouts-587)
  only if they can at least message guests, not if they only see the calendar,
  and the listing's owner or a full-access co-host
  [picks which of them is the host](https://www.airbnb.com/help/article/1536).
  The page does not say who is hired, who is a spouse and who owns the place.
  So a portfolio is the listings a person hosts and co-hosts, and a listing with
  several people is in the portfolio of each. Shares by portfolio size put a
  listing with whichever of them has the most, so it counts once.
- **Relisting is not detected.** A host who deletes a listing and relists it
  gets a new `listing_id`.
- **`first_available_date_est` can only be late.** It is the earlier of the
  first review and the first day we saw the listing.
- **Facebook covers the groups and searches read.** An asking price is not
  a signed lease or a sale price; posts are self-selected, and
  `facebook_fetch_windows` says which stretches were read completely.
- **Facebook values are a parser's reading.** A parser misreads some posts,
  and two parsers disagree on others; `parser` on each post says which one
  wrote it.
- **The schema is not stable yet.**
