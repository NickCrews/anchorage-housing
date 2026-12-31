# Questions

The questions this project is built to answer, how far the data answers each
today, and what is planned.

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

## What can be answered today

Quoted questions are reports on the [site](https://anchoragehousing.info).
Read the [limitations](methodology.md#limitations) before quoting a number.

| # | Answered today | Missing |
| --- | --- | --- |
| 1 | How many dwellings there are on every parcel (`parcel_dwellings`). Which are listed or registered as short-term rentals, and which parcels carry a homeowner exemption (`dwellings`, `council_housing`). What kinds of dwellings each neighborhood has ("What housing is there?"), and how many have their owner living there, an owner with several, or an owner with just that one ("Who owns the housing?") | Which of the rest are rented long-term, empty or seasonal |
| 2 | Whole dwelling or room for every listing. For registered listings, whether the owner of record claims the homeowner exemption on the parcel | Whether the owner lives on site, seasonality and past use: the Muni asks registrants all three but does not publish the answers |
| 3 | Estimated nightly, shown by month, per listing, host and dwelling, and by size, building, neighborhood and sort of owner ("How much do short-term rentals earn?") | Hosts' listings outside the Muni |
| 4 | Each listing's asking price for its earliest open stay, every day ("How much do short-term rentals earn?"). Long-term asking rents by size, neighborhood and kind of building ("How much is rent?"), and sale prices, from Facebook posts | What guests actually paid: a booked night has no price. Signed rents and closed sales. Rent and sale estimates reliable enough to quote |
| 5 | Open or closed for every listing and night; closed nights estimated as booked or closed by the host ("How much do short-term rentals earn?") | Airbnb does not say why a night is closed, so booked nights are a range |
| 6 | Owner kind and where their tax bill goes, for registered listings. The people and companies behind owners, registrants and hosts, where a reviewer has linked them, and where those people vote. Where owners and operators live, how many dwellings each has, and who runs them for whom ("Who owns short-term rentals?"). Which dwellings [example rules](https://anchoragehousing.info/reports/policy) would affect | Owners of listings that show no registration. Names no reviewer has linked yet (`name_link_stats`) |
| 7 | Earnings against an estimated long-term rent for each dwelling listed whole, for a cost of running it that the reader chooses ("How much do short-term rentals earn?"). Asking rents from Facebook. What a tax incentive to rent long-term would change for owners, homes and tax bills ("Would a tax break turn short-term rentals into long-term homes?") | A full year of earnings; signed Anchorage rents; what it costs to run a short-term rental; a rent estimate reliable enough for one dwelling |
| 8 | Listed dwellings by community council, as a share of all dwellings there, by kind of building, and how many are mainly short-term rentals ("Where are short-term rentals?"). `dwellings` and `council_housing` count dwellings, and the share of each council's living units listed whole. The share of houses with no one registered to vote, by where the owner lives, is a sign of second homes ("Who owns the housing?") | Whether several registrations at one address with no unit designator are rooms or separate dwellings, until a reviewer says |
| 9 | Guest nights and guest capacity per night ("How do short-term rentals affect the economy?") | Hotel rooms and occupancy by night |
| 10 | Estimated room tax by month ("How do short-term rentals affect the economy?"), and the share of earnings from the dwellings that earn most ("How much do short-term rentals earn?") | The room tax the Muni actually collected, to check the estimate |
| 11 | Active listings whose registration does not line up with the Muni's records, each a lead to check, at <https://anchoragehousing.info/reports/registrations> | |
| 12 | Daily listing and calendar records since collection began in September 2026 | A list of rule changes and their dates, and a before-and-after view |

## Roadmap

**Work in this repo**

- Telling long-term rentals and vacant dwellings apart from the rest, so
  question 1 covers how every dwelling is used.
- Reviewing `dwelling_conflicts` and recording facts in `curated/dwellings/`,
  starting with addresses whose registrations carry no unit designator.
- Linking more owners, registrants and hosts to people and companies in
  `curated/names/`.
- Companies the State has dissolved, which its download leaves out
  ([#133](https://github.com/NickCrews/anchorage-housing/issues/133)).
- Checking the [price model](../packages/price-model/README.md)'s rent and sale
  estimates until they are reliable enough to quote.
- Vrbo and other platforms. A registration with no Airbnb listing may be
  rented elsewhere.
- Marking listings that are still on Airbnb but no longer rented
  ([#85](https://github.com/NickCrews/anchorage-housing/issues/85)).
- An address for more of the listings that show no registration id, beyond
  those a reviewer has matched to one
  ([address research](research/airbnb/address-deanonymization.md),
  [registration inference](research/registration-inference/README.md)).
- Detecting a host who deletes a listing and relists it under a new id.
- A dated list of rule changes, and a view comparing before and after each.
- Each building permit's status, inspections, work description and trade
  permits, from the Muni's per-permit lookup
  ([research](research/muni-building-permits.md)), and apartment dwelling
  counts, which the monthly reports stopped printing in December 2022.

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
  short-term rental earnings with a year of rent.
