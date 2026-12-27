# Anchorage Housing site

The site at <https://anchoragehousing.info>: a map explorer, dashboards and
reports on `anchorage_housing.duckdb`, one database of housing in the Muni
combined from many sources and updated daily. Queries
run in the browser with
[DuckDB-WASM](https://duckdb.org/docs/api/wasm/overview), through
[SQLRooms](https://sqlrooms.org)' DuckDB connector; there is no server.

## Pages

| Path | Page |
| --- | --- |
| the site's root | the homepage: what the project is, and a card for the explorer and each dashboard and report |
| `/explore/<type>` | the explorer, with that record type's table open: `listings`, `dwellings`, `registrations`, `parcels`, `hosts`, `people`, `companies`, `filings` or `voters` |
| `/dashboards/<slug>` | a dashboard |
| `/dashboards/registrations` | the listings with a registration problem, below. `#case-53815925` after it opens that listing's case, and `#about` explains the page |
| `/reports/short-term-rentals` | the short-term rentals report, below. `#q3` after it opens the third section |
| `/reports/owners-and-operators` | the short-term rental owners and operators report, below |
| `/reports/example-rules` | how many dwellings example rules would affect, [below](#the-example-rules-page) |
| `/reports/tax-incentive` | what a tax incentive to rent long-term would do, [below](#the-tax-incentive-page) |
| `/reports/prices` | how rents and sale prices are estimated: [`packages/price-model`](../price-model/README.md) explained step by step, an estimate for any parcel, and the offers behind it |
| `/about` | the sources, how to use the database with an AI agent (`/about#ai`), what is estimated, privacy and contact |
| `/how-we-estimate` | how bookings and earnings are estimated and tested, with interactive figures |
| `/admin/linkage` | how much of each kind of link is made, whether the runs that make them work, and what is left to review; nothing on the site links to it |

`src/router.tsx` maps these paths to pages with TanStack Router. The site is
static files, so whatever serves it must return `index.html` for any path that
is not a file, as the Worker, `pnpm dev` and `pnpm preview` do.

`?open=listing:53815925~host:21511476` after any page's path opens those
records' dialogs over it, the last on top, so every dialog has a permalink.
Following a linked record adds a dialog; Esc, or the back button, returns to
the one under it, and the page beneath keeps its filters.

`?from=host:21511476&via=listing_ids` on an explorer table shows only the
records that field of that record links to. A profile's "Open in table" links go
there.

## The workspace

The explorer, the dashboards and the reports show data with the same parts,
in `src/workspace/`:

- A **view** (`view.ts`) is a table with the reader's filters, search and
  sort. The map, grid and charts of a table share its view, so a filter set in
  any of them applies to all. A column has one filter (`queries/filters.ts`), which its
  header menu, its chart and the map legend all set. A chart counts rows under
  every filter but its own column's, so its other bars stay clickable.
- `LayerMap` draws views as layers: outlines (parcels only) or points colored
  by a column, a heat map, or a total per community council. Pointing at
  a mark shows its record's card, the one profiles use (`MapCard.tsx`), and clicking
  it opens the record. A source without a record type lists its card's columns in
  `card`. A parcel without a shape in the database is a point.
  Dwellings, registrations and listings at one spot are set out around it in
  rings, 5 meters apart, so they come apart up close (`records_spots`).
- `Grid` shows categories as filled tags and linked records as bordered badges
  with their type's icon. Each column's header sorts and filters, explains the
  field, and holds a small chart of the column that filters too. Dragging a
  header moves the column and dragging its right edge resizes it; the browser
  remembers both for each table (`columnLayout.ts`), and a header's menu resets them.
  Right-clicking a cell filters the table to its value (`CellMenu.tsx`). A value
  that is missing or zero says why, from `empty` and `zero` in `records/types.ts`.
- A company's or trust's badge holds the badges of its owners, trustees and
  managers, each under the word for its role (`records/Badge.tsx`), three levels deep in a profile and two in a cell; a
  company at the last level says how many are behind it. The badge of a host, a State filing
  or a voter record holds the person or company it stands for, which is not counted as a level.
  A column with `closed` leaves out who is behind its records. A solid outline is a record the
  name is matched to. A dashed one is a name from a source, holding whom the State's
  filing names; it opens nothing, and a column's `unlinked` says where it comes from.
- `charts.tsx` charts a column as bars or a histogram, in the headers and in
  the charts panel; clicking a bar or dragging across the histogram filters.
  A link column's header histogram counts rows by how many records each links to.
- `palette.ts` gives each category value one color, used by its tag, its bars
  and its marks on the map. Filtering never recolors anything.
- `hover.ts` holds the record under the pointer. The map rings it,
  or for a host, person or company all of its records, each in the color of its
  type (`Highlight.tsx`), and the grid
  highlights its row, or pins it to the top when it is out of sight.
- `Workspace` lays them out: the map above one row of tabs, a table per record
  type. The map's legend (`Legend.tsx`) is also its controls: it lists every
  type, and shows, hides and styles each one's layer. The explorer is a
  `Workspace` with every record type, and each dashboard is one started from
  its own `Preset`.

A profile shows the record's own fields, then a section for each way it links to
others (`records/Linked.tsx`), such as a listing's registration, dwelling, parcel
and host. Each linked record is a card (`CARDS`): its name and place, who is
behind it, then its figures. Clicking it opens its profile. "Also at this dwelling" and "Also at this parcel"
hold the other records there, found through `records_places`, which has each
record's dwelling and parcel. A listing that rents several dwellings
together is in no single dwelling, so it appears under their parcel.

A column's `group` moves it out of the profile's main fields: `earnings` to the
last section of a listing or dwelling, `locations` to a section of a person's or company's profile, `freshness` to a closed "Data freshness" note at the foot.
A listing with neither a registered address nor an exact pin on Airbnb is a circle
on its map (`RecordMap.tsx`), not a dot. On a person's or company's map, a mark's
color is its type, and its fill is what they are to it: solid if they own it,
hollow if they host it, and ringed dark if both. The key below hides each group.

People and companies are two record types over one table, `records_people_and_orgs`,
since an owner, a registrant or a host can be either; trusts are with the
companies. A column that links to either has `to: 'person_or_org'`, and its badge opens
the type its id gives. A URL with an id no longer used opens the one that took
its place.

The record types, their columns and the `records_*` tables behind them are in
`src/records/`. A new column there appears in the grid, the filters, the
"color by" list and the chart menu. Its `help` is the text of its info
tooltip: how to read the field, and what is wrong with it. Categories list
their values in `values.ts`, in the order they take colors. `definitions.ts`
defines each record type for readers, with examples, counterexamples and how it
connects to the others; an info tooltip shows it on the type's tab and in its
records' dialogs. A category column's tooltip lists its values as tags, with how
many records have each.

Each link between a name in a source and a person or company says how it is
known: in the magnifying glass at the top right of its card (`Proof.tsx`), and
for a person or company also in a list at the end of the profile
(`Evidence.tsx`). `Proof.tsx` reads `records_links`, which has each pair of
records linked directly and what the link rests on, and follows it through the
records between two that are not. The words come from the notes in `curated/names/*.csv`
through `notes.ts`, which rewrites the review scripts' stock phrases, links the
State filings they cite and takes out street addresses. The site says where a
person lives or gets mail only by community council or city, from the view
`linked_places`, in the profile's Locations section and on voter records.
A State filing's profile gives the company's addresses as filed.
The State's site has no address for one company's page, so a
filing links to its search.

**To add a dashboard**, add it to `DASHBOARDS` in
[`src/dashboards/dashboards.ts`](src/dashboards/dashboards.ts): its tables,
layers, filters, charts and statistics, and a 2:1 picture in
`public/previews/`. The homepage and the header's menu read that list.

**To add a report**, write its component, starting it with `SiteHeader`; add
its path to [`src/reports/paths.ts`](src/reports/paths.ts); describe it in
`REPORTS` in [`src/reports/reports.ts`](src/reports/reports.ts), with a 2:1
picture in `public/previews/`, which the
homepage and the header's menu read; and name its component in
a route in [`src/router.tsx`](src/router.tsx).

The previews are screenshots of the page's map or charts, 2:1, cropped to leave
out the tables, which name people. Take a new one when the page changes a lot.

## The registrations dashboard

`/dashboards/registrations` lists the active listings whose registration does
not match the Muni's records, in a table beside a map. Opening one shows a
dialog that says what probably happened and how sure that is, lists the nearby
registrations that could be the listing's, the likeliest first, and gives the
records behind it. "About this page" explains the kinds of problem to a reader
who knows nothing of the rules.
[`packages/registration-problems`](../registration-problems/README.md) decides
what is a case and writes the text about it; the components in
`src/dashboards/registrations/` only show it. The wording is for the general
public: it says "registration number" and "where Airbnb shows it", not "id" or
"pin", and never that a host broke a rule.

The page's maps draw a listing at its Airbnb pin and a registration at its
registered address, since the distance between the two is what is in question.
Other maps put a listing at its registered address.

## The short-term rentals report

The report is a scrolling story written for the general public, including the
people who own and run short-term rentals. It describes what the records show and
takes no side: no conclusions about effects the data doesn't measure, and no
individual named in the narrative. A banner
says it is a work in progress, not to be quoted, with a contact address. Its header
holds the Methodology button and links to each section.

The report asks one question per section. The left column holds the
question, a sticky chart with its controls, and the narrative steps
scrolling beneath it. The right column holds a sticky map above a grid of
the section's listings. The step in the reading band below the chart sets
the chart's view; a control the reader changes overrides it until the next
step, and "back to the story" restores it.

The chart, map and grid of a section share one workspace view, so dragging
across a histogram, clicking a bar in a click-to-filter chart, or filtering in a
column's header narrows all three; "N filters · clear" resets them. The
filters stay when the month or an assumption changes.

The Methodology button, top left, opens the estimates dialog, below, and shows
the current model under its name. Every chart, map and table follows the
reader's assumptions; the narrative quotes the middle estimate and gives the
low-to-high range where it matters.

| Section | Question |
| --- | --- |
| Earnings | How much does a short-term rental earn? |
| Hosts | Who runs them? |
| Prices | What does a night cost? |
| Occupancy | How often are they booked? |
| How many | How many are there, and what registrations do they show? |
| Compared with rent | How do earnings compare with long-term rent? |
| Visitors | How many visitors do they house? |
| Neighborhoods | Where are the entire-home listings, and do their owners live there? |
| Room tax | How much room tax do their guests pay? |
| Owners | Who owns them? |

The long-term rents and running costs in "Compared with rent" are editable.
"Visitors" lists the hotel and room-tax data it still needs.

## The owners and operators report

Who owns and who operates each dwelling with an active Airbnb listing, and where they
live, for up to four groups of dwellings. Each
group has a column and each measure a row. A group is an area and a kind of
dwelling, such as those booked often (`KINDS` in `figures.ts`), and the URL keeps
them in `groups`. A group
with fewer than `FEWEST` known owners' dwellings is not shown.

Right under the groups' controls, with no title of its own, the page counts **dwellings** with an active listing, as a share of every
dwelling in the area, and the **people and companies** who own or run them. Those
who live in the Muni, without companies, are set against the Census count of
households. Then come three chapters, one for each grain of the data:
dwellings, owners and operators. A chapter asks the same kinds of question of its
grain: what sort they are, where the owner or operator lives, how big a fleet is,
and who runs the dwellings. `questions.tsx` holds every question, with its rows,
wording and the function that sorts a dwelling, owner or operator into them, so a
new question is a new entry there. The rows of a question add up to the
chapter's total.

The report states facts and takes no side. Titles say what is measured, sections
have no subtitles, and copy does not argue for or against a rule. Explanations are
full, connected sentences rather than fragments or strings of short statements.

The words are those of the [glossary](../../docs/TERMINOLOGY.md): an **owner** owns a
dwelling, an **operator** runs it and may be the owner, and a **fleet** is the
listed dwellings in the Muni that one owner owns or one operator runs. "Host" and
"co-host" are only for the parts Airbnb gives an account on a listing.

What a question counts and leaves out is behind the "i" by its title
(`InfoDialog.tsx`), and the words "dwelling" and "people" explain themselves
(`Tips.tsx`). Each figure says what it counts in a sentence with an example
(`explain.ts`), so a new figure needs one, and so does a row whose name does not
explain itself. Every number names its
unit (dwellings, listings, owners, operators or people), and each block of rows is headed by
what its shares are of. That says "owners of listed dwellings in Girdwood", never
"Girdwood owners", which reads as people who live there. A row's tip says what it is in plain words; how we work it out
goes in the question's dialog. `SectionBar.tsx` is the table of
contents that stays on top and fills as the page is read.

A small company counts as the people behind it, and as one owner. It is small if
its State filing names one to four people and no other organization, and one of
them owns it (`who_small_companies` in `queries/owners.ts`). It is joined to a person's own
parcel when the name and the mailing address both agree. A company a reviewer
linked to a person who owns a parcel also counts as that person. Any other company is
counted apart, and is "based" somewhere, where a person "lives". The rule against
company owners goes by the name on the property record, so it counts small ones.

A click on a figure, or the button in its tip, opens the records it counts in the
explorer's grid (`RecordList.tsx`), and a row opens the record's dialog over it.
Each figure passes its records as `list`.

A group is a set of dwellings, and a person is in it if any dwelling they own or
run is. Fleets, large and small operators and the limits per owner look at everything
they have in the Muni, so each is the same in every column.

[`src/queries/owners.ts`](src/queries/owners.ts) builds the `who_*` tables from
the record tables when the report opens, and `src/owners/figures.ts` counts
them.

Where an owner lives is the first of seven rules that applies. They run from a homeowner
exemption on the dwelling's parcel down to the city on the tax bill. The method dialog
(`src/owners/Method.tsx`) explains each rule to readers with its live count and
how often two kinds of evidence agree, so change it along with the SQL.

Owners are matched to the voter list by name and address, without a reviewer.
The report's lists show the resulting place with its `evidence`, which says when
a match was not checked, so keep the two together. Do not use these matches in a
profile, which shows only the voters in `person_voters`. A voter whose
address is private on the list is matched by name and mailing address
(`who_precincts`), and only their precinct is used, to say whether they live in
the Muni. Never use it to place them at a dwelling. An owner whom `name_links` links to such a voter
is not placed at a dwelling by a tax record either, as in the rest of the site.

A listing's host and co-hosts all count as running it (`who_runs`), and profiles
linked to the same person or company are one host. Airbnb identifies a co-host by
a profile id, which is matched to a host id only when that profile also hosts, so
someone who only co-hosts has the id `profile…`, that of their host record.
A co-host who works for two or more owners, always alongside one larger operator, is
part of that operator (`who_teams`), so a company's staff are not counted apart.
`who_operating` has every operator of every dwelling. One tied to an owner has the
owner's id, so owners and operators can be added up without counting anyone twice.

## The example rules page

How many dwellings each of some example rules would not allow as they are rented
today. It has its own page because the owners and operators report describes only
what exists. `rules` in `src/owners/figures.ts` holds the rules, and
`RulesPage.tsx` shows them. Both pages are a `GroupsReport` (`GroupsReport.tsx`),
which has the columns, their controls, the rows and the lists, and the same
`groups` in the URL.

## The tax incentive page

What a property tax exemption, a credit or a cash payment for turning a short-term
rental into a long-term one would do: whom it reaches, what it changes in an owner's
year, how many homes it adds, and who pays.

- `src/queries/incentive.ts` has one row for each dwelling listed whole, with a
  year's earnings projected from the nights and reviews on record.
- `src/incentive/model.ts` holds the reckoning as plain functions of those rows and
  the settings. How owners respond (`REACH`, `SPREAD`) is assumed, not measured.
- `src/incentive/levies.ts` has the tax rates and each area's taxable value.
  Update them together when the Assembly sets a new year's levies.
- `src/incentive/settings.ts` has the controls' defaults and ranges. The URL's
  `policy` holds those that differ from the defaults, such as
  `policy=scope:muni,years:5`.

Rents come from `packages/price-model`, fitted in the browser. Groups of fewer than
ten dwellings are not counted out, as in the owners report.

## Estimates

Revenue and occupancy are not in the database. The site builds them as `est_*`
tables after the database loads, with the SQL in
[`packages/booking-model`](../booking-model/README.md), which says what each
table holds and how the rules are tested. `src/estimates/evidence.ts` has the test
results `/how-we-estimate` shows; update it when they change.

A reader can change what they assume: which closed nights count as booked, and
what guests pay compared with the asking price (`DEFAULT_ASSUMPTIONS`).
One dialog, `src/estimates/EstimatesDialog.tsx`, explains the estimates, works
them through for a listing and holds those choices, for the report and every
other page. `Estimated` makes any words a button that opens it, and a column
with `estimated` set links to it from its tooltip, so a new estimate needs one
or the other.

The choices are in `src/estimates/slice.ts` and last until the page is
reloaded. A change rebuilds only the tables that follow from it
(`assumedStatements`, and `buildRecordEstimates` in `src/queries/` for
the listing and dwelling records) and raises `version`, which reruns the
queries that read them (`src/lib/stamp.ts`). The header says while they are in
use. The nightly price is recorded, not estimated, and no choice changes it.

## Queries

Every query that works something out is in `src/queries/`, apart from the
components that show its rows, and nothing there imports React or the browser's
database. A module holds SQL as strings, or functions that return it, typed
`Query<Row>` with the row it gives; `src/queries/story/` has one for each section
of the short-term rentals report. A component passes the string to `useRow`,
`useRows` or `useQuery`. The few selects left in components only fetch what is
drawn, such as the places of a map's marks.

What a word means is defined once: whether a listing is registered, whether
an owner lives there or whether a listing-month had no guests are SQL in
[`packages/booking-model`](../booking-model/README.md), and what is a fact of the
records, such as which registrations are active, is a view in `packages/db`.
A query builds on those instead of repeating their conditions.

The setup of the page's database is there too, written against `SiteDatabase`
(`database.ts`). The page runs it on DuckDB-WASM (`src/lib/siteDatabase.ts`)
and the tests run it in Node.

## Tests

`pnpm --filter @anchorage-housing/ui test` checks what the queries return. No
browser or network is needed. `openSite` (`test/site.ts`) fills a database made by the
real migrations, attaches it and sets it up as the page does. Two sets of data
are small enough to work out by hand:

- `test/story/month.ts`: a few listings' months, put straight into the
  `est_*` tables, for the report
- `test/city.ts`: parcels, licenses, listings and a calendar as the scrapers
  write them, linked by the real linking runs, for the records, filters,
  charts, dashboards, estimates and linkage pages, and the owners report, which adds more owners

A new query gets a test of its values against one of them.

## Layout

- `src/site/`: the homepage, the About page, the header and shared links
- `src/queries/`: the site's SQL, above
- `src/workspace/`: the shared map, grid, charts and filters, above
- `src/explorer/`, `src/dashboards/`: the explorer page and the dashboards
- `src/records/`: record types, their tables, badges and dialogs, and the
  URL's page and dialog stack (`route.ts`)
- `src/estimates/`: the choices, dialog and page that go with the estimates, above
- `src/reports/`: the reports' descriptions and paths
- `src/owners/`: the owners and operators report and the example rules page
- `src/incentive/`: the tax incentive page, above
- `src/prices/`: the prices report. The model is fitted and tested in the
  browser, so its figures follow the data and the reader's settings
- `src/components/Explainer.tsx`: the numbered sections of the pages that
  explain a model
- `src/story/Story.tsx`: the short-term rentals report: banner, header,
  introduction and section order
- `src/story/Chapter.tsx`: `Chapter`, which tracks the active step,
  `ChapterGrid`, the two-column layout, and `useStepState`, the per-step
  view presets
- `src/story/chapters/`: one file per chapter
- `src/story/xf/`: what a section's chart, map and grid read. `XfProvider`
  builds the section's table (`src/queries/story/table.ts`: one row per listing for the chosen
  month and model) and provides a view of it; `XfSide` stacks the map over the
  grid. Charts that query other tables restrict them with
  `selectedListingsSql`.
- `src/story/near.ts`: a chapter mounts its chart, map and table only near
  the viewport, since each map holds two WebGL contexts and browsers cap a
  page at about sixteen
- `src/story/context.tsx`: the month the story quotes, the latest complete
  one

## Published site

[`packages/worker`](../worker/README.md) serves the build at
<https://anchoragehousing.info>, and
[`.github/workflows/deploy.yml`](../../.github/workflows/deploy.yml) rebuilds
and deploys it on every push to `main`. The build does not contain the
database: the Worker serves it from R2, where the source workflows publish it.

## Running locally

The site reads the repo's `data/anchorage_housing.duckdb`. From the repo root:

```sh
# Only without a local database: download the latest published one.
mkdir -p data
curl -fL -o data/anchorage_housing.duckdb https://anchoragehousing.info/anchorage_housing.duckdb

pnpm --filter @anchorage-housing/ui dev
```

Open the printed `localhost` URL. After a scrape, reload the page to see the
new data.

## Data loading

The `serveDatabase` plugin in [`vite.config.ts`](vite.config.ts) serves
`data/anchorage_housing.duckdb` at `/anchorage_housing.duckdb` in dev and preview;
in production the Worker serves that path from R2.

[`src/dataInitSlice.ts`](src/dataInitSlice.ts) opens the file, attaches it
read-only, creates a view in the main schema for each table the site reads,
and builds the estimate tables. The name views and `records_*` tables follow
when something needs them. The SQL for all of it is in `src/queries/`. A component that
needs data starts the load by calling `useDatabase` or running a query, and
shows the progress in its own space with
[`Loading`](src/components/Loading.tsx).

[`usePreload`](src/components/usePreload.ts) starts the same load once any page
is idle, so the explorer is ready when the reader gets there. The file is
hundreds of megabytes, so a browser set to save data, or on a cellular connection, waits until
a page needs it.

Two things are kept in the browser's Cache Storage, so a repeat visit opens in
seconds:

- **The database file** ([`src/lib/databaseFile.ts`](src/lib/databaseFile.ts)).
  A kept copy opens at once. If the server's ETag differs, the new file
  downloads in the background and the header offers a reload; a copy over three
  days old is replaced before opening, as is one kept by a site built for other
  migrations, which may lack a view this one reads.
- **The computed tables** ([`src/lib/keptTables.ts`](src/lib/keptTables.ts)):
  the estimates, names and `records_*`, as Arrow files. Each is keyed by the
  file's ETag and the SQL that made it and every table before it, so new data
  or changed SQL computes it again. Create such tables with `createTable`.
