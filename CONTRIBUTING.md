# Contributing

Every name in this repo — table, column, identifier, comment, UI string —
comes from [docs/TERMINOLOGY.md](./docs/TERMINOLOGY.md). Read it before adding a concept, and
add the term there before using it. For how the sources fit together and
what the data can't tell, read [docs/methodology.md](docs/methodology.md)
first; this file covers how the code does it.

## Setup

```sh
pnpm install
```

The workspace packages share the compiler options in `tsconfig.base.json`:

| package | does | runtime dependencies |
| --- | --- | --- |
| `packages/cli` | the one command line, `anchorage-housing scrape <airbnb\|licenses\|parcels\|state-business\|permits\|voters\|facebook\|hud>`, `anchorage-housing names`, `anchorage-housing dwellings` and `anchorage-housing db` | `airbnb-scraper`, `licenses-scraper`, `parcels-scraper`, `state-business-scraper`, `permits-scraper`, `voters-scraper`, `facebook-import`, `hud-scraper`, `entities`, `dwellings`, `db`, `utils` |
| `packages/airbnb-scraper` | the Airbnb scrape over [airbnb-dlp](https://github.com/NickCrews/airbnb-dlp): decides what is fetched and stored, writes, checks | `db`, `airbnb-dlp`, `utils` |
| `packages/licenses-scraper` | the license scrape over `licenses-client` and `muni-gis-client`: chooses which license ids to read, geocodes, writes, checks | `db`, `licenses-client`, `muni-gis-client`, `utils` |
| `packages/state-business-scraper` | the State of Alaska scrape from the Division of Corporations' database downloads: downloads them, checks them, replaces `state_business_licenses`, `state_entities` and `state_entity_officials` | `db`, `utils` |
| `packages/hud-scraper` | the HUD scrape: Fair Market Rents for every Alaska borough and census area from the HUD User API, checked, replacing the years read in `hud_fair_market_rents` | `db`, `utils` |
| `packages/voters-scraper` | the State of Alaska voter list load from the Division of Elections' CSV: reads it, checks it, replaces `state_voters` | `db`, `utils` |
| `packages/names` | the review files in `curated/names/`: reads, checks and appends them, loads them into the `curated_` tables, and lists proposals | `db`, `utils` |
| `packages/dwellings` | the resolver, which works out the dwelling of each record, and the reviewed facts in `curated/dwellings/`: reads, checks, writes and loads them | `db`, `utils` |
| `packages/parcels-scraper` | the parcel scrape from anchorage-property's published database: reads it, checks it, gives each parcel its community council, replaces `property_parcels` | `db`, `muni-gis-client`, `utils` |
| `packages/permits-scraper` | the permit scrape: chooses which monthly permit reports to read, checks each against its totals, writes | `db`, `permits-client`, `utils` |
| `packages/facebook-export` | the Facebook export bundle format and its DuckDB SQL validator, the contract with the separate Facebook scraper | `db`, `utils` |
| `packages/facebook-parser` | what each Facebook post offers: the instructions for reading posts, and the committed readings | `utils` |
| `packages/facebook-import` | the Facebook import: validates bundles, looks up each post's reading, strips personal information, checks, geocodes, replaces the `facebook_` tables | `db`, `facebook-export`, `facebook-parser`, `muni-gis-client`, `utils` |
| `packages/price-model` | rent and sale estimates from Facebook, HUD and parcels, with every setting changeable at runtime; runs in Node and the browser | `db` |
| `packages/booking-model` | estimates of bookings, occupancy, earnings and FREHM from Airbnb calendars, and what a listing's records say of its registration and owner, as SQL, and their backtest; runs in Node and the browser | `utils` |
| `packages/registration-problems` | which active listings have a registration problem and why, as SQL and rules; runs in Node and the browser | none |
| `packages/db` | the DuckDB schema (Drizzle), its migrations, the views, and the connection | `utils`, `@duckdb/node-api`, `drizzle-orm`, `@duckdbfan/drizzle-duckdb` |
| `packages/licenses-client` | fetches and parses the Muni's CityView license pages, and finds the newest license id | `utils` |
| `packages/permits-client` | lists Development Services' monthly building permit reports and parses each PDF | `utils`, `pdfjs-dist` |
| `packages/muni-gis-client` | queries the Muni's ArcGIS services: feature layers, the address geocoder, community councils | `utils` |
| `packages/utils` | dates, CSV, the git commit, logging, check results, concurrency, request pacing and retries, `fetch`, the Muni's boundary | none |
| `packages/ui` | the site at anchoragehousing.info: the map explorer, the reports, and the pages that explain the methods | `utils`, `booking-model`, `price-model`, `registration-problems`, SQLRooms (DuckDB-WASM, deck.gl), Recharts, React |
| `packages/worker` | the Cloudflare Worker at anchoragehousing.info: the site, the database file, and the SQL MCP server at mcp.anchoragehousing.info | `sql-server`, MCP TypeScript SDK, Wrangler |
| `packages/sql-server` | read-only DuckDB query service that runs in a Cloudflare Container behind the MCP server | DuckDB |

A source that takes work to read is split in two. A client works in memory: it returns typed
records and never touches DuckDB, so it can be tested and debugged without a
database. Airbnb's client is the airbnb-dlp package, maintained in its own
repository with its own tests and live checks against airbnb.com; the Muni's
are `licenses-client`, `muni-gis-client` and `permits-client`. A `*-scraper` package
decides what is stored, writes it and checks it; none imports another. A source
that is a file or a simple API, such as anchorage-property's published database,
has no client: its scraper reads it directly.
`packages/cli` is the only entry point and holds no logic of its own.

Nothing is compiled. Each package exports its sources
(`"exports": {"./*": "./src/*.ts"}`, imported as
`@anchorage-housing/utils/dates`), relative imports use their real `.ts`
extension, and Node strips the types when it runs them. For the same reason
`erasableSyntaxOnly` is on: no enums, namespaces, or parameter properties.
`pnpm typecheck` is the only type check.

## Running

```sh
pnpm scrape airbnb         # Airbnb; writes data/anchorage_housing.duckdb
pnpm scrape airbnb --verbose --db /tmp/scratch.duckdb
pnpm scrape licenses       # the Muni's license pages, same database
pnpm scrape licenses --read-budget-seconds 60 --geocode-budget-seconds 30 --db /tmp/scratch.duckdb
pnpm scrape parcels        # anchorage-property's current parcels, same database
pnpm scrape parcels --verbose --db /tmp/scratch.duckdb
pnpm scrape state-business # Alaska business licenses, corporations and their officials, same database
pnpm scrape permits        # the Muni's monthly building permit reports, same database
pnpm scrape voters --source packages/voters-scraper/voter_lists/voterlist20260408.csv.gz  # the statewide voter list
pnpm scrape hud            # HUD's Fair Market Rents for Alaska; needs HUD_API_TOKEN in .env
pnpm scrape facebook       # every export bundle in data/private/facebook/exports/
pnpm readings unread       # list the Facebook posts nobody has read yet; see "The Facebook import"
pnpm scrape facebook --save packages/facebook-import/tables  # and save the published tables, to commit
pnpm model evaluate        # cross-validate the price model on the database
pnpm names --help       # review who names are; see "People and organizations"
pnpm dwellings --help      # work out the dwelling of each record and record facts; see "Dwellings"
pnpm scrape --help         # every source's options
```

The default `--db` is resolved from the CLI's source file, so it is the repo's
`data/anchorage_housing.duckdb` from any working directory.

Every scrape ends with its data-quality checks and exits non-zero if an
error-severity check fails; the log names which one. `--verbose` logs
passing checks too.

### Changing the schema

The tables are defined with Drizzle in `packages/db/src/schema.ts`. Every run
opens the database with `connect` (`packages/db/src/connect.ts`), which
applies the migrations in `packages/db/drizzle` that the database has not
recorded and rejects any table that differs from what the migrations create or
that the schema does not declare. The migrations create the views too. A run
against an empty database creates everything.

A table's name starts with its source (`airbnb_`, `muni_str_`,
`muni_license_`, `muni_address_` for the Muni's geocoder, `muni_permit_`
for Development Services' permit reports, `property_` for
anchorage-property, `state_` for the State of Alaska, `facebook_`, and `hud_`
for HUD), so a new source gets a new prefix. Views have none.

To change a table:

1. Edit `schema.ts`. Add a column at the end of its table: `appendRows`
   writes values in declared order.
2. Run `pnpm --filter @anchorage-housing/db generate --name <change>`.
3. Read the generated SQL. drizzle-kit writes Postgres DDL, which DuckDB
   mostly accepts; it quotes a struct type (`"STRUCT(a VARCHAR)"[]`), which
   DuckDB reads as a type name, so remove those quotes.
4. Fix the type errors `pnpm typecheck` reports in the views that use the
   column, then write their migration as described below. A view's column
   types are fixed when it is created, so a changed table column can need
   this even when no view's definition changes.
5. Run the tests. `packages/db/test/connect.test.ts` builds a database from
   the migrations.

The deploy that follows the merge applies the migration to the production
database; run `pnpm db migrate` for your local copy.

To **rename** a column, hand-write the migration instead: drizzle-kit reads a
rename as a drop and an add, which would discard the archive.
`0001_ubiquitous_language.sql` is the worked example — `ALTER TABLE … RENAME
COLUMN` keeps each column's position, which `appendRows` depends on. Edit
`schema.ts` and `meta/<n>_snapshot.json` to match, add the `_journal.json`
entry, and cover it the way `connect.test.ts` covers 0001: seed a database
from `0000_baseline.sql` under the old names and assert the rows survive.

The views are Drizzle views in `packages/db/src/views.ts`, `nameViews.ts`
and `dwellingViews.ts`, written with the helpers in `query.ts`. A definition
refers to column and view objects (`${propertyParcels.parcelId}`), so renaming
or removing a column is a type error in every view that uses it. Do not type a
table or column name into a string; `test/views.test.ts` finds one that is.

To add, change, rename or remove a view:

1. Edit its definition. Export it from one of those three files.
2. Run `pnpm --filter @anchorage-housing/db generate-views --name <change>`.
   It compares the views the migrations create with the definitions and writes
   a migration that drops the views no longer defined and recreates each
   changed view and every view that reads it.
3. Run the tests. They fail while the migrated views differ from the
   definitions, which also happens when a constant a view interpolates
   changes: a migration holds the value it was generated with.

Do not edit a migration that has been merged: a database that recorded it does
not run it again.

### Dependencies

The scrapers and the database keep third-party runtime dependencies few:
`airbnb-dlp`, `@duckdb/node-api`, `drizzle-orm` and `@duckdbfan/drizzle-duckdb`,
which adapts Drizzle's Postgres support to DuckDB, `node-html-parser` for the
license pages, and `pdfjs-dist`, Mozilla's PDF.js, for the permit reports. The site and the Worker
have their own, in the table above.

Arguments are parsed with `node:util.parseArgs`.

## Sources

Each source's package README says what its scrape reads, what it stores,
its checks and its tests:

| source | package |
| --- | --- |
| Airbnb | [`packages/airbnb-scraper`](packages/airbnb-scraper/README.md) |
| the Muni's CityView license pages, geocoded | [`packages/licenses-scraper`](packages/licenses-scraper/README.md), over [`licenses-client`](packages/licenses-client/README.md) and [`muni-gis-client`](packages/muni-gis-client/README.md) |
| anchorage-property's current parcels | [`packages/parcels-scraper`](packages/parcels-scraper/README.md) |
| the State of Alaska's business licenses and entities | [`packages/state-business-scraper`](packages/state-business-scraper/README.md) |
| Development Services' monthly permit reports | [`packages/permits-scraper`](packages/permits-scraper/README.md), over [`permits-client`](packages/permits-client/README.md) |
| the statewide voter list | [`packages/voters-scraper`](packages/voters-scraper/README.md) |
| HUD's Fair Market Rents for Alaska | [`packages/hud-scraper`](packages/hud-scraper/README.md) |
| Facebook housing posts | [`packages/facebook-import`](packages/facebook-import/README.md); see [below](#the-facebook-import) |

Every scrape reads its source before touching the database, then writes in
one transaction (the license scrape's geocoding pass in a second, after the
first). DuckDB autocommits each statement, so without the transaction a
crash during the writes would leave a partial write that every query reads
as complete. A run therefore writes everything or nothing. A failed run's
row in its run log is written after the rollback, so it is kept. Each
scraper's README says what a failed request does to its run.

Some sources sit behind Cloudflare, which can refuse a network the scrape
runs from; see [docs/scraping-cloudflare.md](docs/scraping-cloudflare.md).

## The Facebook import

`pnpm scrape facebook` reads export bundles from
`data/private/facebook/exports/`, which is git-ignored: a bundle holds
names and full post text and is never committed or published. The bundle
format and its validator are in
[`packages/facebook-export`](packages/facebook-export/README.md); the
Facebook scraper is a separate project that writes bundles to that spec.
What the import publishes, and the privacy checks that stop it, are in
[`packages/facebook-import`](packages/facebook-import/README.md). To publish
an import, run it with `--save packages/facebook-import/tables` and commit the files in
[`packages/facebook-import/tables/`](packages/facebook-import/tables/README.md).

What each post offers is a **reading**, committed in
[`packages/facebook-parser`](packages/facebook-parser/README.md) under a hash
of the post's text. Agents write the readings, so a new bundle needs only its
new texts read:

1. Put the bundle in `data/private/facebook/exports/`.
2. `pnpm readings unread` writes the posts without a reading to batch files in
   `data/private/facebook/unread/`.
3. Have agents (a small, cheap model is enough) read the batches as
   [`INSTRUCTIONS.md`](packages/facebook-parser/INSTRUCTIONS.md) says. Each
   writes `<batch>.jsonl` beside its `<batch>.txt`. Several can work at once.
4. `pnpm readings check` lists answers that are missing, malformed, or give a
   price or address the text lacks. Compare a sample with the posts too.
5. `pnpm readings add` adds the answers to the readings.
6. `pnpm scrape facebook --save packages/facebook-import/tables`, then commit
   the readings and the tables.

## The price model

[`packages/price-model`](packages/price-model/README.md) is the only place
the Facebook, HUD and parcel data are combined into estimates. Every filter
and threshold is a field of `ModelSettings`, so the site's prices report
can change one and re-fit in the browser, and `pnpm model` runs the same
code in Node:

```sh
pnpm model evaluate                       # cross-validated errors
pnpm model rent --bedrooms 2 --area spenard
pnpm model sale --parcel 00103211000
```

## People and organizations

The sources only name people and organizations (companies, trusts, governments,
nonprofits): a parcel's owner of record, a registration's registrant, a
license's licensee, a host. Rules link the names that can be only one person or
company, and a reviewer, a person or an agent, records who the others are. The
proposal views suggest who to look at next. Terms are in
[TERMINOLOGY.md](docs/TERMINOLOGY.md#who-is-involved), views in
[tables.md](docs/tables.md#people-and-organizations).

An id says where it comes from:

| id | who |
| --- | --- |
| `psnvoter<voter id>` | a voter on the State's list |
| `psnmanual<uuid>` | a person who is not on it, or not yet found on it |
| `orgstate<entity number>` | a company with a filing at the State |
| `orgmanual<uuid>` | an organization with none, such as a trust |

### The files

`curated/names/` holds what reviewers found. Each row is one fact, edited in
place; git has its history. To undo one, delete its row. Every file ends with
`decided_on,decided_by,note`, except the last. In all of them, `linked_id` is a
person or an organization.

- `people.csv`: `person_id,name`. Everyone with a `psnmanual` id has a row, and
  so has a voter whose row says how a reviewer knows who they are, or gives a
  `name` to show instead of the voter list's. A couple is two people.
- `orgs.csv`: `org_id,kind,name`, the same for organizations. `kind` is
  `company`, `trust`, `government` or `nonprofit`. A trust is named as people
  write it, `Nathan & Wendy Tueller Revocable Trust`, without the trustees the
  Muni's owner name adds: they are people of their own, with `trustee_of`.
- `host_links.csv`: `host_id,linked_id,verdict`. Who a host is.
- `cohost_links.csv`: `host_profile_id,linked_id,verdict`. Who a co-host with no
  `host_id` is. It covers their host account too, once they have one.
- `name_links.csv`: `name_key,address_key,linked_id,verdict,example_name,example_address`.
  Who a name in any other source is. It is about an evidence key, not a record,
  so it covers every mention with that key, including those later scrapes add.
  An empty `address_key` covers the name at any address.
- `ignored_names.csv`: `name_key`. Names that name nobody: `Airbnb`, `NA`.
- `org_relations.csv`: `linked_id,relation,org_id,verdict`. What a person or an
  organization is to an organization.
- `mail_drops.csv`: `address_key`. Addresses that unrelated people share.
- `former_ids.csv`: `former_id,linked_id`. Ids no longer used, so that old links
  to the site still work.

`verdict` is `is` (this one alone), `includes` (this one among others, as
`SMITH JOHN & JANE` names two people) or `is_not`.

`pnpm names load` checks the files, copies them into the `curated_`
tables and applies the rules; a file that fails a check changes nothing. Every command that reads
the database loads first. The key functions are `nameKeySql` and
`addressKeySql` in `packages/db/src/nameViews.ts`. Changing them changes the
keys in the files; `name_facts_unmatched` lists the rows left without a mention.

### The rules

Each `pnpm names load` works out `derived_name_links` afresh, after the files:

- `one_filing`: exactly one company at the State has the name. Alaska requires
  distinguishable names.
- `one_voter`: exactly one voter has the name and lives or gets mail at the
  address. The name must hold their first name, or a nickname of it, and surname,
  and nothing but those and their middle name or its initial. The street type can
  differ, as `Rd` for `St`, and either can lack a `Jr` or `Sr`. When several voters
  fit, the one with the address, name and suffix as written is taken, and a tie
  links nobody: a father and son at one address, for a name that says neither.
- `each_voter`: the same for each person in a name that lists several, such as a
  couple on a deed. Those it does not find are kept in `unlinked_people`. The name of
  a trust or company is linked only when all it lists are found.
- `only_voter`: the owner of a listing's parcel is the only voter in Alaska with
  their name, when the listing's host or co-host has their first name, and the owner gets mail in
  Alaska.
- `owner_registered`: a registrant is an owner of the parcel they registered. The
  name they gave holds the owner's first name, or a nickname of it, and surname, or is the trade name of
  the one State licensee who is that owner. A trade name has to lead to the
  owner of every parcel registered under it whose owner is known.
- `host_first_name`: a host or co-host is the one person with their first name, or
  a nickname of it, among the owners and registrants behind their listings, or else a voter with an
  owner's surname at the owner's mailing address. They have to be behind at least
  half of the listings.

Each builds on the links before it, the reviewed ones included. Nicknames are in the
`nicknames` table, from the `nicknames-curated` package; compare first names with
`sameFirstNameSql`, not a list of your own.

What a reviewer recorded outranks them all, `is_not` included. A mail drop is no
evidence of a person. A voter whose residence is `PRIVATE` is matched by the
mailing address the list gives, and **nothing infers their home**: the site gives the
State House district the list gives and no closer. Do not use
their precinct or a parcel they own as evidence of a home, and do not say in a
note, which is public, which address agrees.
A voter or company known only from a State license is left out, as it has no
known tie to housing here. `linkNamesSql` in `packages/db/src/nameViews.ts` has
the rules, and the `rule` column of `name_links` says what made each link.

### Combined owners

The rules above link a name to one person or company. To count how many dwellings
an owner has, `pnpm names load` then works out `derived_combined_owners` for every
parcel (`packages/names/src/owners.ts`): which parcels have one owner, though the
names on them differ. Parcels are joined when any of these holds, and so are those
joined through others:

- `same_name`: a company's name, or a person's of several words, at any address.
- `same_name_and_address`: any name at one mailing address, or two that begin
  alike there.
- `linked`: `name_links` leads to one person, organization or owner group.
- `state_filing`: the State's filings give both companies an owner in common, or
  give a company the other parcel's owner. Limited partners, managers and
  registered agents do not count.
- `shared_office`: companies at one mailing address, most of which the other rules
  give one owner.

A wrong link in `curated/names/` or a missing mail drop there can join two owners, so
fix those first. After a change, look through the largest owners' names.

### Reviewing

```sh
pnpm names stats                        # linked and unlinked mentions by source and role
pnpm names propose --council Girdwood   # unlinked keys, STR mentions first, with who they might be
pnpm names decide --name-key 'LLC SMITH' --any-address --new-kind company --new-name 'Smith LLC' --by nick
pnpm names decide --name-key 'JOHN SMITH' --address-key '123 MAIN ST 99501' --id psnvoter1234 --by nick
pnpm names decide --name-key 'JANE JOHN SMITH' --any-address --id psnvoter1234 --includes --by nick
pnpm names decide --name-key 'JOHN SMITH' --address-key '123 MAIN ST 99501' --id psnvoter1234 --not --by nick
pnpm names relate psnvoter1234 member_of orgstate5678 --by nick
pnpm names mail-drop '3705 ARCTIC BLVD 99503' --by nick --note 'mailbox store'
pnpm names merge psnmanual0a2f... psnvoter1234 --by nick  # the two are one person
pnpm names apply links.jsonl --by claude # many at once, for an agent
```

`propose --json` prints the proposals for an agent to review; `apply` takes
one JSON object per line, with `new: {ref, kind, name}` to record someone new
that later lines refer to by `ref`.

An agent reviewing proposals records itself in `--by`, so its links can
be audited or reverted as a set. Prefer leaving a key unlinked to guessing:
an unlinked key stays in the backlog, a wrong link hides there.
[`docs/research/entities/review_girdwood.py`](docs/research/entities/review_girdwood.py)
is the first such review, with its rules, and
[`review_accounts.ts`](docs/research/entities/review_accounts.ts) finds the voters
behind hosts and co-hosts from licensees, company officials and addresses.

### Professional licenses

The state's professional license list is worth checking when a name leads
nowhere. It is not in the database: only a reviewer needs it. It has the
name, status and address of every nurse, real estate agent, barber and other
license holder, and sometimes the name a person goes by: license 114508,
`Phung (Crystal) Lam`, is how the Airbnb host Crystal was identified.
Search it by surname, or by the mailing address of an owner or company:

```sh
curl -sL https://www.commerce.alaska.gov/cbp/main/dbDownload/ProfessionalLicenseDownload | grep -iE '545 W\.? FIREWEED'
```

The file is about 16 MB and 97,000 rows. Addresses are as the holder wrote
them, so match loosely. Give the license number in the link's `note`.

### Voters

A person on the State's voter list has the voter's id, and the residence on the
list (`person_voters`) is where they live. Someone recorded under a `psnmanual`
id may be on it too:

```sh
pnpm names voters --evidence            # people with STR mentions first, with candidate voters
pnpm names voters --id psnmanual0a2f... --json
```

`voters --json` prints one object per person: their names, mailing addresses
and parcels as their linked mentions give them, and their `candidates`, each
with `evidence`, `middle_name_agrees` and a `decision` object that `apply` takes
as a line, to make the two one (`merge`). A voter whose residence or mailing
address is one the person's mentions give, or whose residence is a parcel they
own, is good evidence; a name alone is not, however rare. To rule a voter out,
`decide --not` on the voter's key. `decide` and `apply` refuse a key that no
mention or voter has, and an id the State does not.

## Dwellings

Terms are in
[TERMINOLOGY.md](docs/TERMINOLOGY.md#dwellings), tables and views in
[tables.md](docs/tables.md#dwellings).

The **resolver** (`pnpm dwellings resolve`) reads the sources and the
**facts** in `curated/dwellings/`, works out which dwelling each registration
and listing belongs to, and writes the result over `dwelling_links`. It keeps
nothing between runs: the same sources and facts give the same links and ids.
It runs after the airbnb, licenses and parcels scrapes, and in `dwellings.yml`
after a push to `curated/dwellings/`. The rules are described at the top of
`packages/dwellings/src/resolve.ts`.

A fact says something the sources do not, or get wrong. Each is one row,
edited in place; git has its history. To undo one, delete its row. Every file
ends with `decided_on,decided_by,note`, and the notes are public.

- `listing_dwellings.csv`: `listing_id,parcel_id,unit`, where a listing is.
  One that rents out several dwellings has a row for each.
- `registration_dwellings.csv`: `registration_id,parcel_id,unit`, where a
  registration is.
- `listing_registrations.csv`: `listing_id,registration_id,verdict`, whether a
  registration covers a listing (`is` or `is_not`), whatever the listing
  shows. At most one is the one that covers it.
- `dwellings.csv`: `parcel_id,unit`, a dwelling no listing or registration
  shows.

`unit` is what tells the dwelling from others on its parcel, in capitals: its
unit (`A`), its own street address where the parcel is at another (`1327
MEDFRA ST`), or a short name (`LOFT`). Give the same dwelling the same unit in
every file: it is part of the dwelling's id. Leave it blank when only the
parcel is known.

Two files are about lodgings, and `lodging_decisions.csv` is edited only by
appending:

- `lodgings.csv`: `lodging_id,name,lodging_kind,parcel_id,decided_on,decided_by,evidence`,
  a hotel, motel, inn, hostel or other lodging on its parcel. Its evidence
  must be independent of the Airbnb title: a state business license at the
  address, the owner of record, the parcel's land use.
  `pnpm dwellings lodging-id` prints a new id.
- `lodging_decisions.csv`: `decided_on,decided_by,source,source_id,verdict,lodging_id,note`.
  `source` is `host` when every listing of the host is in the lodging, else
  `listing`. `is_not` names no lodging, and undoes a wrong decision or a
  wrong Airbnb type. A listing in a lodging is not a dwelling and is not
  expected to show a registration.

```sh
pnpm dwellings stats                                  # dwellings by STR status, records by rule, conflicts
pnpm dwellings conflicts --kind several_whole_listings
pnpm dwellings show dwlparcel00108335000_A            # a dwelling and the records linked to it
pnpm dwellings place listing 53815925 00108335000_A --by nick --note "the photos show unit A"
pnpm dwellings place registration STR20260959 00108335000_LOFT --by nick
pnpm dwellings cover 53815925 STR20260959 --by claude --note "same name and photos"
pnpm dwellings cover 53815925 STR20261717 --not --by nick
pnpm dwellings check                                  # the files, and records in them the database lacks
```

A dwelling's id is made from what identifies it, so it changes when we learn
more: `dwllisting53815925` becomes `dwlparcel00108335000_A` once the unit is
known. On the site, an old id leads to where its listing or registration is
now, or to its parcel.

The site's explorer, `/explore/dwellings` in `pnpm dev`, shows every
dwelling, listing, registration, parcel, host, person and organization with their links.
A dwelling's id is in the page's address while its dialog is open.

## Inspecting the database

```sh
duckdb data/anchorage_housing.duckdb
```

or run queries from [`docs/policy_questions.sql`](docs/policy_questions.sql).

## CI

[`check.yml`](.github/workflows/check.yml) runs `pnpm typecheck`, `pnpm lint` and
the tests of `pnpm test:datacenter`, split over several jobs, on every pull
request and every push to `main`. That includes tests against live services, so
an outage at one can fail it. The HUD tests need the `HUD_API_TOKEN` secret,
which GitHub withholds from pull requests by forks and Dependabot; the check
skips them there. A failure does not stop a deploy.

Each upstream source has its own workflow, schedule and outage issue, so a
broken source stops only its own updates:

| workflow | source | runs (UTC) | outage issue |
| --- | --- | --- | --- |
| [`licenses.yml`](.github/workflows/licenses.yml) | the Muni's CityView license pages (`pnpm scrape licenses`) | 08:00 | License scrape is failing |
| [`airbnb.yml`](.github/workflows/airbnb.yml) | Airbnb (`pnpm scrape airbnb`) | 12:00 | Airbnb scrape is failing |
| [`parcels.yml`](.github/workflows/parcels.yml) | anchorage-property's current parcels (`pnpm scrape parcels`) | 16:00 | Parcel scrape is failing |
| [`state-business.yml`](.github/workflows/state-business.yml) | Alaska business licenses and entities (`pnpm scrape state-business`) | 20:00 Mondays | State business scrape is failing |
| [`permits.yml`](.github/workflows/permits.yml) | Development Services' monthly permit reports (`pnpm scrape permits`) | 17:00 | Permit scrape is failing |
| [`names.yml`](.github/workflows/names.yml) | `curated/names/` (`pnpm names load`) | on a push to `main` that changes `curated/names/` | Loading names is failing |
| [`dwellings.yml`](.github/workflows/dwellings.yml) | `curated/dwellings/` (`pnpm dwellings resolve`) | on a push to `main` that changes `curated/dwellings/` | Loading dwellings is failing |
| [`hud.yml`](.github/workflows/hud.yml) | HUD's Fair Market Rents (`pnpm scrape hud`), with the `HUD_API_TOKEN` secret | 21:00 on the 3rd of each month | HUD scrape is failing |
| [`voters.yml`](.github/workflows/voters.yml) | the statewide voter list (`pnpm scrape voters`) | on a push to `main` that changes `packages/voters-scraper/voter_lists/`, or by hand | none: whoever runs it sees the result |
| [`facebook.yml`](.github/workflows/facebook.yml) | `packages/facebook-import/tables/` (`pnpm scrape facebook --load`) | on a push to `main` that changes `packages/facebook-import/tables/`, or by hand | none: whoever runs it sees the result |

Each first runs `pnpm typecheck` on `packages/cli` and the packages it
imports, so a type error fails before any request.

All of them write the one production database, `anchorage_housing.duckdb` in
the `anchorage-housing` R2 bucket. Runners are ephemeral, so each run
downloads it, writes its own tables, and uploads it if its checks pass. They
share the concurrency group `db-write`, so one waits for another rather than
uploading over its writes. The group sets `queue: max`, without which GitHub
keeps one pending run and cancels the rest; a new workflow that writes the
database must use the same three settings. The schedules are spread to keep a
run from waiting behind another.

The site and the MCP server read that same file, so a source's data is live
once its run succeeds. The table of sources on the site's homepage reads the `source_freshness` view, which has each
source's latest successful run. Two more workflows use the file:

- [`deploy.yml`](.github/workflows/deploy.yml) deploys the code to
  <https://anchoragehousing.info> on every push to `main`. If the commit has
  migrations the production database lacks, it first applies them, in
  the `db-write` group, so that deploy waits for any running scrape. The live
  site runs its old code between the two steps, so removing or renaming a
  column or view it queries breaks it for the few minutes until the deploy
  finishes.
- [`backup.yml`](.github/workflows/backup.yml) runs daily at 06:00 UTC and
  copies the database to a `backup-YYYY-MM-DD` GitHub release when the newest
  backup is 7 or more days old; a manual run always makes one. The rule keys
  on the newest backup, not the weekday, so a failed backup is retried the
  next day. It only reads the database, so it is not in `db-write`.

Backups are kept indefinitely, each the size of the database. GitHub puts no cap on total release storage, only 2 GiB per asset,
and an old backup is often the only copy of history from before a breaking
schema change. R2 keeps no old versions, so a backup is also the only way back
from a bad publish.

A failed run opens its workflow's outage issue ("Weekly database backup is
failing" for backups), labelled `cron-down`, or comments on it if it is
already open; the next successful run of the same workflow closes it. Every
scheduled workflow uses the one label, and the title tells their issues
apart. If R2 has no database, each source workflow fails unless
dispatched with `start_fresh=true`.

The steps the workflows share are composite actions in `.github/actions/`:
`restore-db` (download from R2), `publish-db` (compact, then upload to R2) and
`outage-issue` (open or close the workflow's outage issue).

`publish-db` compacts because DuckDB files do not shrink: a table a scraper
replaces leaves free space behind, which every download would carry. `pnpm db
compact` rewrites the file and checks the copy before replacing it.

The workflows read and write R2 with the repository secrets
`CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`, the same ones the deploy
uses; see [`packages/worker`](packages/worker/README.md#deploying). `gh` uses the
automatic `GITHUB_TOKEN`.

### When the published database has an incompatible schema

Every run fails with `LegacySchemaError` until someone:

1. Downloads the database and publishes it as its own GitHub release, named
   for the schema it holds (e.g. `archive-<date>`).
2. Deletes it from R2, which takes the site's data and the MCP server down
   until the next step finishes:
   `pnpm --filter @anchorage-housing/worker exec wrangler r2 object delete anchorage-housing/anchorage_housing.duckdb --remote`
3. Starts over: `gh workflow run airbnb.yml -f start_fresh=true`

## Design decisions

- **Store what the sources said; derive the rest in views.** What a source
  said is never edited. Versions, first and last dates, cleaning and joins are views over
  what the sources published, so a bug in them is fixed by editing a view.
  This matters because the published `.duckdb` is the only copy of the
  archive. Where a scraper replaces rows or stores a value it derived (a
  geocode's community council), its README says so and why.
- **Estimates live outside the database.** Revenue, occupancy and
  booked-or-blocked are interpretations of the calendar and quotes, with
  tunable rules (`DEFAULT_ASSUMPTIONS`). The site builds them in
  the browser with `packages/booking-model`, from the published tables, so changing a rule
  needs no migration and the database keeps only what the sources said.

## Tests

```sh
pnpm test             # vitest, every package, one package at a time
pnpm test:datacenter  # the same, for CI and cloud sessions (see below)
pnpm typecheck
pnpm lint
```

`pnpm lint` also fails if there is a `CLAUDE.md`: guidance for agents belongs in
this file, with everyone else's.

Open a database in a test with `connectTest`, not `connect`: it copies a
migrated empty one instead of applying every migration again. If the code under
test opens the database itself, make the file first with `createTestDatabase`.

`pnpm test` runs one package at a time: each package's vitest already runs
its files in parallel, and the DuckDB tests are CPU-bound, so running
packages side by side only makes each test slower, past vitest's 5 s limit.

Fetching is injected, so most tests run offline. Each package's README
says what its tests cover, which of them need the network, and what to
inject to test without it.

Tests carry tags, defined in `vitest.tags.ts`, which every package's vitest
config uses:

| tag | meaning |
| --- | --- |
| `network` | makes requests to a live service |
| `blocks-datacenter-ips` | that service refuses datacenter IPs, e.g. with a Cloudflare 403 |
| `hud-api-key` | needs `HUD_API_TOKEN` |

Run everything on your own computer. In CI and in cloud Claude Code sessions,
run `pnpm test:datacenter`, which skips `blocks-datacenter-ips`. To work
offline, pass a filter: `pnpm test --tags-filter='!network'`.
