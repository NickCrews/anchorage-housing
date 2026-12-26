# `@anchorage-housing/airbnb-scraper`

Runs the Airbnb scraper and writes what it returns to the database defined in
`packages/db`.

- `scrape.ts`: the Airbnb scrape
- `airbnb.ts`: its requests, over [airbnb-dlp](https://github.com/NickCrews/airbnb-dlp):
  the search area, which stay to price, which listings' reviews to read, and
  the Anchorage registration id
- `store.ts`: the writes
- `checks.ts`: the quality checks each run ends with, and the thresholds they
  hold a run to

The Muni's licenses are read by `packages/licenses-scraper`, a separate app writing
the same database.

airbnb-dlp returns records in memory; this package decides what to store and
how. `test/e2e` replays a recorded live scrape of a few blocks through the
whole run.

```sh
pnpm scrape airbnb
pnpm scrape airbnb --verbose --db /tmp/scratch.duckdb
```

A run searches the Anchorage bounding box, keeps the listings inside the
Municipality's boundary (`utils/src/muni_geography`), fetches every listing's
page and calendar, reads some listings' reviews, writes the day to the
database, and runs the data-quality checks.

## airbnb-dlp

Each airbnb-dlp repair of an airbnb.com change is a patch release, so keep
the lockfile current to pick repairs up. When Airbnb
changes something, upgrading it is the first fix to try; report what remains
[upstream](https://github.com/NickCrews/airbnb-dlp/issues).

## Fetch everything, then write everything

`scrapeAirbnb` makes every network request (search, then a page and a calendar
per listing) before touching the database, then does all writes in a single
`db.transaction`.

DuckDB autocommits each statement, so without the transaction a crash during
the writes would leave a partial day that every query reads as complete.
`recordObservations` also deletes a date's rows before re-inserting them, so
a crash between the two would drop the day. A run therefore records a whole
day or nothing. The failed-run row in `airbnb_scrape_runs` is written after the
rollback so it is not rolled back with the run.

The network passes stay outside the transaction because they take most of an
hour. A single listing's failed page or calendar fetch is recorded as an
error rather than aborting the run, and the failure-rate checks judge them in
aggregate.

## Listing-page pass

Every run fetches each listing's own page for fields the search response
lacks or reports unreliably: whether `location_lat`/`location_lng` is the
real position or jittered, the text under the map and whether Airbnb marks
the location verified, the municipal STR registration id, the primary host's
user id and profile id, the co-hosts, listing type, building type, guest, bed, bedroom and bathroom
counts, and photos. All but photos are stored on the same `airbnb_listing_observations`
row as the search fields. When a page fetch fails, the `listings` view
carries the previous values forward.

The registration id is Anchorage's: `registrationId` in `airbnb.ts` reads
`STR` and its digits out of the host's "Registration Details" text, which
airbnb-dlp returns as written. The text itself is stored as
`registration_text`, and the `listings` view derives the boolean
`claims_exempt` from it: true when the text is `Exempt`, NULL on versions
from before the text was stored.

The pass has no flag to skip it. A skipped pass would write rows whose page
fields are carried forward from an earlier day, and nothing in the database
could tell those rows from freshly read ones. See
[`docs/research/airbnb/pdp-location-payload.md`](../../docs/research/airbnb/pdp-location-payload.md),
[`docs/research/airbnb/pdp-host-id.md`](../../docs/research/airbnb/pdp-host-id.md)
and [`docs/research/airbnb/pdp-listing-attributes.md`](../../docs/research/airbnb/pdp-listing-attributes.md).

## Price-quote pass

After the calendar pass, each run asks for the price of one stay per
listing: the first of airbnb-dlp's `bookableStays` checking in tomorrow or
later, which is the earliest bookable stay of the listing's minimum number
of nights (`fetchPriceQuotes` in `airbnb.ts`). A fully booked listing gets no
quote. The total and its breakdown are stored on the day's
`airbnb_listing_observations` row; a stay Airbnb will not quote keeps its
check-in and nights with a NULL total. Nightly rates are left to analysis. See
[`docs/research/airbnb/calendar-price.md`](../../docs/research/airbnb/calendar-price.md).

## Review passes

Two passes read reviews, and both store each review's id, when it was posted and
Airbnb's label for the length of the stay in `airbnb_reviews`. Guests mostly
post on the day they check out, so a review is evidence that a stay ended
that day (`packages/booking-model`). The text, the rating and the reviewer are not
kept. Each read also adds the listing's review count to `airbnb_review_reads`.

- **First reviews** reads every review of the listings not resolved yet, and
  stores each one's oldest date in `airbnb_listing_first_reviews`, from which the
  `listings` view derives `first_available_date_est`. A listing is resolved
  once: a first review never changes, and a listing with no reviews stores
  NULL and is not resolved again, since a later first review would fall after its
  `first_seen_date` and couldn't change the estimate. Airbnb sorts reviews newest
  first, so reaching the oldest takes one request per page of reviews. A cheaper way is
  [NickCrews/airbnb-dlp#43](https://github.com/NickCrews/airbnb-dlp/issues/43).
- **Newest reviews** reads one page of every listing never read, then of
  those read longest ago, so each listing is read about once a week
  (`dueForReviews` in `store.ts`). Reviews stay on the listing, so reading them
  daily would add requests and no information.

Each pass stops at its time budget, so a backfill spans several runs. A failed
listing writes nothing and is read by a later run. The checks
`first_review_failure_rate` and `review_failure_rate` are warnings: failing the run
would withhold that day's calendar and listings, which can't be scraped after
the fact.

## Host pass

Every listing page carries its primary host's profile card (name, bio,
`timeAsHost`), so the host pass makes no requests. airbnb-dlp drops a card
that names another account than the page's host. `collectHostCards` reduces
the run's pages to one card per distinct host (about 2 listings per host),
taking the lowest listing id's reading when they differ, so a re-run records
the same thing. `recordHostObservations` writes a row for every host with a
listing observed that day, including hosts whose only page failed.

## Co-hosts

Each page names the listing's co-hosts, with a first or business name and a
profile id, stored on the day's row as `cohosts`. They are not in the version
key. Airbnb gives no account id for a co-host, and an account's profile id is a
different number, so the row also stores the primary host's `host_profile_id`:
it is how `listing_cohosts` finds the `host_id` of a co-host who hosts other
listings. `host_id` stays the key for hosts, because the entity and lodging
decisions are made about it. The `host_profile_id_stable` check warns if the
two ids stop matching one to one.

## Request budget

A run makes about `3N` requests for N listings, a page, a calendar and a
price quote each (the host pass adds none), plus search's, which airbnb-dlp
splits by price and area until no query hits Airbnb's result cap. At ~2600
listings that is ~8000 requests. The first-review pass adds a request per
page of reviews of each unresolved listing, up to its budget, and the
newest-review pass one for about a seventh of the listings.

One airbnb-dlp client paces every request of a run. Its pace adapts to
Airbnb: it speeds up while requests are served normally, and a 429 halves it
and pauses every request for as long as Airbnb asks. If Airbnb keeps
rate-limiting or refuses the client, airbnb-dlp ends the call as `Blocked`
and the run aborts. A single listing's failure is counted, and the
failure-rate checks judge them in aggregate.

## Design decisions

- **Change-only storage for the calendar, a row per day for listings.**
  - `airbnb_calendar_status` stores only changed nights (via `status_hash`). A full
    daily snapshot would be ~2600 listings × ~365 nights = ~950k rows/day.
  - `airbnb_listing_photos` stores a listing's gallery only when it differs from
    the previous one. A median of ~17 URLs on every daily row would dominate
    the published file, which the site downloads whole.
  - Photos are not in the version key. Hosts reorder and replace photos far
    more often than a listing changes.
  - `airbnb_listing_observations` is ~2600 rows/day and compresses well, so it
    stores every day and `listings` is a view: `listing_versions` rebuilds
    `valid_from`/`valid_to` with gaps-and-islands, and `listing_activity`
    derives first/last/page-seen dates.
- **Add listing columns to `airbnb_listing_observations`, not `listings`.** If a
  change to the column should open a new version, also add it to
  `VERSION_KEY_SQL` in `packages/db/src/views.ts`. Leave out values that move most days
  (price, review count).
- **Hosts are stored the same way.** `airbnb_host_observations` is append-only with
  a `profile_read_ok` flag, and `hosts` rebuilds versions with the same
  gaps-and-islands and carry-forward as `listings`. Name and bio are the
  version key. `timeAsHost` grows monthly, so `host_activity` summarizes it
  as the earliest implied start date plus the spread between readings, and
  `host_start_date_stable` warns when that spread exceeds
  `HOST_START_MAX_SPREAD_DAYS`. The host checks are warnings because the
  views carry every host's last read forward.
- **Portfolio size is counts, not a classification.** `host_listing_portfolios` is
  derived from `airbnb_listing_observations.host_id` with no extra requests, as a
  time series; `host_profile_portfolios` adds co-hosted listings, from
  `cohosts`. Where an owner ends and an operator begins is left to
  downstream users, so no threshold is stored; the site's cutoff is a
  labelled display choice. Both count only listings inside the Muni,
  so each is an Anchorage listing portfolio and undercounts a host who also
  lists elsewhere.
- **Listings are never UPDATEd.** `first_seen_date`, `last_seen_date` and
  `page_seen_date` are derived from observations, so they stay correct for a
  listing that retires and later relists, and a bug in version logic is
  fixed by editing a view. This matters because the published `.duckdb` is
  the only copy of the archive.
- **Retirement is a view predicate.** A listing is active if seen within
  `RETIREMENT_GRACE_DAYS` of the latest completed run, because search
  results occasionally omit a listing for a day. "Latest completed run" is
  the later of `max(scrape_date)` in the observations and in `airbnb_scrape_runs`
  where `listings_seen IS NOT NULL`: the first alone stops advancing on a day
  with no listings, and the second alone would let a failed run retire every
  listing.
- **Read `calendar_current`, not `airbnb_calendar_status`.** An inactive
  listing's calendar is no longer fetched, so its future nights stay
  `is_current` in the raw table for up to twelve months. `calendar_current` drops nights after
  the listing's last sighting and keeps the ones before it.
- **Undated search.** `searchMunicipality` sends no check-in/check-out, so
  Airbnb returns every listing in the area rather than only those free on
  given nights. Availability comes from the calendar.
- **Calendar days before the scrape date are dropped.** Airbnb's calendar
  starts on the 1st of the current month and marks elapsed days
  `available: false`. `nightsFrom(calendar, minDate)` filters them so they
  don't read as bookings.
- **A listing's address comes from its registration, not its coordinate.**
  A listing showing a registration id gets the registration's address and
  parcel in `listings_active_with_registration`; nothing matches the rest by
  location. Before adding that, read
  [`docs/research/airbnb/address-deanonymization.md`](../../docs/research/airbnb/address-deanonymization.md).
- **Bed, bedroom and bathroom counts, and listing type, come from the listing
  page, not search.** Search cards show them only as free text, carry no
  guest line, and drop the bath line on some days, which would open a
  spurious version each time.
- **Bedrooms and bathrooms are stored as Airbnb writes them.** They exist
  only as display text (`Studio`, `Shared bathroom`), so they are stored
  verbatim rather than as counts: a new wording can't be misread, and
  analysis can re-derive anything from the original. Listing type is
  airbnb-dlp's `roomType` (`entire_home`, `private_room`, `shared_room`,
  `hotel_room`), a closed set that is NULL for a value airbnb-dlp does not
  know; `listing_type_coverage` fails the run when that happens often
  ([NickCrews/airbnb-dlp#45](https://github.com/NickCrews/airbnb-dlp/issues/45)).
  Guest capacity and beds are integers in Airbnb's data and are stored as
  such.
- **Closed sets live in one place.** `packages/utils/src/airbnbValues.ts` holds
  `LISTING_TYPES` and `BUILDING_TYPES`. The schema types the columns from
  them, the scraper and the UI take their values from them, SQL built as a
  string checks its literals against them
  (`sqlLiteral('entire_home' satisfies ListingType)`, with `utils/src/sql.ts`), and the `listing_type_known` and
  `building_type_known` checks fail a run that stored anything else.
  `airbnb.ts` fails to compile if airbnb-dlp's room types and
  `LISTING_TYPES` differ, or if airbnb-dlp knows a property type
  `BUILDING_TYPES` lacks. A building type outside the set is stored as NULL
  with a warning; add it to `BUILDING_TYPES` to keep it.

## Adding Vrbo

Not implemented. Vrbo's anti-scraping measures are stronger than Airbnb's,
so start by investigating what is reachable. Then:

- Add a Vrbo client that works in memory, like airbnb-dlp; a
  `packages/vrbo-scraper/` that stores it; and a `vrbo` source in
  `packages/cli`.
- Add a `source` column (default `'airbnb'`) to `airbnb_listing_observations` and
  `airbnb_calendar_status`, and change the views' `PARTITION BY listing_id` to
  `PARTITION BY source, listing_id`, since listing ids are unique only per
  source.
- Most queries in `docs/policy_questions.sql` then need only a
  `GROUP BY source`.

## Tests

Parsing Airbnb is airbnb-dlp's, and tested there. `scrapeAirbnb` takes an
airbnb-dlp `client`, so a test can replay recorded responses.
`test/e2e/scrape.test.ts` replays a recorded live scrape of
a few Midtown blocks through the whole pipeline, checks included;
`test/e2e/record.ts` re-records it.
`test/store.test.ts` and `test/registrations.test.ts` run the merge logic and
views against a real DuckDB file.

When Airbnb changes something, the failure-rate and `*_coverage` checks fail
the run. Upgrade airbnb-dlp first; to debug further, run `test/e2e/record.ts`,
which scrapes a small box live.
