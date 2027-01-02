# Anchorage Housing site

The site at <https://anchoragehousing.info>: a map explorer and
reports on `anchorage_housing.duckdb`, one database of housing in the Muni
combined from many sources and updated daily. Queries
run in the browser, on tables [built from it ahead of time](#site-cache), with
[DuckDB-WASM](https://duckdb.org/docs/api/wasm/overview), through
[SQLRooms](https://sqlrooms.org)' DuckDB connector; there is no server.

## Pages

| Path | Page |
| --- | --- |
| the site's root | the homepage: what the project is, and a card for the explorer and each report |
| `/explore/<type>` | the explorer, with that record type's table open: `listings`, `dwellings`, `registrations`, `parcels`, `hosts`, `people`, `companies`, `filings` or `voters` |
| `/reports/housing` | "What housing is there?": kinds, ages, values, rents and vacant land, [below](#the-reports-on-all-housing) |
| `/reports/housing-owners` | "Who owns the housing?", listed on Airbnb or not, [below](#the-reports-on-all-housing) |
| `/reports/tax-base` | "What is property worth, and who pays the taxes?": the tax base, how it changed, why neighborhoods differ, tax bills, and any parcel beside similar ones, [below](#the-reports-on-all-housing) |
| `/reports/where` | "Where are short-term rentals?": neighborhoods, buildings, sizes, use, nights and starting years, [below](#the-reports-on-dwellings) |
| `/reports/owners-and-operators` | "Who owns short-term rentals?", [below](#the-owners-and-operators-report) |
| `/reports/earnings` | "How much do short-term rentals earn?": prices, occupancy, earnings, long-term rent, and how earnings vary, [below](#the-reports-on-dwellings) |
| `/reports/economy` | "How do short-term rentals affect the economy?": visitors, what they pay, room tax and housing, [below](#the-reports-on-dwellings) |
| `/reports/policy` | how many dwellings example rules would affect, [below](#the-example-rules-page) |
| `/reports/tax-incentive` | what a tax incentive to rent long-term would do, [below](#the-tax-incentive-page) |
| `/reports/rent` | "How much is rent?": asking rents by size, neighborhood and kind of building, and HUD's Fair Market Rents by year, [below](#the-rent-report) |
| `/reports/registrations` | the listings with a registration problem, [below](#the-registrations-report). `#case-53815925` after it opens that listing's case, and `#about` explains the page |
| `/about` | the sources, how to use the database with an AI agent (`/about#ai`), what is estimated, privacy and contact |
| `/about/booking` | how bookings and earnings are estimated and tested, with interactive figures |
| `/about/rent-ads` | how the rent report's ads are collected from Facebook, and which posts count |
| `/about/prices` | how rents and sale prices are estimated: [`packages/price-model`](../price-model/README.md) explained step by step, an estimate for any parcel, and the offers behind it |
| `/about/coverage` | how much of the short-term rental market Airbnb shows, and what it can stand in for |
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

## The logo

`public/logo.svg` is the logo, in the header: a navy house with eaves, holding a
ship's anchor. `public/favicon.svg` is the same with a heavier anchor, to stay
clear at the size of a browser tab. `public/apple-touch-icon.png` is the logo on
white, 180 pixels square, for phones' home screens; render it again when the
logo changes.

## The method pages

The pages under `/about/` that explain a method also open as a dialog over any
page, so a reader can look up how a figure is made and go back to where they
were. `METHODS` in `src/methods/methods.ts` lists them. `<MethodLink method="booking">`
makes any words a link that opens one: a click opens the dialog, and opening it
in a new tab gives the page. Link to a method this way from reports, records and
other dialogs.

## The workspace

The explorer and the reports show data with the same parts,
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
  type, and shows, hides and styles each one's layer. The explorer is
  this component.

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

**To add a report**, give it a question as its title; write its component, with
`Report` and `Part` from `src/reports/Report.tsx` if it suits them, or else
starting it with `SiteHeader`; add
its path to [`src/reports/paths.ts`](src/reports/paths.ts); describe it in
`REPORTS` in [`src/reports/reports.ts`](src/reports/reports.ts), with a 2:1
picture in `public/previews/`, which the
homepage and the header's menu read; and name its component in
a route in [`src/router.tsx`](src/router.tsx).

The previews are screenshots of the page's map or charts, 2:1, cropped to leave
out the tables, which name people. Take a new one when the page changes a lot.

## Charts

Reports and method pages share the charts in `src/reports/charts.tsx`:

| Chart | For |
| --- | --- |
| `Bars` | an amount for each category. Amounts below zero run to the left, and `from` makes the steps of a waterfall |
| `Spreads` | the middle and the middle half of the values in each category |
| `Columns` | time and bins |
| `Split` | the parts of one whole |

`Bars` and `Spreads` follow one pattern:

- A row is a category, and its `marks` are one for each of the chart's `series`, in the same order.
  Every group is a mark in a lane of its own, close together, never a tick on another group's bar.
- A group's color is its place in the series (`SERIES_COLORS` in `colors.ts`), the same in the
  picker and every chart of the page. There are four, and a chart compares no more.
- A null mark is a dash: too little to show. It is not zero.
- A whole or an average among its parts, such as the Muni among the neighborhoods, is a gray row
  in its place in the order. Only `line` in `Spreads` crosses the rows, for one amount to find
  in every band.
- A mark's `count` is how many its value is worked out from, in parentheses after it, and never how
  many it stands for. Give it where some rows are worked out from few: ads, listings, and kinds of
  dwelling in one neighborhood. Shares of one whole need none, nor do rankings of neighborhoods by
  all their dwellings.
- A mark's `records` are what it counts, and its tip has a button for each group's that opens them.
- `Columns` holds one group. To compare several, give each a small chart in its color, all with the
  same `max`.
- The text of a mark is always shown. Its `note` has no room on a phone, so its `tip` says it too.

### Picking the groups

`GroupPicker` (`src/reports/GroupPicker.tsx`) picks the groups a whole report shows, from one to four,
on every page that lets a reader choose a subset. Each group is a chip in its color, which opens its
choices, and presets replace them all in one step. It knows nothing of what a group is. Two
pickers give it that, and keep the groups in the URL:

- `DwellingGroupPicker` (`src/owners/DwellingGroups.tsx`) for listed dwellings: an area and a kind of
  dwelling. The reports on who owns them, what they earn and the example rules use it.
- `AreaPicker` (`src/reports/AreaPicker.tsx`) for areas: the [reports on all housing](#the-reports-on-all-housing) use it.

A report's sentences are about the first group, and set the others beside it.

## The registrations report

`/reports/registrations` lists the active listings whose registration does
not match the Muni's records, in a table beside a map. Opening one shows a
dialog that says what probably happened and how sure that is, lists the nearby
registrations that could be the listing's, the likeliest first, and gives the
records behind it. "About this page" explains the kinds of problem to a reader
who knows nothing of the rules.
[`packages/registration-problems`](../registration-problems/README.md) decides
what is a case and writes the text about it; the components in
`src/reports/registrations/` only show it. The wording is for the general
public: it says "registration number" and "where Airbnb shows it", not "id" or
"pin", and never that a host broke a rule.

The page's maps draw a listing at its Airbnb pin and a registration at its
registered address, since the distance between the two is what is in question.
Other maps put a listing at its registered address.

## The reports on dwellings

"Where are short-term rentals?", "How much do short-term rentals earn?" and "How do short-term rentals
affect the economy?" are written for the general public, including the people who own and run
short-term rentals. They describe what the records show and take no side: no
conclusions about effects the data doesn't measure, and no individual named.
"What can't we say?" in the economy report lists what is missing.

A report is a `Report` with one `Part` for each question within it. A part opens
with its answer in a sentence or two, worked out from the data, then shows the
figures behind it, and keeps how they are counted behind its "i". Never write a
number into the text: the data changes daily.

They count **dwellings**, not listings, so one with two listings counts once, and
leave out hotels, campsites and other places that are not dwellings. A dwelling's earnings in a month are those
of the listing of the whole dwelling that earned most, or of its rooms together
if they earned more. A listing of several dwellings gives each an equal part
(`src/queries/dwellings.ts`). The owners and operators report uses the same
earnings. "All dwellings" is the Muni's count on every parcel
(`parcel_dwellings`).

`useDwellings` (`src/reports/dwellings.ts`) gives one row per dwelling: whose it
is, from the owners report's tables, what it is, and what it earns. The reports
count and sort those rows with the functions beside it. Groups with fewer than `FEWEST`
dwellings are not shown.

They draw their figures with the [charts](#charts) that all the reports share.
Each figure explains itself in a tip, and a click opens the dwellings it counts.
`Covered` says which months the figures are over, and warns while none is in the summer.

Long-term rents come from the [price model](../price-model/README.md), fitted in
the browser, one for each dwelling listed whole. What it costs to run a short-term
rental is not in any record, so the reader sets it.

## The reports on all housing

Three reports cover every parcel in the Muni and not only the ones with a listing:
the housing (`src/reports/housing/`), its owners (`src/reports/ownership/`) and the
tax base (`src/reports/taxes/`). A reader picks an area at the top and up to three to
compare it with, the rest of the Muni at first. The URL keeps them, as in
`/reports/tax-base?area=Hillside&vs=Girdwood,all`, and links between the three carry them
(`areas.ts`, `AreaPicker.tsx`).

They read the `stock_*` tables (`src/queries/stock.ts`). `stock_parcels` has a row for
each parcel: what is on it, whom it belongs to, where the owner lives and what they
have besides. The [site cache](#site-cache) holds only what is made from it: the
Muni's own figures for each parcel, and counts of parcels that are alike, which
`cells.ts` adds up for any area.

- **An owner lives there** if they claim the homeowner exemption on it, vote there, or
  get its tax bill there, the best of these over all their parcels.
- **One owner** is everyone linked as one or with one name, and companies whose tax
  bills go to one address that is not a mail drop.
- **No record says which dwellings are second homes, rented or empty.** The owners
  report shows the share of houses with a registered voter as a sign of it.
- **They are written for someone new to the subject.** A part opens with a `lead`: the
  question a neighbor would ask, in everyday words. Then the answer says each percent
  in a sentence, with what it is a percent of. Terms such as “mill” explain themselves
  (`Terms.tsx`), and so does a row's name when it has `help`.
- **Never list, map or publish** the dwellings that look empty, or say of one parcel
  what `stock_parcels` infers about who lives there. It would help burglars. The
  files of the site cache are public, so a new table goes in `PUBLISHED_STOCK` only if
  it doesn't.

The tax report compares this year's appraised values with those two years before that
each parcel's record holds. "Why values differ" sets each house beside the Muni's
average for its size of lot and its decade, and splits the gap between an area and the first it is compared with into
lot size, price of land, age, and the rest of the building. The records have no floor
area, so that last part mixes larger houses with places the Muni values higher.
Tax rates are in `districts.ts`, by tax district, for `LEVY_YEAR` in
`src/reports/incentive/levies.ts`. Update them when the Muni sets new ones each spring.

## The owners and operators report

Who owns and who operates each dwelling with an active Airbnb listing, and where they
live, for up to four groups of dwellings. Each
group has a [color](#picking-the-groups), and each question is a
[chart](#charts) with a row for each answer and a bar for each group. A group is an area and a kind of
dwelling, such as those booked often (`KINDS` in `figures.ts`), and the URL keeps
them in `groups`. A group
with fewer than `FEWEST` known owners' dwellings is not shown.

Right under the groups' controls, a table with a line for each group counts **dwellings** with an active listing, as a share of every
dwelling in the area, and the **people and companies** who own or run them. It says how
many of those people live in the Muni. Then come three chapters, one for each grain of the data:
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
company owners goes by the name on the parcel record, so it counts small ones.

A figure opens the records it counts in the explorer's grid (`RecordList.tsx`), and a row
there opens the record's dialog over it. A tip has a button for each group's records, and a
click on a figure of only one group opens them too. A figure passes its records as
`list`, and a chart's mark as `records`.

A group is a set of dwellings, and a person is in it if any dwelling they own or
run is. Fleets, large and small operators and the limits per owner look at everything
they have in the Muni, so each is the same in every group.

[`src/queries/owners.ts`](src/queries/owners.ts) builds the `who_*` tables from
the record tables, and `src/owners/figures.ts` counts
them.

Where an owner lives is the first of seven rules that applies. They run from a homeowner
exemption on the dwelling's parcel down to the city on the tax bill. The methodology dialog
(`src/owners/Method.tsx`) explains each rule to readers with its live count and
how often two kinds of evidence agree, so change it along with the SQL.

Owners are matched to the voter list by name and address, without a reviewer.
The report's lists show the resulting place with its `evidence`, which says whether
a rule or an AI reviewer made the match, so keep the two together. Do not use these matches in a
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
which has the groups' controls, the charts and the lists, and the same
`groups` in the URL.

## The tax incentive page

What a property tax exemption, a credit or a cash payment for turning a short-term
rental into a long-term one would do: whom it reaches, what it changes in an owner's
year, how many long-term rentals it adds, and who pays. It is in `src/reports/incentive/`.

- `src/queries/incentive.ts` has one row for each dwelling listed whole, with a
  year's earnings projected from the nights and reviews on record.
- `model.ts` holds the reckoning as plain functions of those rows and
  the settings. How owners respond (`REACH`, `SPREAD`) is assumed, not measured.
- `levies.ts` has the tax rates and each area's taxable value.
  Update them together when the Assembly sets a new year's levies.
- `settings.ts` has the controls' defaults and ranges. The URL's
  `policy` holds those that differ from the defaults, such as
  `policy=scope:muni,years:5`.

Groups of fewer than ten dwellings are not counted out, as in the owners report.

## The rent report

"How much is rent?" describes long-term asking rents, in `src/reports/rent/`. It
counts **advertisements** in Facebook posts, not dwellings, after the same choices of
which to believe as the price model (`prepare` in
[`packages/price-model`](../price-model/README.md)), so a repost counts once. It shows
what was asked and models nothing. What asking rents leave out is behind the "i" under
the opening figures.

Neighborhoods and kinds of dwelling differ in how large they are, so they
are compared by each rent over the middle rent for its number of bedrooms
(`figures.ts`). The map has the ads with an address, colored the same way. Picking a
neighborhood in the list beside it moves the map and picks it for the table at the
end, which has every ad as a dot by bedrooms and kind of building (`AdGrid.tsx`).
A cell opens its ads in `RecordList`. The posts are not charted by month, because which were read, and how
many, differs by month. The change over the years is HUD's.

`AdsMethod.tsx` is the [method page](#the-method-pages) on how the posts
are collected and which count. Its counts and dates come from
`facebook_groups_read`, built with the site cache, and from `stepsOf`, so a new
import changes them.

## Estimates

Revenue and occupancy are not in the database. They are `est_*`
tables of the [site cache](#site-cache), built with the SQL in
[`packages/booking-model`](../booking-model/README.md), which says what each
table holds and how the rules are tested. `src/estimates/evidence.ts` has the test
results `/about/booking` shows; update it when they change.

A reader can change what they assume: which closed nights count as booked, and
what guests pay compared with the asking price (`DEFAULT_ASSUMPTIONS`).
One dialog, `src/estimates/EstimatesDialog.tsx`, explains the estimates, works
them through for a listing and holds those choices, for every page. `Estimated` makes any words a button that opens it, and a column
with `estimated` set links to it from its tooltip, so a new estimate needs one
or the other.

The choices are in `src/estimates/slice.ts` and last until the page is
reloaded. A change rebuilds, in the browser, only the tables that follow from it
(`assumedStatements`, and `buildRecordEstimates` in `src/queries/` for
the listing and dwelling records) and raises `version`, which reruns the
queries that read them (`src/lib/stamp.ts`). The header says while they are in
use. The nightly price is recorded, not estimated, and no choice changes it.

## Queries

Every query that works something out is in `src/queries/`, apart from the
components that show its rows, and nothing there imports React or the browser's
database. A module holds SQL as strings, or functions that return it, typed
`Query<Row>` with the row it gives. A component passes the string to `useRow`,
`useRows` or `useQuery`. The few selects left in components only fetch what is
drawn, such as the places of a map's marks.

What a word means is defined once: whether a listing is registered, whether
an owner lives there or whether a listing-month had no guests are SQL in
[`packages/booking-model`](../booking-model/README.md), and what is a fact of the
records, such as which registrations are active, is a view in `packages/db`.
A query builds on those instead of repeating their conditions.

The setup of the tables is there too, written against `SiteDatabase`
(`database.ts`), which the site cache's build and the tests run in Node.

## Tests

`pnpm --filter @anchorage-housing/ui test` checks what the queries return. No
browser or network is needed. `openSite` (`test/site.ts`) fills a database made by the
real migrations, attaches it and builds its tables as the site cache does. The data
is small enough to work out by hand: `test/city.ts` has parcels, licenses, listings and a calendar as the scrapers
write them, linked by the real linking runs. The tests of the owners report and of
the reports on dwellings add more owners.

A new query gets a test of its values against it.

## Layout

- `src/site/`: the homepage, the About page, the header and shared links
- `src/queries/`: the site's SQL, above
- `src/workspace/`: the shared map, grid, charts and filters, above
- `src/explorer/`: the explorer page
- `src/records/`: record types, their tables, badges and dialogs, and the
  URL's page and dialog stack (`route.ts`)
- `src/estimates/`: the choices, dialog and explanation that go with the estimates, above
- `src/methods/`: the pages that explain a method, and their dialog
- `src/reports/`: the reports, their descriptions and paths, and the parts they share
- `src/owners/`: the owners and operators report and the example rules page
- `src/prices/`: the explanation of the price model. The model is fitted and tested in the
  browser, so its figures follow the data and the reader's settings
- `src/components/Explainer.tsx`: the numbered sections of the pages that
  explain a method

## Published site

[`packages/worker`](../worker/README.md) serves the build at
<https://anchoragehousing.info>, and
[`.github/workflows/deploy.yml`](../../.github/workflows/deploy.yml) rebuilds
and deploys it on every push to `main`. The build does not contain the
data: the Worker serves the site cache from R2, where the deploy and the source
workflows publish it.

## Running locally

The site cache is built from the repo's `data/anchorage_housing.duckdb`. From the repo root:

```sh
# Only without a local database: download the latest published one.
mkdir -p data
curl -fL -o data/anchorage_housing.duckdb https://anchoragehousing.info/anchorage_housing.duckdb

pnpm --filter @anchorage-housing/ui dev
```

Open the printed `localhost` URL. `dev` first builds the site cache if the
database or the code that builds it changed, so restart it after a scrape or after
changing SQL in `src/queries/` that builds a table.

## Site cache

`anchorage_housing.duckdb` is the only database. The pages do not download it:
they read the site cache, which holds the tables they query, one Parquet file each,
built from that database. It is a cache, not a second database: it holds nothing
that can't be rebuilt, its tables change with the site's code, and only
the site should read it. Anyone else should use the database.

[`siteCache/build.ts`](siteCache/build.ts) builds it, with the SQL in
`src/queries/`, whenever a database is published and on every deploy. The files are at
`/site-cache/<key>/<version>/<table>.parquet`:

- The **key** is a hash of the code that builds them
  ([`siteCache/key.ts`](siteCache/key.ts)). A site reads only the files its own
  code built, so a deploy never meets tables of another shape.
- The **version** is one build. `/site-cache/<key>/latest.json` names the newest and
  its tables. A page reads it once per load, so it never mixes two builds.

[`src/lib/siteCache.ts`](src/lib/siteCache.ts) loads a table into DuckDB-WASM
when a query first names it. A component just runs its query with `useQuery` or
`useRows`, and shows [`Loading`](src/components/Loading.tsx) meanwhile. The
browser's HTTP cache keeps the files between visits. DuckDB-WASM fetches its Parquet
reader from `extensions.duckdb.org`, so the site needs that host too.

A query can read any table that the build makes, and the views in `VIEWS` in
[`src/queries/build.ts`](src/queries/build.ts); add a view there before querying it.
`test/siteCache.test.ts` runs the pages' queries on the published files alone.
The tables that say which voter an owner was matched to are not published; the
ones that are say only where the owner likely lives and on what evidence, as the
owners and operators report does.
