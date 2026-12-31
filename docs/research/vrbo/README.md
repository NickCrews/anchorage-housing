# Vrbo as a second rental platform

Investigated 2026-12-27 to 31. Forty-nine listing pages were read; nothing was
stored in the database.

**Summary:** Vrbo's listing pages can be read with the client airbnb-dlp uses,
and fit the listing model well. About half of a sample of 45 are on
Airbnb too. Of those that are not, one in 23 shows a registration id. There
is no host account id and there are no co-hosts. Two things block a daily source: every
page that lists listings is challenged, so there is no known way to find every one in
the Muni, and calendars and reviews could not be read by any route tried.

What this says about our coverage is at <https://anchoragehousing.info/about/coverage>.

## Size

- Vrbo's own Anchorage landing pages, as indexed by a search engine, say about
  1,150 to 1,200 properties. Their boundary is unknown, and the figure may
  include places outside our definition of a listing.
- An undated AirDNA page splits Anchorage's rentals into 69% Airbnb only, 9%
  Vrbo only and 22% both. If that holds, Vrbo adds about 10% more
  rentals, and a second listing for about a quarter of those on Airbnb.
- In our database, 2,818 registrations are active; 895 are shown by no active
  Airbnb listing, and 749 are for no dwelling with one. Vrbo-only rentals are
  somewhere in those, along with direct bookings and idle registrations.

Booking.com is the other candidate. Its Anchorage count was not found, it mixes
in hotels, and it also answered with a JavaScript challenge.

## Registration ids join

A search engine's index of vrbo.com gave registration ids for five listings, and
their pages confirm them. All five are active registrations with a parcel:

| Vrbo listing | Registration | Active Airbnb listing showing it |
| --- | --- | --- |
| 4097387 | STR20260644 | 1163377438491255084 |
| 3297472 | STR20262279 | 31471150, with the same name |
| 4737753ha | STR20260625 | none |
| 9720008ha | STR20262508 | none |
| 773626 | STR20261897 | 715065 |

Only 3297472 has it in a field of its own, "Property Registration Number" under
"Important information". The other four have it in the description ("MOA
#STR20261897"), so a parser needs both. These five were found by their ids, so
they say nothing about how many listings show one.

AMC 10.90.020 requires the id on every hosting platform.

## Access

| Route | Finding |
| --- | --- |
| Plain requests (curl) | From a cloud container, every vrbo.com page tried except `robots.txt` gave HTTP 429 and a "Bot or Not?" page, on the first request. |
| impit, with Chrome's TLS fingerprint | From the same container, every request for a listing page gave HTTP 200, or a redirect for a listing that was gone, 8 seconds apart. This is airbnb-dlp's transport. Pages that lead to listings were challenged; see below. Sitemaps, a run over hundreds of listings, and GitHub's runners were not tried. |
| `robots.txt` | Disallows `/search?` for general bots. Listing pages are not disallowed. |
| Terms | The site license excludes scraping, data mining, robots and spiders (read through a search result; the page itself is challenged). |
| Expedia's XAP partner API | Has weekly files of Vrbo properties, with manager names, but is limited to approved partners, and its [terms](https://developers.expediagroup.com/xap-apis/api/resources/terms-and-conditions) say "not share or redistribute our API or Travel Content to any third party". Unusable for a public database without a separate agreement. |
| Paid scrapers | SerpApi and several Apify actors sell the data; Apify prices seen were $2.50 to $5 per 1,000 rows, a few dollars per pass over Anchorage. |
| A person's own browser | How the Facebook posts are collected. Hard to run daily. |

Airbnb's [terms](https://www.airbnb.com/help/article/2908) also forbid "bots,
crawlers, scrapers, or other automated means", so terms do not separate the two
sites. A Vrbo client should keep airbnb-dlp's limits: a slow pace, no proxies or
IP rotation, no solving challenges, and stopping at the first one.

### Finding listings

Vrbo guards the pages that lead to listings and not the listings themselves. All
from one container, a request or two each, with nothing done to get past a challenge:

| Page | Client | Result |
| --- | --- | --- |
| Listing | impit | 200, before and after the challenges below |
| `anchorage-borough` landing page | impit | 429, "Bot or Not?" |
| Home page, to use the search bar | headless Chromium | 429, "Bot or Not?" and a CAPTCHA |
| `/search?destination=Anchorage` | impit | 429, "Bot or Not?" |

The listing page loaded seconds before the search was refused, so the address was
not blocked as a whole.

A web search engine limited to vrbo.com does find listings: three searches, for
Midtown, Eagle River and Girdwood, gave 23 not seen before. That suits a sample. It
cannot give a count: coverage is unknown, some results are old, and a missing
listing does not mean it was taken down.

A listing that is gone redirects to a landing page, and so to a challenge. A client
must not follow redirects, or one dead listing ends its run. With that, 40 requests in a row,
8 seconds apart, met no challenge.

### A sample found without searching for ids

Fifty listings from neutral web searches ("Vrbo downtown Anchorage Alaska apartment
rental"). Five were gone; 45 were read. Each was looked for among the Airbnb listings
near its pin, by registration id, title and host name, back to our first scrape
on 2026-09-24:

| On Airbnb | Listings | Show an id on Vrbo | Vrbo ids |
| --- | --- | --- | --- |
| Now | 22 | 9 | 1139650, 2907835, 2882123, 1226407, 2747905, 2250794, 1712462, 754733, 73981, 5364171, 4097387, 1381687, 4623389ha, 9341887ha, 2786133, 5542304, 666645, 1375021, 1141707, 3053337, 9362968ha, 2477457 |
| Until 2026-09-30 | 10 | 0 | 7687397ha, 4907136ha, 20082465ha, 9604722ha, 9503019ha, 5364149, 7626139ha, 176887, 663783, 4335899 |
| Not found | 13 | 1 | 644416, 1335678, 4180531, 1618079, 1235896, 1267705, 3179523, 2915869, 1073610, 4709781, 3093248, 752972, 5073115 |

- Airbnb had 2,459 listings on 2026-09-30 and 2,209 the next day. Of the 220 last
  seen on the 30th, 210 had never shown a registration id. The timing suggests Airbnb began to
  require one; no announcement was looked for.
- 71% of the sample was on Airbnb at some time since September, which is what AirDNA's
  split [above](#size) implies (22 of 31). Now it is 49% (95% range 35% to 63%).
- With about 1,175 Vrbo listings, Airbnb's 2,253 are about 79% of the listings on either
  site, or 76% counting only whole homes (1,934). Sampling error alone gives 75% to 84%. A Vrbo
  count of 840 (AirDNA's ratio) to 1,400, or a few wrong or missed matches, moves the estimate to
  between 75% and 84% before sampling error, so 70% to 90% is a fair range. It is a judgment, not a
  95% interval.

Limits: matches were made by eye and not reviewed. The least sure are by host and
place alone (1139650, 4623389ha, 1141707, 9503019ha, 7626139ha, 4335899). A search engine's results are not
a random sample, and the searches named neighborhoods, so the sample says nothing
of where Vrbo listings are. A page that loads does not prove the listing still takes
bookings, and an owner may be registered without showing it, so a missing id is
not evidence of a broken rule.

### Existing clients

None found that does what airbnb-dlp does. Searched npm by keyword, PyPI by likely
names, and the web:

- Paid APIs: SerpApi, StayingAPI, ScraperCompany and Apify actors.
- `@striderlabs/mcp-vrbo` (npm) drives a browser by guessed CSS selectors, and is
  built around logging in to book.
- `2scraper/vrbo-scraper` (GitHub, seen only in search results) covers search and
  property pages, using proxies and a CAPTCHA-solving service.
- `homeaway` and `homeaway-sdk` (npm) are clients of the old HomeAway API, last
  released in 2018. `ridiculous/vrbo-calendar-scraper` (Ruby) has examples from 2015.

### Calendar and review requests

Both are GraphQL POSTs to `/graphql`, whose `propertyId` or `eid` is the Expedia id, not
the one in the URL: `PropertyRatesDateSelectorQuery` (each day's availability, price and
stay limits) and `PropertyReviewsQuery`. None of these gave either:

| Route | Result |
| --- | --- |
| The queries, sent by impit | 429, "Provisioned request rate has been exceeded", on the first request |
| The listing page in headless Chromium | The page loads, but every `/graphql` request it makes itself gets the same 429 |
| The page's own reviews request, repeated by impit some time later | The same 429 |
| The listing page with dates in its URL | 200, but no price or availability in the HTML, which leaves them to `/graphql` |
| The same property on expedia.com and hotels.com | 429, "Bot or Not?" |

A listing page does give its number of reviews and its rating. Reading that
number daily would count new reviews, though not when those guests stayed.

## Fit with the Airbnb model

Listing facts, pins and hosts are from the five pages, in the JSON of
`window.__APOLLO_STATE__`. Calendars and reviews are not in a page's HTML, and
the requests for them were refused. What is said of those
is from sample output published by two Apify actors
([memo23](https://apify.com/memo23/vrbo-scraper),
[mlg14](https://apify.com/mlg14/vrbo-scraper)).

| Concept | Fit | Differences |
| --- | --- | --- |
| Listing | Good | Name, pin, capacity (`Sleeps 6`), bedrooms (`3 bedrooms`), description and photos are there. Ratings are out of 10, not 5. |
| Pin | Better, not always exact | On the five listings found by id, 1 to 16 m from the centroid of the registered parcel. In the sample above, one was 268 m off, one was on no home, and three listings of one host shared a single pin. Airbnb's pins for two of the same homes are marked approximate. No field seen says whether a Vrbo pin is exact. The page also has the city's coordinates, which are not the listing's. |
| Listing id | Needs care | The id in the URL can end in letters (`4737753ha`), which a BIGINT cannot hold. Numeric ones are in the same range as old Airbnb ids, so they can collide. Each property also has a numeric Expedia id (`91911568`), which would fit. |
| Registration | Often missing | Same id, usually in the description. 10 of the 45 in the sample show it, so most would need matching by pin, host name and title. |
| Calendar | Could not be read | The page's own query has availability, minimum stay and a price by day. memo23's sample has the same. mlg14 says it could not get calendars. |
| Quote | Good | The page prices a stay that Vrbo picks: a total and an average per night. Other dates were not tried. |
| Reviews | Could not be read | The page gives their number. The Apify samples have a posting date, and "Stayed 2 nights in May 2026" where Airbnb gives one of four labels. |
| Host | Poor | A name, sometimes with a surname, and a photo, but no account id. The two listings by Evolve, a management company, name it differently (`Evolve`, `Evolve Vacation Rental Network`) but share a `partner_profile/<uuid>` in the photo's URL, which may identify a manager. The other hosts' photo URLs name the listing instead. |
| Co-host | None | Vrbo is reported not to show any. |

## Suggested design

**Store separately, read together.** Keep `airbnb_*` as they are and add
`vrbo_*` observation tables that hold what Vrbo says. Combine them in the views
everything else reads: `listings`, `calendar_current`, reviews. This keeps the
rule that a table's name starts with its source, and a new platform cannot
alter Airbnb's history.

- **One id column.** Make `listing_id` in the views text that names its platform
  (`airbnb:31471150`, `vrbo:4737753ha`), with `platform` and
  `platform_listing_id` beside it. The alternative, joining on
  `(platform, listing_id)`, gives wrong rows without an error wherever a
  join forgets `platform`. The cost is a breaking change for anyone who
  joins on `listing_id`, and for `curated/dwellings/` and site links.
- **Hosts stay per platform.** Leave `host_id` NULL for Vrbo, and keep the host's name on the listing. People and
  organizations are already the level above accounts: link Vrbo names there,
  through the registration's owner and registrant. Without an id, hosts of the
  same name cannot be told apart, so do not make one up from the name.
- **Decide what to publish of a pin.** A Vrbo pin can give the address of a
  listing that shows no registration id, which an approximate Airbnb pin does not.
- **Unknown is not none.** Vrbo co-hosts are NULL, not `[]`.
- **Count dwellings, not listings.** One dwelling on both sites is two listings,
  and a booking on either usually closes both calendars. Adding up
  listings would double its nights and earnings. Every headline count, the
  booking estimates, portfolio sizes, `listing_components` and the
  `several_whole_listings` conflict need a rule for the same dwelling listed on two
  platforms.

So most of the project can treat both as rental platforms. The exceptions are
scraping, host accounts and co-hosts, and the double counting is the largest
piece of work.

## Next steps

1. Read a larger sample now and then, to keep the coverage estimate current. It needs
   only listing pages.
2. Find a source for calendars. Without one, Vrbo adds listings but no bookings or
   earnings. A paid provider is the only one left untried.
3. Find a complete list. Vrbo's own search is challenged, and `robots.txt` disallows
   it and names no sitemap. That leaves a paid provider's search or Expedia's
   permission.
4. If that is worth having, add `platform` and the text `listing_id` with
   Airbnb alone, then the dwelling-level counts, then Vrbo.
