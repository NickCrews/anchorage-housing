# Anchorage Housing

Work in progress!

One clean, open database of housing in the Municipality of Anchorage, combined
from many sources and updated automatically. It covers how each dwelling is used,
who owns it, what it earns, and how policy changes that. It includes every Muni
parcel with its shape, appraised value and owner of record; the Muni's
short-term rental registrations and other business licenses; and every Airbnb
listing with its nightly calendar. Records from different sources about the
same dwelling, person, company or trust are linked. The Muni needs the rest of Anchorage as a baseline for any
one neighborhood, so all of it is covered to the same depth.

It is for housing researchers, policy makers such as the Girdwood Board of
Supervisors, and the public.

## Questions

Each question is asked per dwelling or listing and per night, so it can be
summed up to any community council, host, month or season.

**How dwellings are used**

1. How many dwellings are there, and how is each used: lived in by its owner,
   rented long-term, rented short-term, or empty or seasonal? How does that
   change over time?
2. What is each short-term rental: a whole dwelling or a room, with the owner
   living on site or not, open year-round or seasonally, and was it a
   long-term rental before?

**What short-term rentals earn**

3. What does each listing earn each night, and each host across all of
   their listings?
4. What does a night cost, and how does that vary by date, season, size and
   neighborhood?
5. On each night, is each listing booked, closed by its host, or open?

**Who owns and runs them**

6. Who owns each rental and who runs it: an owner living in the Muni, one
   outside the Muni or the state, or a company? A host with one listing, or
   a manager with dozens?

**What that means for policy**

7. Incentives: for each dwelling, does short-term renting pay more than
   renting it long-term or living in it, and which rules would change the
   answer?
8. Neighborhoods: how many dwellings have no one living in them year-round, and
   where?
9. Visitors: how many guests do rentals house each night, and on those
   nights would hotels have had room for them?
10. Muni revenue: how much room tax does each listing generate, and do a
    few listings pay most of it?
11. Compliance: does each listing show an active registration that matches
    its address?
12. Policy evaluation: when a rule changes, what changes with it? This needs
    a baseline recorded before the change.

## Status

What each question can answer today. The quoted questions are sections of the
[short-term rentals report](https://anchoragehousing.info/reports/short-term-rentals).

| # | Answered today | Missing |
| --- | --- | --- |
| 1 | Short-term rentals only: listings and registrations, by area. Parcels carry living units and homeowner exemptions | Long-term rentals, owner-occupied and vacant dwellings as counts of dwellings |
| 2 | Whole dwelling or room for every listing; the owner's homeowner exemption on the parcel, for registered listings | Whether the owner lives on site, seasonality and past use: the Muni asks registrants all three but does not publish the answers |
| 3 | Estimated nightly, shown by month, per listing and per host ("How much does a short-term rental earn?", "Who runs them, and how much do they make?") | Hosts' listings outside Anchorage ([#26](https://github.com/NickCrews/anchorage-housing/issues/26)) |
| 4 | Each listing's asking price for its earliest open stay, every day ("What does a night cost?"). Long-term asking rents and sale prices from Facebook posts, with a rent and sale estimate for any size, area or parcel (the [prices report](https://anchoragehousing.info/reports/prices)) | What guests actually paid: a booked night has no price. Signed rents and closed sales |
| 5 | Open or closed for every listing and night; closed nights estimated as booked or closed by the host ("How often are they booked?") | Airbnb does not say why a night is closed, so booked nights are a range |
| 6 | Owner kind and where their tax bill goes, for registered listings; hosts by number of listings ("Who earns the money?") | Owners of listings that show no registration |
| 7 | One month of earnings against HUD fair market rent, per entire-home listing ("Would owners earn more renting long-term?"). Asking rents from Facebook, and a rent estimate by bedrooms, building and area | A full year of earnings; signed Anchorage rents |
| 8 | Entire-home listings by community council, and those whose owner has no homeowner exemption ("What do they take from neighborhoods?"). `dwellings` and `council_housing` count dwellings, and the share of each council's living units listed whole | Whether several registrations at one address with no unit designator are rooms or separate dwellings, until someone decides |
| 9 | Guest nights and guest capacity per night ("How many visitors do they house?") | Hotel rooms and occupancy by night |
| 10 | Estimated room tax by listing, and the share the busiest pay ("What do they pay the Muni in room tax?") | The room tax the Muni actually collected, to check the estimate |
| 11 | Every active listing with a registration problem, at <https://anchorage-str-problems.nickcrews.workers.dev> | |
| 12 | Daily records since September 2026 | A list of rule changes and their dates, and a before-and-after view |

## Roadmap

**Work in this repo**

- Reviewing `dwelling_conflicts` and recording decisions in `curated/dwellings/`,
  starting with addresses whose registrations carry no unit designator.
- Long-term rentals, owner-occupied and vacant dwellings, so question 1 covers
  every dwelling and not only short-term rentals.
- Vrbo and other platforms. A registration with no Airbnb listing may be
  rented elsewhere.
- Hosts' full portfolios, including listings outside Anchorage
  ([#26](https://github.com/NickCrews/anchorage-housing/issues/26)).
- Marking listings that are still on Airbnb but no longer rented
  ([#85](https://github.com/NickCrews/anchorage-housing/issues/85)).
- An address for listings that show no registration id
  ([address research](docs/research/airbnb/address-deanonymization.md),
  [registration inference](docs/research/registration-inference/README.md)).
- Detecting a host who deletes a listing and relists it under a new id.
- A dated list of rule changes, and a view comparing before and after each.
- Each building permit's status, inspections, work description and trade
  permits, from the Muni's per-permit lookup
  ([research](docs/research/muni-building-permits.md)), and apartment
  dwelling counts, which the monthly reports stopped printing in December
  2022.

**Data from others**

- The Muni's registration answers: whole dwelling or room, owner on site,
  seasonal or year-round, previously a long-term rental.
- Hotel and motel rooms and their occupancy, by night or month.
- Room tax collected each month from hotels and from short-term rental
  platforms.
- Signed Anchorage rents by size and neighborhood. Facebook asking rents
  stand in for them for now.

**Time**

- A full year of daily records, to show seasons and compare a year of
  short-term rental earnings with a year of rent. Collection started in
  September 2026.

## What you get

- One DuckDB file, `anchorage_housing.duckdb`, updated daily: Airbnb listings,
  hosts and nightly availability; the Muni's STR registrations and other
  business licenses; every Muni parcel with its owner of record; every
  building permit the Muni has processed since 2019, new buildings and
  renovations, with its parcel and declared valuation; long-term rent and
  sale offers read from Facebook housing posts; and HUD's Fair Market Rents.
  Listings that show a registration id link through it to a street
  address, a parcel and an owner of record. The file records what the
  sources publish and no estimates; the site does the estimating
  ([methodology](docs/methodology.md#what-the-database-leaves-to-analysis)).
  Other projects can join it on the ids in
  [tables.md](docs/tables.md#join-keys).
- Example queries in [`docs/policy_questions.sql`](docs/policy_questions.sql)
- An MCP server at <https://mcp.anchoragehousing.info>, so an AI agent
  can query the database in SQL ([setup](#query-it-from-an-ai-agent))
- The site at <https://anchoragehousing.info>:
  - an [explorer](https://anchoragehousing.info/explore): a map of every
    listing, registration, dwelling and parcel, with their tables, filters and
    links to each other
  - dashboards: the same map, charts and tables set up for one topic, such as
    registration compliance or who owns short-term rentals
  - reports, one per topic: short-term rentals, with earnings and occupancy
    estimated in the browser, and rents and sale prices
- A registration problems site at
  <https://anchorage-str-problems.nickcrews.workers.dev>

## Quick start

```sh
curl -fLO https://anchoragehousing.info/anchorage_housing.duckdb
duckdb anchorage_housing.duckdb
```

```sql
-- Active listings with their registration's address and parcel owner
SELECT l.name, l.url, l.registration_address, p.owner_name
FROM listings_active_with_registration l
LEFT JOIN property_parcels p ON p.parcel_id = l.registration_parcel_id;
```

## Query it from an AI agent

The MCP server at `https://mcp.anchoragehousing.info` runs read-only
DuckDB SQL against the latest database. It needs no account or key. It has
two tools: `query`, which runs one SQL statement and returns up to 5,000
rows as JSON, and `get_documentation`, which returns
[tables.md](docs/tables.md), [TERMINOLOGY.md](docs/TERMINOLOGY.md),
[methodology.md](docs/methodology.md) or the
[example queries](docs/policy_questions.sql).

Claude Code:

```sh
claude mcp add --transport http anchorage-housing https://mcp.anchoragehousing.info
```

Claude (web or desktop): Settings → Connectors → Add custom connector, with
the URL `https://mcp.anchoragehousing.info`.

Cursor, VS Code, Windsurf and other clients that read an `mcpServers` JSON
config:

```json
{
  "mcpServers": {
    "anchorage-housing": {
      "type": "http",
      "url": "https://mcp.anchoragehousing.info"
    }
  }
}
```

Then ask, for example, "Which hosts run the most active listings in
Anchorage, and how many of those listings show a registration?"

Where you can add it, as of December 2026:

| Client | Add this server |
| --- | --- |
| Claude Free | Yes, as the one custom connector Free allows |
| Claude Pro, Max, Team, Enterprise | Yes |
| ChatGPT Free, Go | No: custom MCP servers aren't offered |
| ChatGPT Business, Enterprise, Edu | Yes, on the web |
| ChatGPT Plus, Pro | Through developer mode (beta), on the web |
| Claude Code, Cursor, VS Code and other MCP clients | Yes |

Sources: Claude's [custom connector](https://claude.com/docs/connectors/custom/remote-mcp)
help, OpenAI's [custom MCP server](https://help.openai.com/en/articles/12584461-developer-mode-apps-and-full-mcp-connectors-in-chatgpt-beta)
help and [pricing](https://chatgpt.com/pricing) pages.

The first query after about ten idle minutes takes a few seconds while the
server starts. A query is stopped after 30 seconds, and each client IP may
send 60 requests a minute. How it works:
[`packages/worker`](packages/worker/README.md).

## Main tables and views

- `listings_active_with_host`: active listings with their host's name,
  years hosting, and listing counts
- `listings_active_with_registration`: active listings with the
  registration their page shows: address, parcel, community council,
  business name
- `calendar_current`: nightly availability for each listing
- `registrations`: one row per STR registration
- `property_parcels`: every Muni parcel: parcel type, living units,
  owner of record and mailing address, exemptions
- `hosts`, `licenses`: Airbnb hosts, and every Muni license of any type
- `state_business_licenses`, `state_entities`, `state_entity_officials`:
  every active Alaska business license (owner, trade name, mailing address),
  every registered corporation and LLC, and their members, officers and
  registered agents
- `muni_permits`: every building permit processed since January 2019, one row
  per line of the Muni's monthly reports: work type, contractor or owner,
  address, parcel, declared valuation
- `state_voters`: the statewide voter list: name, residence and mailing
  address, party, voting history
- `facebook_offers_located`: each offer to rent, sell, or find housing
  read from a Facebook post, with its asking prices in
  `facebook_offer_prices`, and its parcel when the post gives an address
- `hud_fair_market_rents`: HUD's Fair Market Rents by fiscal year and
  bedroom count for every borough and census area in Alaska
- `entities`, `entity_mentions_resolved`: the people and organizations
  behind owners, registrants, licensees and hosts, as reviewers have linked
  them
- `source_freshness`: when each source last updated

## Privacy

The database and both sites publish names and addresses together with how
a dwelling is used: Airbnb hosts' names and bios; each STR
registration's registrant, address and parcel; and each parcel's owner of
record and mailing address. A registered listing links to all three.

Each piece is already public. Airbnb shows the listing and its host. Since
July 31, 2026 the Muni has required every listing to show its registration
id, and the Muni's license portal turns that id into a street
address. The Muni's parcel records name every owner. This repo joins them so
that every figure can be traced to the listings and parcels behind it and
checked.

The Municipal Clerk took the Muni's own registration map private in October
2026, out of concern that a map of rentals marks dwellings that are likely empty
or full of visitors. That combination can already be made by hand from a
listing's page and the license portal, and other cities publish their
registrations in bulk, among them
[Scottsdale](https://str.scottsdaleaz.gov/),
[Denver](https://data.colorado.gov/Business/City-of-Denver-Short-Term-Rental-Licenses/f3vc-vat3/)
and
[New Orleans](https://data.nola.gov/Housing-Land-Use-and-Blight/Active-Short-Term-Rental-Licenses/ufdg-ajws/data_preview).

The database also holds the State of Alaska's voter list, every column as
the Division of Elections provides it: each voter's name, residence and
mailing address, party and voting history. The list is a public record; the
Division provides it to anyone who asks, for a $20 fee. It is how an owner of
record or a host is matched to a person and a primary residence. A voter
whose residence address is confidential is listed with `PRIVATE` in its
place, and this repo has no other address for them. The site says where a
person votes, and where their voter, tax and business mail goes, only as a
community council in the Muni or a city elsewhere, and for a confidential voter
not where they vote, get voter mail or claim a primary residence. Its table of voter records holds only the
voters matched to a person on the site, with their name as listed, their
ascension number (the Division's number for a voter) and registration date, and
leaves out party, gender and voting history. A company's State filing is shown with
its addresses as filed, which for a small company can be an owner's home. All
of these addresses are in the downloadable database.

What this repo does not do:

- Store anything about guests. A booked night is an estimate from the
  calendar and names no one.
- Read anything that requires an account or is not public, except
  Facebook housing posts. Those are read by a separate scraper from a
  logged-in browser and kept private; this repo publishes only what a
  parser read from each post (kind of offer, size, prices, and the
  address of an advertisement to rent or sell), with the text
  replaced by hashes and no authors, photos, contact details or post
  text ([what is published](packages/facebook-import/README.md#what-is-published)).

To report a privacy problem with a specific record, email
<nicholas.b.crews@gmail.com> rather than opening a public issue.

## Documentation

- [Methodology](docs/methodology.md): where the data comes from, how the
  sources link, how history is kept, and what the data cannot tell you.
  Read its limitations before quoting a number.
- [Tables](docs/tables.md): every table and view, and how each is derived
- [docs/TERMINOLOGY.md](docs/TERMINOLOGY.md): the vocabulary the tables and docs use
- [`docs/research/`](docs/research): dated investigations behind the
  design decisions

## Contributing

To run the scrapers, change the schema, or work on the code, see
[CONTRIBUTING.md](CONTRIBUTING.md).
