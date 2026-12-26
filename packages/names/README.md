# `@anchorage-housing/names`

The review of who is behind the names in the sources. The files under
`curated/names/` are the record: people and organizations, who each host,
co-host and name is, what people and organizations are to each other, and the mail drops.
This package reads, checks and writes those files, loads them into the
`curated_` tables, and lists the proposals the views make. The views themselves,
and the key functions, are in `packages/db/src/nameViews.ts`.

- `files.ts`: the files' columns, reading, checks, writing and merging
- `csv.ts`: CSV parsing and writing
- `load.ts`: check the files, then replace the `curated_` tables in one
  transaction
- `review.ts`: stats, proposals and voter proposals from the database
- `cli.ts`: `anchorage-housing names <command>`

```sh
pnpm names check
pnpm names load --db /tmp/scratch.duckdb
pnpm names propose --council Girdwood
pnpm names voters --evidence --json
pnpm names --help
```

How to review, and what each verdict means, is in "People and organizations" in
[CONTRIBUTING.md](../../CONTRIBUTING.md#people-and-organizations); the terms are
in [TERMINOLOGY.md](../../docs/TERMINOLOGY.md#who-is-involved).

## Tests

- `test/linking.test.ts` runs the linking rules against a real DuckDB file:
  keys, specificity, `is_not`, `includes`, ignored names, names from the State,
  proposals, mail drops and owner groups.
- `test/voters.test.ts` covers finding people on the voter list: the name
  match, the evidence, the `voters --json` and `apply` round trip, and the
  refusal of keys and ids that nothing has.
- `test/cohosts.test.ts` covers matching co-hosts, with and without a host account.
- `test/files.test.ts` covers the checks on the files and merging;
  `test/csv.test.ts` the CSV round trip.
