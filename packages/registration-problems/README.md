# `@anchorage-housing/registration-problems`

Finds the active Airbnb listings whose registration does not line up with the
Muni's public records, and explains each. The site shows them at
<https://anchoragehousing.info/dashboards/registrations>
([`packages/ui`](../ui/README.md#the-registrations-dashboard)). Nothing here
needs a browser, so the same SQL and rules run in Node.

A case is a lead to check, not a finding (see Registration problem in
[TERMINOLOGY.md](../../docs/TERMINOLOGY.md)). So a listing is a case only when
nothing in the data explains it, the text says what the records show and never
that a host broke a rule, and what is left out is counted, with the reason.

- [`src/sql.ts`](src/sql.ts) holds the queries, over the database's own tables
  and views. Run `SETUP_SQL` once first: it creates the tables the others
  share. `LISTING_OUTCOMES` gives each active listing one outcome: a kind of
  case, a reason it was left out, or nothing wrong.
- [`src/problems.ts`](src/problems.ts) sorts the rows into problems, finds
  nearby registrations that may be the listing's, and writes each case's
  explanation. `PROBLEMS` has the kinds and their tests, and `LEFT_OUT` the
  reasons.
- [`src/places.ts`](src/places.ts) says where a case's records go on its map.
- [`src/export.ts`](src/export.ts) filters the cases and writes them as rows
  for a spreadsheet.

`classify` takes a row of `CASES_SQL` as plain values: lists as arrays, structs
as objects and dates as epoch milliseconds.

A listing with a matched registration (`listing_registration_matches`) is a
case of its own kind, with the evidence recorded for the match.

Hotels, hostels and other lodging come from the `listing_lodgings` view. To
leave out a lodging's listings, record it in `curated/dwellings/`; see
Dwellings in [CONTRIBUTING.md](../../CONTRIBUTING.md#dwellings).

## Tests

[`test/`](test) runs the queries on small databases, one per way a listing can
be a case or be left out, and checks how nearby registrations are matched, what
the map shows and what the export holds.
