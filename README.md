# Anchorage Housing

One free, open database of housing in the Municipality of Anchorage, from
Girdwood to Eklutna: who owns each parcel, what is built on it, how it is
licensed, and how it is used.

Those facts are public but spread over many websites, each with its own ids and
its own way of writing an address. This project reads them on a schedule, links
the records that describe the same dwelling, person or company, and publishes
the result as a single [DuckDB](https://duckdb.org) file. It is for housing
researchers, policy makers, journalists and anyone who lives here.

**Browse it at <https://anchoragehousing.info>.**

It is a work in progress. Tables and views still change, and some estimates are
rough: read the [limitations](docs/methodology.md#limitations) before quoting a
number.

## Use it

| To | Go to |
| --- | --- |
| Look around | the [explorer](https://anchoragehousing.info/explore): parcels, dwellings, listings, registrations, people and companies on one map and in linked tables |
| See one topic | the reports on the [homepage](https://anchoragehousing.info), such as [how much short-term rentals earn](https://anchoragehousing.info/reports/earnings), [who owns the housing](https://anchoragehousing.info/reports/housing-owners), [what property is worth and who pays the taxes](https://anchoragehousing.info/reports/tax-base) or [how much rent is](https://anchoragehousing.info/reports/rent) |
| Find listings whose registration doesn't line up with the Muni's records | the [registrations report](https://anchoragehousing.info/reports/registrations) |
| Ask in plain words | [an AI agent](#query-it-from-an-ai-agent) connected to the database |
| Write SQL | [the database file](#query-it-with-sql) |

## What's in it

| Source | What it gives |
| --- | --- |
| The Muni's parcel records | every parcel: outline, type, living units, appraised value, exemptions, owner of record |
| The Muni's license portal | short-term rental registrations and other business licenses |
| The Muni's permit reports | building permits, with work type, declared valuation and parcel |
| Airbnb | every listing in the Muni, its host, asking price, and which nights are open |
| Facebook housing posts | asking rents and sale prices, with a link to each post but not who posted it |
| HUD | Fair Market Rents for every Alaska borough and census area |
| The State of Alaska | business licenses; companies and their members and officers; the voter list |

Two things are built on top of the sources:

- **Dwellings**: each one that can be told apart, and the registrations and
  listings that belong to it. The rest are counted on their parcel.
- **People and organizations**: the people, companies and trusts behind the names in the
  sources, as rules and AI reviewers have linked them.

Sources update on their own schedules, most of them daily, and any one can
fall behind. The site's About page and the `source_freshness` view say when each was
last read. The license and permit sources cannot update, and `muni_permits` is
empty, while muni.org blocks the scrapes
([#126](https://github.com/NickCrews/anchorage-housing/issues/126)).

The database holds what the sources say, not estimates of it. Whether a closed
night was booked and what a listing earns are
[estimated on the site](docs/methodology.md#what-the-database-leaves-to-analysis),
where you can change the assumptions.

## What it's for

The project exists to put evidence behind housing policy, such as:

- How is each dwelling used: lived in by its owner, rented long-term, rented
  short-term, or empty?
- Who owns and runs the rentals, and do they live here?
- Does short-term renting pay more than renting long-term, and which rules
  would change that?
- When a rule changes, what changes with it?

Short-term rentals are covered in the most depth so far; long-term rentals and
vacant dwellings the least. [Questions](docs/questions.md) has the full list,
what the data can answer today, and the roadmap.

## Query it with SQL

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

Good places to start:

| Table or view | One row per |
| --- | --- |
| `property_parcels` | Muni parcel |
| `dwellings` | dwelling that can be told apart, with its parcel, owner, registrations and listings |
| `listings_active_with_registration` | active Airbnb listing, with the registration it shows |
| `calendar_current` | listing and night: open or closed |
| `registrations` | short-term rental registration |
| `people`, `orgs` | person, or company or trust, with what they own and host |
| `facebook_offers_located` | offer to rent, sell or find housing |

[Tables](docs/tables.md) describes every table and view, and the
[ids to join your own data on](docs/tables.md#join-keys).
[`policy_questions.sql`](docs/policy_questions.sql) has example queries.

## Query it from an AI agent

The MCP server at `https://mcp.anchoragehousing.info` lets an AI agent run
read-only SQL on the latest database and read its documentation. It needs no
account or key.

- **Claude, web or desktop**: Settings → Connectors → Add custom connector,
  with that URL.
- **Claude Code**:

  ```sh
  claude mcp add --transport http anchorage-housing https://mcp.anchoragehousing.info
  ```

- **Cursor, VS Code and other MCP clients**:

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

- **ChatGPT**: add it as a
  [custom MCP server](https://help.openai.com/en/articles/12584461-developer-mode-apps-and-full-mcp-connectors-in-chatgpt-beta),
  on the plans that allow one.

Then ask, for example, "Which hosts run the most active listings in Anchorage,
and how many of those listings show a registration?" An agent can misread a
field, so ask to see its query.

A query is stopped after 30 seconds, which some views over all dwellings, such
as `council_housing`, can exceed; download the file for those. How it works and
its other limits: [`packages/worker`](packages/worker/README.md#mcp-server).

## Privacy

The database and both sites publish names and addresses together with how
a dwelling is used: Airbnb hosts' names and bios; each STR
registration's registrant, address and parcel; and each parcel's owner of
record and mailing address. A registered listing links to all three.

Each piece is already public. Airbnb shows the listing and its host. The
Muni requires every listing to show its registration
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

The database also holds the State of Alaska's voter list: each voter's name,
residence and mailing address, precinct and registration dates. Party, gender and
voting history are left out. The list is a public record; the
Division of Elections provides it to anyone who asks, for a $20 fee. It is how an owner of
record or a host is matched to a person and a primary residence. A voter
whose residence address is confidential is listed with `PRIVATE` in its
place. They are still matched, by name and the mailing address on the list, to
parcels they own under their own name. The site says where a
person votes, and where their voter, tax and business mail goes, only as a
community council in the Muni or a city elsewhere, and for a confidential voter
only the State House district the list gives, not where they get voter mail or claim a
primary residence. Its table of voter records holds only the
voters matched to a person on the site, with their name as listed, their
ascension number (the Division's number for a voter) and registration date. The report on who owns all housing
compares owners with the voters at each address and shows only totals, never which dwellings look empty. The owners and operators report also
matches owners to voters by name and address, without a reviewer, and lists each
owner by name with where they likely live: at the dwelling, in the Muni,
elsewhere in Alaska or outside it, and whether an AI reviewer or a rule made the match. For an owner
linked to a confidential voter, it says only whether they live in the Muni, never at a
dwelling. Where the name and mailing address alone suggest such a voter, it uses the
precinct on that record only to say whether they live in the Muni, and any closer
place comes from their property records. A company's State filing is shown with
its addresses as filed, which for a small company can be an owner's home. All
of these addresses are in the downloadable database.

What this repo does not do:

- Store anything about guests. A booked night is an estimate from the
  calendar and names no one.
- Read anything that requires an account or is not public, except
  Facebook housing posts, some of them in groups only members can see. Those
  are read by a separate scraper from a logged-in browser and kept private;
  this repo publishes only what a parser read from each post (kind of offer, size, prices, and the
  address of an advertisement to rent or sell), with the text
  replaced by hashes and no authors, photos or contact details, and
  of the post's text only short excerpts behind each value ([what is published](packages/facebook-import/README.md#what-is-published)).

To report a privacy problem with a specific record, email
<nicholas.b.crews@gmail.com> rather than opening a public issue.

## Documentation

- [Methodology](docs/methodology.md): where the data comes from, how the
  sources link, how history is kept, and what the data cannot tell you
- [Tables](docs/tables.md): every table and view, and how each is derived
- [Terminology](docs/TERMINOLOGY.md): the vocabulary the tables and docs use
- [Questions](docs/questions.md): what the project sets out to answer, how far
  it gets, and the roadmap
- [Research](docs/research): dated investigations behind the design decisions

## Questions, mistakes and ideas

Found something wrong, or have a question or an idea? Email
<nicholas.b.crews@gmail.com>, or open an
[issue](https://github.com/NickCrews/anchorage-housing/issues) if you use
GitHub. A link to the page you were looking at helps. For a privacy problem,
email rather than opening an issue, since issues are public.

## Contributing

To run the scrapers, change the schema, review links between records, or work on
the site, see [CONTRIBUTING.md](CONTRIBUTING.md).
The code is under the [MIT license](LICENSE).
