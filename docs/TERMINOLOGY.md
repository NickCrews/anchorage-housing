# Anchorage Housing

One database of housing in the Municipality of Anchorage: its parcels,
dwellings, short-term rentals, and the people and companies behind them,
linked across many public sources. See [methodology](./methodology.md).

This file is the vocabulary the whole repo uses: table and column names, code
identifiers, comments, docs and UI copy. When a word here has an `_Avoid_`
list, the alternatives are not synonyms to reach for on a second mention —
they are wrong. Adding a concept means adding it here first.

A source or model whose words reach no other keeps them in its package's own
TERMINOLOGY.md, which extends this one, and a package that uses them says
so: [Facebook](../packages/facebook-parser/TERMINOLOGY.md),
[booking model](../packages/booking-model/TERMINOLOGY.md).

One exception: a source's own label, quoted as the source writes it, stays
verbatim — the ArcGIS field `RegistrationNumber`, the license page's
"Licensee Number", the ordinance's "STR Registration Number", Airbnb's
`Entire home/apt`. Name our column for the concept; quote theirs for the
field.

## Language

### What is rented

**Dwelling**:
Short for dwelling unit: a house, apartment, cabin or accessory unit that
someone could live in long term, with its own place to sleep, eat, cook and
wash. A room in a lodging and a campsite are not dwellings. What it is used for is
a separate question: a dwelling may be a short-term rental, a long-term
rental, owner-occupied or empty, and only its STR use is recorded
(`str_status`).
The cross-source concept: a dwelling may have listings on several platforms,
a registration, both, or neither. It is a dwelling whether or not anything
here says which one it is; see [identified dwelling](#dwellings).
Say "dwelling" in UI copy too, so that readers think of condos and apartments
and not only houses. "Home" is for a title or heading, used sparingly; for where
someone lives ("the owner's own home", "second home"); and in set names
("entire home", "mobile home"). Never count homes.
_Avoid_: unit, property, rental, home (except as above), STR

**Room**:
A room inside a dwelling, rented on its own. Always part of exactly one
dwelling, and never rentable long-term by itself, so it takes no housing off
the long-term market unless its whole dwelling goes with it. A listing covers
dwellings, rooms in them, or something that is neither: a lodging or a campsite.
_Avoid_: unit, bedroom (except quoting a source), space

**STR**:
Short-term rental: a dwelling or room rented out for stays shorter than 30
days, which is what the Muni requires a registration for — the ordinance's
"separate and distinct living unit", which explicitly includes a bedroom. This
database cannot count these exactly; estimate from listings and
registrations, which are what it holds. An adjective, not a
countable thing: an "STR registration", never "2,600 STRs". The one exception
is the title of a report, which spells it out, such as "Where are short-term
rentals?", and whose text then says what it counts.
_Avoid_: using it to mean a listing, a dwelling or a room

**Listing**:
One page a guest can book on Airbnb, Vrbo or another platform. This database
holds only Airbnb's, identified by `listing_id`, so a count of listings here is
of Airbnb's: name the platform wherever a reader could take it for all of them.
An advertisement for a long-term rental or a sale is not a listing but an
[offer](../packages/facebook-parser/TERMINOLOGY.md). Neither
direction between listings and dwellings is one-to-one, and both counterexamples are in the data rather than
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
is both a combo and a component. `listing_components` finds combos from
their calendars ([research](./research/combo-listings/README.md)), and finds
both of these. The triplex has one registration with no unit designators,
so the rules alone make it one dwelling that both combos cover; a reviewer
tells its three dwellings apart. A listing whose components are all in
one dwelling, such as a whole house also let by the room, is a listing of that
dwelling: only a listing over two or more dwellings covers them. The sixth listing at the address,
Bootleggers Landing Villa, fits none of these slots and is undecided.
_Avoid_: parent/child listing, bundle, package, divisible

**Listing type**:
How much of a dwelling a listing covers, `listing_type`: `entire_home`,
`private_room`, `shared_room` or `hotel_room`, airbnb-dlp's names for
Airbnb's `Entire home/apt`, `Private room`, `Shared room` and `Hotel room`.
Airbnb's own key is `roomType`, and airbnb-dlp's field keeps that name; ours
does not, because the concept belongs to the listing, and it is Airbnb's
alone. It is not the dwelling-or-room split: an `entire_home` listing can be
a combo over several dwellings, and Airbnb labels some apartments
`Private room`.
_Avoid_: room type, property type, rental type

**Building type**:
What a listing is in, `building_type`: Airbnb's `propertyType` enum as
airbnb-dlp returns it. In Anchorage mostly `HOUSE`, `APARTMENT`, `TOWNHOUSE`,
`PRIVATE_SUITE`, `CONDOMINIUM` and `HOTEL`, with a few that are not buildings
(`RV`, `TENT`) or name a business (`HOSTEL`, `FARMSTAY`). It says nothing
about how much of the building the listing covers, which is its listing
type: a `HOUSE` can be listed as a private room. No value marks a listing
that covers a whole lot or several dwellings; see combo listing.
_Avoid_: property type, structure, property title

**Night**:
One date on a listing's calendar, `night_date`. The grain of
`airbnb_calendar_status`.
_Avoid_: day, date

**Stay**:
Consecutive nights booked together. Airbnb prices a stay (e.g. "$450 for 3
nights"), not per night, so the price data is a **quote**: `quote_total` for
`quote_nights` nights from `quote_check_in`.
_Avoid_: booking, reservation, trip

**Stay length**:
How long a guest stayed, in Airbnb's four labels, on some of its reviews:
`one-night`, `few-nights`, `about-a-week`, `over-a-week`. `stay_length` on
`airbnb_reviews`. The number of nights in a stay is its nights, not its
length.
_Avoid_: highlight (Airbnb's own word, which also covers kinds of trip)

**Fair Market Rent**:
HUD's estimate of the 40th-percentile gross rent (rent plus utilities) of a
standard-quality dwelling with a given number of bedrooms (0, an
efficiency, to 4) that a renter who moved in recently would pay. HUD sets
one each fiscal year for each FMR area: in Alaska, the Anchorage,
Matanuska-Susitna and Fairbanks metro areas, and each other borough or
census area on its own. `hud_fair_market_rents`.
_Avoid_: FMR (in UI copy), market rent, median rent, average rent

### Dwellings

**Dwelling type**:
What kind of building a dwelling is in, on the site: single-family house,
condo, apartment, duplex, triplex, fourplex, house with ADU or mobile home,
from its parcel's `land_use`. Empty where the Muni records another use. A
condo is a way of owning, so it can be a flat or a detached house.
_Avoid_: kind of home, building type (Airbnb's, above), parcel type (below)

**Living unit**:
One of the Muni's count of the dwellings on a parcel, `total_living_units`.
It is evidence of how many dwellings there are, and can be wrong: an accessory
unit is often left out. Where the Muni gives a condo or house the count of its
whole development, `living_units` in the views says 1.
_Avoid_: using it for a dwelling

**Identified dwelling**:
A dwelling that can be told apart from the others on its parcel, and so has a
row in `dwellings`. A parcel with one living unit identifies its dwelling by
itself; on any other parcel a listing, a registration or a reviewer has to
single it out. A parcel has as many dwellings as its living units, or as many
as are identified on it if that is more. The rest are **unidentified**: a
number on `parcel_dwellings`, not rows.
_Avoid_: known dwelling, unnamed or placeholder dwelling

**Dwelling id**:
Made from what identifies the dwelling, the first of these that applies: its
parcel and unit (`dwlparcel00108335000_A`), its parcel alone when it is the
main or only dwelling there (`dwlparcel00108335000`), the first registration at its
address (`dwlregistrationSTR20260959`), or its listing
(`dwllisting53815925`). It changes when the dwelling is identified better. The
site sends an old id to where that listing or registration is now, or to the
parcel.

**Dwelling link**:
A record (a registration, a listing or a parcel) that belongs to a dwelling, or
to one of its rooms (`room`), with the rule or fact that says so. A listing that
rents out several dwellings together has one to each. `dwelling_links` holds
them; `dwelling_listings` and `dwelling_registrations` show them by kind.
_Avoid_: placement, assignment, member

**Dwelling link rule**:
How a dwelling link was made: `parcel` (the parcel has one living unit), `address`,
`shown` (the listing shows the registration), `matched` (a reviewer matched it
to one), `combo`, `alone` (nothing says where the listing is), or `reviewed`.

**Dwelling fact**:
What a person or an agent found about where a listing or registration is, or
which registration covers a listing, in `curated/dwellings/`. It outranks every
other rule, and is edited in place.

### Who is involved

Two words say what someone does for a dwelling: an **owner** owns it and an
**operator** runs it. One person can be both. **Host** and **co-host** are only
Airbnb's names for an account's part in a listing.

**Operator**:
A person or company that runs one or more listings. Everyone a listing names, its
**host** and its **co-hosts**, is an operator of its dwelling, and several
accounts of one person or company are one operator. An operator may be the
dwelling's owner, someone close to the owner, or neither. A **large operator**
runs 5 or more listed dwellings in the Muni and a **small operator** fewer
(`LARGE_OPERATOR` in `packages/ui/src/queries/owners.ts`). Nothing says whether
an operator is paid, so say "large operator", not "manager".
_Avoid_: manager, property manager (except for a business that calls itself one), host (for the person or company), agent

**Host**:
The Airbnb account a listing is run from, identified by `host_id` and stable
for the life of the account. The person or company behind it is an
**operator**, who often runs listings for many owners, so a host is not
necessarily an owner. Airbnb calls it the primary host.
The site's Hosts are these and those who only co-host, whose id there is
`profile` and their `host_profile_id`.
_Avoid_: operator (for the account), owner, property manager, landlord, account, profile, user

**Co-host**:
Someone other than the **host** whom a listing's page names as running it too.
As good evidence of managing the listing as being its host: which of them is
the host is a setting. The person or company behind it is an **operator** too:
often a hired company, a spouse or an employee, and sometimes the owner. Identified by `host_profile_id`, not `host_id`, which
Airbnb gives only for a host. The listings a person or organization hosts,
`hosted_by` on a listing or dwelling, include those they co-host.
_Avoid_: secondary host, helper, property manager

**Host profile**:
A person or business that hosts or co-hosts, identified by `host_profile_id`,
the same on every listing they have a part in. A host has a `host_id` and a
`host_profile_id`, which are different numbers.

**Owner**:
The legal owner of a dwelling or room. What this database has is the
**owner of record**: `property_parcels.owner_name`, the name the Muni's parcel
records give the owner of a parcel, with their mailing address. It reaches a
listing only through the listing's registration and that registration's
parcel. A name, not an identity, and the owner of the whole parcel, which
may hold several dwellings. Never substitute host or registrant for it. A
reviewer links it to the **person** or **organization** it names.
In UI copy, a **landlord** is an owner who rents out dwellings long-term. No
record says who does, so the site goes by how many dwellings someone owns in the
Muni besides their own home. One may be a second home; a **small landlord** has
from 2 to `SMALL_LANDLORD` (`packages/ui/src/queries/stock.ts`), a different line
from a small **operator**'s.
_Avoid_: using it for host or registrant; landlord (for an owner of any other kind), taxpayer

**Registrant**:
The person or business named on a registration, as `business_name`. Typed text, not an
identity: the same business is spelled several ways, and it is blank or
`Airbnb` on some registrations.
_Avoid_: applicant, owner, host, business

**Licensee**:
The person or business a license is issued to, named on the license page as
`business_name`. Like the owner, the licensee is a name in this data, not an
identity.
_Avoid_: applicant, registrant, business, license holder

**Fleet**:
The listed dwellings in the Muni that one owner owns, or that one operator runs.
Say which: an owner's fleet and an operator's fleet are different numbers for the
same person. It counts dwellings, not listings, and only those with an active
Airbnb listing. A word for code: UI copy asks how many dwellings someone owns or runs.
_Avoid_: portfolio (which counts everything the party holds)

**Portfolio**:
What one party holds. Both halves are ambiguous on their own, so name them
unless the sentence has already fixed both: whose it is (**host** or
**owner**) and what is counted (**listings** or **dwellings**). A host listing
portfolio and an owner dwelling portfolio are different measurements. This
database computes the first; the second is counted by **person** in `people`,
by **organization** in `orgs`, and by **owner group** in
`owner_group_holdings`, for the owners a reviewer has linked.

A portfolio is everything the party holds, wherever it is. A host running
forty dwellings from Palmer has a portfolio of forty, and that is the number an
operator question wants. The database stores no threshold separating a
hobbyist from a commercial operator. The site draws its own, between a small and
a large **operator**.

A host listing portfolio is the listings a party hosts and co-hosts, in
`host_profiles` and, by date, `host_profile_portfolios`.
`host_listing_portfolios` has only those an account is the primary host of.

None of them holds the whole number. They count only the
listings we scrape, which are the ones inside the Muni, because
no page we read carries a host's total. That is a gap in the
data, not what the word means: call what the views hold
an **Anchorage host listing portfolio** and never a portfolio unqualified.
_Avoid_: empire, holdings, inventory, tycoon

**Person**, **organization**:
Who a name in a source is. A person is a voter on the State's list
(`psnvoter1234`), or someone recorded by a reviewer (`psnmanual` and a UUID). An
organization is a company, trust, government or nonprofit: a filing at the State
(`orgstate1234`), or one a reviewer recorded (`orgmanual` and a UUID). They are
the only identities in this database: owner, registrant, licensee and host are
names in a source. A column that can hold either is a `linked_id`.
The site shows them in the tabs **People** and **Companies and trusts**, and
writes "person, company or trust" where a field can be any.
_Avoid_: entity, party, owner (for one who owns nothing); organization (in UI copy)

**Reviewer**:
Whoever records a fact in `curated/`, a person or an AI agent; `decided_by`
says which. UI copy says "AI reviewer" for an agent, so that nobody takes its
work for a person's.
_Avoid_: by hand, checked (for an agent's work)

**Mention**:
One appearance of a name in a source, in a role: a parcel's owner of record,
a registration's registrant, a license's licensee, a state business license's
licensee or trade name, an Airbnb host or co-host. `name_mentions` holds them all.

**Evidence key**:
A mention's `(name_key, address_key)`: the name and mailing address
normalized so that spellings of the same text compare equal. Word order,
punctuation, apostrophes, `L.L.C.`/`LLC` and street suffixes do not matter. A
registrant, a host and a co-host have an empty `address_key`, because a
registration's address is the rental's and a host has none. A host's `name_key`
is their account, not their name. A co-host's is the same if they have an
account, and otherwise their profile.

**Link**, **verdict**:
What a reviewer recorded about an evidence key and a person or organization, in
`curated/names/`, with who found it and when. The verdict says the key names
that one alone (`is`), among others (`includes`, as `SMITH JOHN & JANE` names
two people), or not at all (`is_not`). It is about the evidence, not about
records: every mention with that key, including ones a later scrape adds,
follows it. An empty `address_key` means the name at any address, and a link of
the name at one address outranks it.

**Linked**, **conflict**, **ignored**, **unlinked**:
A mention's status in `name_mentions_resolved`. Linked: its links name one with
`is`, or several with `includes`, or a rule names them. Conflict: they name more than one with `is`,
or mix `is` and `includes`, at the same specificity, and a reviewer has to
settle it. Ignored: the name names nobody. Unlinked: no link or rule covers its key.

**Name link rule**:
What links a mention: a reviewer's link (`reviewed_at_address`,
`reviewed_name`), or, where there is none, exactly one State filing with the name
(`one_filing`), exactly one voter with the name at the address (`one_voter`), or one
for each person it lists (`each_voter`), the only voter in Alaska with an owner's name, when
their listing's host has the first name (`only_voter`), a registrant who owns the parcel
(`owner_registered`), or the one person with a host's first name behind their
listings (`host_first_name`).

**Proposal**:
Someone an unlinked evidence key might be, suggested by `name_link_proposals`
from a shared name, a shared address or a host's listings. Never applied
on its own: a reviewer records a link or leaves it.

**Mail drop**:
An address many unrelated names use: a mailbox store, an office, an apartment
building without unit numbers. Listed in `curated/names/mail_drops.csv`, so a
shared mail drop is not proposed as evidence that two names are one.

**Voter**, **residence**:
A voter is a row of the State of Alaska's voter list (`state_voters`). It is
not a mention: a person who is a voter has the voter's id, which a reviewer
gives them on more evidence than the name, and `person_voters` has those on the
current list. The residence is the address a voter
declares they live at, `PRIVATE` when it is confidential; it is the best
evidence of where an owner or a host lives.
The site calls a voter's row a **voter record**, and the whole file the **voter
list**.
_Avoid_: home address (for a mailing address), voter file, voter roll

**State filing**:
What a company has filed with the State's Division of Corporations: its legal
name, status, addresses and officials, `state_entities`, where "entity" is the
State's word. A trust has none.
_Avoid_: state entity (in UI copy), corporate record, registration, license

**Relation**, **owner group**:
A relation records what a person or organization is to an organization, and its
note says how that is known:

- `member_of`: owns a share of it. A company filing names it as a member,
  shareholder, partner or owner; in an LLC, "member" is the word for an owner.
- `trustee_of`: a record names it as the trust's trustee, or the trust carries
  its name.
- `manages_for`: runs it, as a manager, officer or director, without a known
  share.
- `agent_for`: is its registered agent, who receives its legal mail.
- `associated_with`: shares something with it, mostly a mailing address, and no
  document says what one is to the other.

An owner group is those joined through `member_of` and `trustee_of`: a
person with their LLCs and trusts. Count holdings by group when the question is
who controls them.
_Avoid_: member (for a person who only shares a company's address)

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
prints its id on the listing page, which is the only link the two sources
give, or an **exemption claim** in its place. Registrations the archived
registration layer holds and no license page shows are registrations too,
and are not active.
_Avoid_: permit, certificate, license, registration number (except in the registrations report, written for readers new to the rules), STR number

**What a registration covers** has no fixed grain, so do not treat any tuple
— (registrant, address), (registrant, address, listing type), or another — as
its key. The registrant decides what to file, and both directions occur:

- One registration, many rooms: STR20261701, the Ski Inn (189 Hightower
  Rd, Girdwood), covers every private-room listing of that lodging.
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

**Parcel**:
A piece of land, or a condo, that the Muni records and taxes as one,
identified by `parcel_id`: the Muni's 11-digit
Parcel_ID (`07606227000`), which a license page's Property location holds.
`property_parcels` holds each parcel's current state, copied daily from
anchorage-property; a license names its parcel by `parcel_id` when its page
lists exactly one.
_Avoid_: lot (except for the land itself, as in "lot size" or "an empty lot"), property, tax record

**Appraised value**:
What the Muni says a parcel would sell for on January 1, land and buildings
together (`appraised_total_value`). It is an opinion: Alaska publishes no sale prices.
_Avoid_: assessed value, price, market value

**Taxable value**:
The part of a parcel's appraised value that is taxed, after its exemptions
(`taxable_value`). The **tax base** of an area is the taxable value of
everything in it.
_Avoid_: assessed value, net value

**Tax district**:
An area where every parcel pays the same **levies**, identified by the Muni's
number for it (`tax_district`). It is not a community council. A levy is what one
service costs, in **mills**: dollars a year for each $1,000 of taxable value.
_Avoid_: tax zone, tax area; tax rate (in dollars or percent)

**Parcel type**:
A parcel's appraisal grouping, `parcel_type`, as anchorage-property publishes
it: `RESIDENTIAL`, `CONDO`, `APARTMENT`, `VACANT LAND`, `COMMERCIAL`, ...
`property_parcels`, `licenses` and `registrations` all name it
`parcel_type`; it is NULL on a license or registration whose parcel is not
in `property_parcels`. anchorage-property's own column is `property_type`,
which the parcel scrape renames.
_Avoid_: property type, land use, zoning, class

**Layer parcel type**:
A registration's `layer_parcel_type`: the archived registration layer's
`ParcelType`, `Residential` or `Commercial`, which the Muni derived from the
registered address. A different vocabulary from parcel type, so the two are
never compared or merged. NULL for a registration the layer never held.
_Avoid_: parcel type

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
UI copy calls it a **neighborhood**, and a page that compares them should say that
they are the community councils.
_Avoid_: neighborhood (in code, columns and docs), district, area

**Matched registration**:
The registration that covers a listing whose page does not show it: the host
registered, but the listing shows nothing, `Exempt`, an id no registration
has, or the id of another dwelling. A person or an agent finds it by comparing places, names and titles, and
records it in `curated/dwellings/listing_registrations.csv`. The view
`listing_registration_matches` has them. It is an inference, so it never fills `registration_id`, which stays what the host typed.
_Avoid_: hidden registration, missing registration, inferred id

**Registration problem**:
An active listing whose registration does not line up with the Muni's public
records, with nothing in the data to explain it: a matched registration it
does not show, no id, an exemption claim at a dwelling outside any lodging, an id far past the newest on file for its year,
a registration whose status is not current, or a registration more than 500 m
from everywhere the listing's pin has been. An id missing from the published
pages but within their number range is not one: the Muni hides some pages.
A lead to check, not a finding: only the Muni decides whether a rental breaks
the rules, and a listing can be right in ways this data cannot see.
_Avoid_: violation, offense, illegal listing

**Building permit**:
A permit Development Services issues for work on a building: a new
building, an addition, an alteration, a reroof, a demolition, a change of
use. One line of a month's **permit report**, identified by `permit_id`
(`R26-3089`). Unrelated to registrations and licenses: say "building
permit" or "permit" only for these.
_Avoid_: license, registration, construction permit

**Permit report**:
Development Services' monthly "Building Permit Activity Detail" PDF, listing
every building permit processed in one calendar month (`period_start`),
though its header calls the month "Issued:". Not the
monthly "Summary" report, which only counts them.
_Avoid_: activity report (alone), permit list

**Work type**:
A building permit's `work_type`, as the permit report prints its "Worktype"
column: `BldgNew`, `BldgAlter`, `BldgAdd`, `Reroof`, `Demolition`,
`ChangeUse`. A **renovation** is a permit for work on an existing building:
`BldgAlter`, `BldgAdd`, `Reroof`, `Deck`, `QuakeRep` or `FireRehab`.
_Avoid_: permit type, category, remodel (for the set)

### Identifiers

**`_id`, not `_number`**:
Every identifier here is alphanumeric (`STR20260309`, `LC260500349`) or an
opaque integer, so it is an id. Reserve `_number` for something countable.
_Avoid_: `registration_number`, `application_number`, `licensee_number`

**`_type`, `_kind`, and no bare "property"**:
`<thing>_type` is a source's own classification of the thing, stored as the
source gives it: `listing_type`, `building_type`, `license_type`,
`parcel_type`, `layer_parcel_type`. `<thing>_kind` is our own grouping,
derived in SQL: `listing_kind`, `owner_kind`. No column says "property" on
its own: `property_` is only the table prefix for data from
anchorage-property, as `airbnb_` and `muni_` are for theirs. A view column
names a fact the same way in every view that has it, with no prefix for the
table it came from, except where a view's prefix marks columns joined from
another view (`listings_active_with_registration`'s `registration_`).
_Avoid_: `property_type`, `parcel__` prefixes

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

**`registration_id`**:
`STR20260309`. On a registration it is the Clerk's; on a listing it is what
the listing page prints, which may match no registration.

**Lodging**:
A hotel, motel, inn, hostel, extended-stay lodging, roominghouse or vacation
camp: a business that rents to visitors, on one parcel, and is not a dwelling.
A reviewer records one with its parcel and evidence (`lodging_id`,
`lodging_kind`) and decides which listings or hosts are in it;
`listing_lodgings` holds the result, plus listings whose registration is at the
lodging's parcel and those Airbnb itself types as a hotel or hostel that show no
registration id. A bed and breakfast in a house is not one: the house is a dwelling. Naming a lodging says what the
business is, not that the Muni has ruled it exempt; see Exempt lodging.
_Avoid_: hotel (for all kinds), accommodation, property

**Campsite**:
An RV, camper, converted bus, tent, yurt, dome, boat or bare site rented to
visitors. Not a dwelling: nobody could live there long term. Told by Airbnb's
`building_type`, or by a reviewer where that is missing or wrong. A cabin or a
tiny house is a dwelling.
_Avoid_: glamping, camping

**Exemption claim**:
A listing whose "Registration Details" reads `Exempt` in place of a number,
flagged by `claims_exempt`. It is the host's claim: no Muni record says which
listings are exempt. A listing claiming an exemption is not one that shows no
id. Unrelated to a parcel's property tax exemptions (`exemption_types_all`).
_Avoid_: exempt listing, exemption (alone)

**Exempt lodging**:
A rental that need not register, and so has no registration id to show. AMC
10.90 has no exemption clause; the exemption comes from what is not a
short-term rental:

- **Other visitor accommodations.** Title 21 (AMC 21.05.050J, as amended by
  [AO 2025-115(S-2)][ao-2025-115-s2]) classifies short-term rental as its own
  use type, "a furnished dwelling unit, or portion thereof", and the hotel,
  inn and extended-stay definitions each "do not include short-term rental".
  The [Clerk's program page][clerk-str] (read 2026-11-30) lists as exempt
  roominghouses, extended-stay lodgings, hostels, hotels/motels, inns and
  recreational/vacation camps, and says the list is not complete. By Title
  21's definitions a hotel/motel has 20 or more guestrooms, an inn 6 to 19
  (or up to 60 pillows), extended-stay lodging 6 or more guest rooms with
  kitchens, a roominghouse 4 or more guestrooms; a hostel rents beds rather
  than rooms.
- **Rentals of 30 days or more.** AMC 10.90.010 defines a short-term rental
  as available "for fewer than 30 consecutive days".

Bed and breakfasts are not exempt: the ordinance folded them into short-term
rental. Owner-occupied, seasonal and
single-bedroom rentals are not exempt either. Airbnb's `building_type`
(`HOTEL`, `BOUTIQUE_HOTEL`, `HOSTEL`) is the host's choice, not Title 21's
classification: a listing typed `HOTEL` in a building of three rooms is a
short-term rental.
_Avoid_: exempt rental, exempt listing

[ao-2025-115-s2]: https://www.muni.org/Documents/Departments/Muncipal%20Clerk/Licensing/Licensing%20Short%20Term%20Rental%20Registration%20Program/AO%202025-115(S-2),%20As%20Corrected.pdf
[clerk-str]: https://www.muni.org/str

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

**Exact and jittered**:
Whether a listing's coordinate is its real position (`location_is_exact`) or
one Airbnb has offset for privacy. A jittered coordinate is offset by
0.0002° to 0.0012° on each axis
([research](research/airbnb/jitter/README.md)).
_Avoid_: for exact — precise, real, verified, unjittered; for jittered —
fuzzed, blurred, approximate, obfuscated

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

**Borough**, **census area**:
Alaska's county equivalents, identified by `county_fips` (`02020` for the
Muni, which is a consolidated city and borough). Most of Alaska is in no
borough; the Census Bureau splits it into census areas. Say "borough or
census area" for any of them, and "county" only in a column name that
follows the Census Bureau's.
_Avoid_: county (in prose), region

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
its STR Certificate's status is `Active` or `Issued` on the latest read of its
license page. Of a license (`licenses.is_active`): its most recent issuance's status
is `Active` or `Issued`.
The word for "still out there" in schema and UI alike, at the grain of one
record: a listing was active from June 2025, a dwelling is operating. Licenses
are valid or expired instead; neither is a synonym for this.
_Avoid_: current, live, operating, open, in service

**Inactive**:
Of a listing: no longer active. The Muni equivalent is lapsed. **Retire** is
the transition into it, five days (`RETIREMENT_GRACE_DAYS`) after the last
run that saw the listing; `airbnb_scrape_runs.listings_retired` counts the
listings that went inactive on that run.
_Avoid_: dead, gone, removed, delisted, expired

**Lapsed**:
Of a registration: not active. Its STR Certificate's status is something
other than `Active` or `Issued`, or no license page shows its number and only the
archived registration layer holds it. The Airbnb equivalent is inactive. Not
the same as expired, which is a date test on the license term rather than
the Muni's status.
_Avoid_: departed, gone, expired, dropped, retired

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
One row recording what a source said about one thing on one run, in an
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

**The states of a night**:
For one (listing, night) row, Airbnb publishes one bit, `available`, so there
are two observed states and no third:

| State | Meaning | Observable |
| --- | --- | --- |
| **Available** | bookable on the calendar we read | yes, `available` |
| **Not available** | not bookable | yes, `NOT available` |
| **Booked** | not available because a guest took it | no — an interpretation |
| **Blocked** | not available because the host closed it off | no — an interpretation |

Available and not available are exhaustive and mutually exclusive. Booked and
blocked split "not available" and the calendar cannot tell them apart, so
never report either as a count: say "not available", and caveat any occupancy
figure derived from it.
_Avoid_: for available — open, free, vacant, unbooked; for booked — reserved,
occupied, sold

**Unsold**:
Of a night: offered to guests and, as far as the estimates tell, not booked. It
includes nights that closed because too few were left for the listing's minimum stay,
or on reaching its cutoff for bookings. Probably empty, unless booked another way.
_Avoid_: vacant, empty

**Listing status**:
What a listing's last 90 nights show: `Has guests`, `Open, no bookings` or
`Closed by host`. Separate from **active**, which is about being in Airbnb's search.
_Avoid_: dormant, dead

**Nights with guests, unsold, closed**:
The split of all of a dwelling's past nights on record, over every listing that
rents the whole of it, each night counted once. Occupancy is of a listing and
leaves out closed nights; this is of a dwelling and keeps them. On a closed
night the owner, a tenant or nobody may have slept there.
_Avoid_: vacancy rate, dwelling occupancy

**Report**:
A page of the site that answers one question, such as how much
short-term rentals earn, as evidence for weighing policy options or as background. Listed in
`packages/ui/src/reports/reports.ts`.
_Avoid_: story, dashboard; permit report (the Muni's, above)

**Explorer**:
The page of the site with every record type on one map and in
one set of tables, for any question. Its tabs, in order: Parcels, Dwellings,
People, Companies and trusts, Listings, Registrations, Hosts, State filings,
Voter records.
_Avoid_: records page, viewer, GIS

**Layer**:
One record type drawn on a map, as outlines (parcels), points, a heat map or a
total per community council.
_Avoid_: overlay; for the Muni's GIS, a feature layer is a different thing

**View** (in the site's code):
A table with a reader's filters, search and sort, shared by the
map, charts and grid that show it.
_Avoid_: selection, cross-filter; a database view is a different thing

**FREH**:
Frequently rented entire-home: the housing-research test for an entire home
probably being used mainly as a short-term rental, as opposed to someone's
home or long-term rental that is only rented out now and then. A FREH
listing is housing stock that is an opportunity for conversion to long-term
housing. Over 365 past nights, an
`entire_home` listing open or booked at least 183 of them and booked at
least 90. Only the industry-standard definition, at the full 365 nights;
anything scaled or shortened is FREHM. "Booked" is an interpretation of not
available (above), so FREH is an estimate. A test of listings, not
dwellings: a dwelling with two listings counts twice, and a combo listing
counts on top of its component listings. `est_listing_frehm.is_freh` on the
site, NULL until a listing has 365 past nights on record.
_Avoid_: commercial STR, full-time STR, ghost hotel, lost unit

**FREHM**:
FREH modified: the FREH test over the past nights on record, up to the
last 365, with both thresholds scaled to that many nights. No answer below
28 nights. Equal to FREH at 365 nights. `est_listing_frehm.is_frehm` on
the site, one row per listing per model, with the counts the test reads
and the reason in words (`frehm_reason`). A dwelling has its own answer
(`dwelling_frehm`): the same test on its nights with guests, unsold and closed, so one
listed twice counts once.
_Avoid_: FREH (for this), provisional FREH, estimated FREH
