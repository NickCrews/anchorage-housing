# `@anchorage-housing/booking-model`

Estimates which nights of Airbnb listings guests booked, and what follows from
that: occupancy, earnings, listing status and FREHM. The database
records only what Airbnb publishes: one open or closed bit per night, and a price
for an open stay. Every judgement about what a closed night means is made here, so
it can be seen, changed and measured.

The estimates are SQL over the published tables. The site (`packages/ui`) runs it in
the browser, and the backtest runs the same SQL in Node and Python.

[TERMINOLOGY.md](TERMINOLOGY.md) defines the words used here.

[`src/cases.ts`](src/cases.ts) holds made-up listings that are hard to judge: what we
would have seen, the stories that fit it, and what the estimate counts. The site's
page on how we estimate draws them, and a test runs each through the SQL. A new kind
of trouble gets a case.

[`src/listings.ts`](src/listings.ts) is where what a listing's records say about it
is defined: whether it is registered, and whether its owner claims to live there.
Count listings with its SQL, not with conditions of your own.

## Tables

`ESTIMATE_STATEMENTS`, then `assumedStatements(assumptions)`, both in
[`src/estimates.ts`](src/estimates.ts), create:

- `est_night_history`: each listing-night's state on the last run before it, and
  the closing it is part of: the nights that closed with it
- `est_reviewed_stays`, `est_reviews_known`, `est_review_habit`: the stays that reviews
  show, for which checkouts a missing review means something, and how often each listing's stays are reviewed
- `est_shared_closings`: closings seen on more than one listing of a host
- `est_listing_notice`: how many days ahead a listing stops taking bookings
- `est_night_states`, `est_nights`: what each night looks like (open, unsold,
  in a short closing, in a long one, or closed by the host), the chance that a
  guest booked it, and how much of a booked night each estimate counts it as. The rules
  and chances are in [`src/nights.ts`](src/nights.ts)
- `est_late_bookings`, `est_listing_demand`: the chance that a night last read open
  days before was booked after
- `est_quotes`, `est_listing_rate`: median quoted nightly price per listing
  per check-in month, and overall
- `est_listing_months`: per listing per month, nights by state, the nightly
  rate, and occupancy and revenue with low and high bounds
- `est_listings`: each listing's latest version with its host,
  registration, area, parcel and parcel owner
- `est_listing_frehm`, in [`src/freh.ts`](src/freh.ts): per listing per model, whether it is FREHM (the
  FREH test over the past nights on record, thresholds scaled to them), the
  nights it was open, booked and needed, and the reason in words. It counts listings, not dwellings
- `est_listing_use`, and `dwelling_use` with the records, in
  [`src/use.ts`](src/use.ts): whether a listing has guests, and how a
  dwelling's nights split between guests, unsold and closed

[`src/assumptions.ts`](src/assumptions.ts) holds what a reader can change.

## Tests

- `test/` runs the SQL on made-up calendars. It holds two kinds of test, kept apart:
  - **Wanted behavior**, in `nights.test.ts`. If one fails, the change is wrong.
  - **What happens today**, in `unsettled.test.ts`, for calendars where nobody can say what
    happened, such as one long closing. The numbers there are not goals. They show that the case
    was considered, and make a change to it deliberate.

  The made-up listings in `src/cases.ts` say which kind they are with `settled`.
- `backtest/` measures the rules on the real database. Run it after changing one.
  `evaluate.py` hides half of the reviews, estimates from the rest, and scores each rule by
  how likely it made the hidden ones. It prints the chances to copy into `nights.ts`. `backtest.py` tests the rest: missed runs, prices, double counting.

  ```sh
  pip install duckdb numpy pandas scipy
  python3 packages/booking-model/backtest/evaluate.py [path/to/anchorage_housing.duckdb]
  python3 packages/booking-model/backtest/backtest.py [path/to/anchorage_housing.duckdb]
  ```

  Results, by date, are in
  [docs/research/occupancy-backtest](../../docs/research/occupancy-backtest/README.md).
