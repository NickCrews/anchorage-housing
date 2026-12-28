# Vrbo as a second rental platform

Investigated 2026-12-27 and 28. Fourteen listing pages were read;
nothing was stored in the database.

**Summary:** Vrbo's listing pages can be read with the client airbnb-dlp uses,
and fit the listing model well. Some give the Muni's
registration id, though only one of nine found without searching for ids did. Most
map pins are on the right parcel, but not all. They do not fit the host model: a host
has a name but no account id, and there are no co-hosts. Every
page that lists listings is challenged, so there is no known way to find every one
in the Muni, and the calendar and review requests are known but untested.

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
| impit, with Chrome's TLS fingerprint | From the same container, five listing pages of five requested gave HTTP 200, 8 seconds apart, with no challenge. This is airbnb-dlp's transport. Pages that lead to listings were challenged; see below. Sitemaps, larger volumes and GitHub's runners were not tried. |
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

A listing that is gone redirects to a landing page, and so to a challenge: 2482826
did. A client must not follow redirects, or one dead listing ends its run.

### A sample found without searching for ids

Fifty listings from neutral web searches ("Vrbo downtown Anchorage Alaska apartment
rental") were to be read, stopping at the first challenge. The tenth was the dead
listing above, so nine were read, too few for a rate:

| Vrbo listing | Shows an id | What our database has |
| --- | --- | --- |
| 4180531 | STR20260076, active | No Airbnb listing shows it. Pin 268 m from the registered parcel. |
| 1139650 | no | Pin 1 m from a parcel with STR20261966. Its Airbnb listing has the same host first name. |
| 2882123 | no | An Airbnb listing 135 m away, also a yurt with a bathhouse, same host first name: STR20260282. |
| 2907835 | no | An Airbnb listing 182 m away with nearly the same title, same host first name: STR20262075. |
| 644416 | no | The host's names match the owners of a parcel 24 m away, with STR20260439. |
| 1335678, 7687397ha, 4907136ha | no | No match found nearby. |
| 1226407 | no | Pin 192 m from the nearest parcel, so it is not on the home. |

Three of nine look like homes also on Airbnb. These matches are by eye, from names
and distance, and none was reviewed. A page that loads does not prove the listing
still takes bookings, so a missing id is not evidence of a broken rule.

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

Read from the JavaScript the listing page loads, not tried. Both are GraphQL POSTs,
whose `propertyId` or `eid` is the Expedia id, not the one in the URL:

- `PropertyRatesDateSelectorQuery`: each day's `available`, `displayPrice`,
  `checkinValidity`, `checkoutValidity`, and minimum and maximum stay.
- `ReviewsQuery`: pages of reviews by `startIndex` and `size`, each with an `id` and
  `submissionTimeLocalized`.

## Fit with the Airbnb model

Listing facts, pins and hosts are from the five pages, in the JSON of
`window.__APOLLO_STATE__`. Calendars and reviews are not in a page's HTML: the
page loads them with later requests, which were not tried. What is said of those
is from sample output published by two Apify actors
([memo23](https://apify.com/memo23/vrbo-scraper),
[mlg14](https://apify.com/mlg14/vrbo-scraper)).

| Concept | Fit | Differences |
| --- | --- | --- |
| Listing | Good | Name, pin, capacity (`Sleeps 6`), bedrooms (`3 bedrooms`), description and photos are there. Ratings are out of 10, not 5. |
| Pin | Better, not always exact | On the five listings found by id, 1 to 16 m from the centroid of the registered parcel. In the sample above, one was 268 m off and one was on no home. Airbnb's pins for two of the same homes are marked approximate. No field seen says whether a Vrbo pin is exact. The page also has the city's coordinates, which are not the listing's. |
| Listing id | Needs care | The id in the URL can end in letters (`4737753ha`), which a BIGINT cannot hold. Numeric ones are in the same range as old Airbnb ids, so they can collide. Each property also has a numeric Expedia id (`91911568`), which would fit. |
| Registration | Often missing | Same id, usually in the description. One of nine in the sample shows it, so most would need matching by pin, host name and title. |
| Calendar | Good on paper | The page's own query has availability, minimum stay and a price by day. memo23's sample has the same. mlg14 says it could not get calendars. |
| Quote | Good | The page prices a stay that Vrbo picks: a total and an average per night. Other dates were not tried. |
| Reviews | Not verified | Posting date, and "Stayed 2 nights in May 2026" where Airbnb gives one of four labels. |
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

1. Finish the sample of 50 without following redirects.
2. Try the calendar and review requests on a few of them.
3. Find a complete list. Vrbo's own search is challenged, and `robots.txt` disallows
   it and names no sitemap. That leaves a paid provider's search or Expedia's
   permission.
4. If that is worth having, add `platform` and the text `listing_id` with
   Airbnb alone, then the dwelling-level counts, then Vrbo.
