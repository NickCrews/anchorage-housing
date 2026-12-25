# `@anchorage-housing/booking-model`

Estimates which nights of Airbnb listings guests booked, and what follows from
that: occupancy, earnings, listing status and FREHM. The database
records only what Airbnb publishes: one open or closed bit per night, and a price
for an open stay. Every judgement about what a closed night means is made here, so
it can be seen, changed and measured.

The estimates are SQL over the published tables. The site (`packages/ui`) runs it in
the browser, and the backtest runs the same SQL in Node and Python.

## Tables

`ESTIMATE_STATEMENTS`, then `assumedStatements(assumptions)`, both in
[`src/estimates.ts`](src/estimates.ts), create:

- `est_night_history`: each listing-night's state on the last run before it, and
  the closing it is part of: the nights that closed with it
- `est_listing_notice`: how many days ahead a listing stops taking bookings
- `est_night_states`, `est_nights` *(views)*: each night as open, booked (seen to
  close, or already closed when first read), unsold, or closed by the host, and how
  much of a booked night each estimate counts it as. The rules are in
  [`src/nights.ts`](src/nights.ts)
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

- `test/` checks each rule on made-up calendars.
- `backtest/` measures the rules on the real database, against evidence they do not
  read. Run it after changing one:

  ```sh
  pip install duckdb numpy pandas
  python3 packages/booking-model/backtest/backtest.py [path/to/anchorage_housing.duckdb]
  ```

  Results, by date, are in
  [docs/research/occupancy-backtest](../../docs/research/occupancy-backtest/README.md).
