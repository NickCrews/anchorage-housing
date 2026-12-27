# Vrbo as a second rental platform

Investigated 2026-12-27. Nothing was scraped or stored.

**Summary:** Vrbo's data fits the listing, calendar and review model, and its
pages show the Muni's registration id, so listings on both sites can be tied to
one dwelling. It does not fit the host model: no source seen gives a host
account id, and there are no co-hosts. The blocker is access. Vrbo answered
plain requests with a bot challenge, and Expedia's partner API forbids
redistribution.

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

A search engine's index of vrbo.com gave registration ids for four Anchorage
listings. All four are active registrations with a parcel:

| Vrbo listing | Registration | Active Airbnb listing showing it |
| --- | --- | --- |
| 4097387 | STR20260644 | 1163377438491255084 |
| 3297472 | STR20262279 | 31471150, with the same name |
| 4737753ha | STR20260625 | none |
| 9720008ha | STR20262508 | none |

One is under "Important information" as "Property Registration Number". Another
listing, 773626, has its id as free text ("MOA #STR20261897"), so a parser needs
the description too. This says ids can be joined, not how many listings show one.

AMC 10.90.020 requires the id on every hosting platform.

## Access

| Route | Finding |
| --- | --- |
| Plain requests | From a cloud container, every vrbo.com page tried except `robots.txt` gave HTTP 429 and a "Bot or Not?" page, on the first request. Not tried from GitHub's runners or a home connection. |
| `robots.txt` | Disallows `/search?` for general bots. Listing pages are not disallowed. |
| Terms | The site license excludes scraping, data mining, robots and spiders (read through a search result; the page itself is challenged). |
| Expedia's XAP partner API | Has weekly files of Vrbo properties, with manager names, but is limited to approved partners, and its [terms](https://developers.expediagroup.com/xap-apis/api/resources/terms-and-conditions) say "not share or redistribute our API or Travel Content to any third party". Unusable for a public database without a separate agreement. |
| Paid scrapers | SerpApi and several Apify actors sell the data; Apify prices seen were $2.50 to $5 per 1,000 rows, a few dollars per pass over Anchorage. They get past the challenge on the buyer's behalf, so the terms question remains. |
| A person's own browser | How the Facebook posts are collected. Same terms question, and hard to run daily. |

Airbnb's [terms](https://www.airbnb.com/help/article/2908) also forbid "bots,
crawlers, scrapers, or other automated means", so terms do not separate the two
sites. The bot challenge does: Airbnb serves airbnb-dlp, which sends Chrome's TLS
fingerprint and stops when it meets a challenge. Whether Vrbo would serve the same
client was not tested.

## Fit with the Airbnb model

Vrbo's pages could not be read, so this rests on sample output published by
[SerpApi](https://serpapi.com/vrbo-property-api), two Apify actors
([memo23](https://apify.com/memo23/vrbo-scraper),
[mlg14](https://apify.com/mlg14/vrbo-scraper)) and
[Expedia](https://developers.expediagroup.com/xap/products/xap/static-data-platform/references/vacation-rental-data).
Check it against real Anchorage pages before writing a schema.

| Concept | Fit | Differences |
| --- | --- | --- |
| Listing | Good | Name, pin, capacity, bedrooms and bathrooms are there. Bedrooms and bathrooms are numbers, not text. Ratings are out of 10, not 5. Whether a pin is exact is not stated. |
| Listing id | Needs care | The id in the URL can end in letters (`4737753ha`), which a BIGINT cannot hold. Numeric ones are in the same range as old Airbnb ids, so they can collide. Expedia has a second id for each property. |
| Registration | Good | Same id, sometimes only in the description. |
| Calendar | Probably good | memo23's sample has availability and minimum stay by night, plus a price Airbnb lacks. mlg14 says it could not get calendars. |
| Quote | Good | Total for a stay, with fees and taxes. |
| Reviews | Good, more detailed | Posting date, and "Stayed 2 nights in May 2026" where Airbnb gives one of four labels. |
| Host | Poor | A name, bio and photo, but no account id in any sample. Names can include a surname. |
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
- **Hosts stay per platform.** Leave `host_id` NULL for Vrbo unless real pages
  turn out to have an account id, and keep the host's name on the listing. People and
  organizations are already the level above accounts: link Vrbo names there,
  through the registration's owner and registrant. Without an id, hosts of the
  same name cannot be told apart, so do not make one up from the name.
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

1. Settle access: ask Expedia Group for permission to publish a limited set of
   fields, or decide whether a paid provider is acceptable.
2. Get about 50 Anchorage listings by that route. Measure how many show a
   registration id, how many are also on Airbnb, and whether calendars and
   a host id are available.
3. If that is worth having, add `platform` and the text `listing_id` with
   Airbnb alone, then the dwelling-level counts, then Vrbo.
