# `@anchorage-housing/entities`

The review of who is behind the names in the sources. The files under
`curated/entities/` are the record: the entities (one person or one organization
each), the decisions linking evidence keys to them, the relations between
them and the mail drops. This package reads, checks and appends those
files, loads them into the `curated_` tables, and lists the proposals the
views make. The views themselves, and the key functions, are in
`packages/db/src/entityViews.ts`.

- `files.ts`: the files' columns, reading, checks and appending
- `csv.ts`: CSV parsing and writing
- `load.ts`: check the files, then replace the `curated_` tables in one
  transaction
- `review.ts`: stats, proposals and voter proposals from the database
- `cli.ts`: `anchorage-housing entities <command>`

```sh
pnpm entities check
pnpm entities load --db /tmp/scratch.duckdb
pnpm entities propose --council Girdwood
pnpm entities voters --evidence --json
pnpm entities --help
```

How to review, and what each verdict means, is in "Entities" in
[CONTRIBUTING.md](../../CONTRIBUTING.md#entities); the terms are in
[TERMINOLOGY.md](../../docs/TERMINOLOGY.md#who-is-involved).

## Tests

- `test/linking.test.ts` runs the decision rules against a real DuckDB file:
  keys, specificity, `is_not`, `includes`, the latest decision, conflicts,
  proposals, mail drops and entity groups.
- `test/voters.test.ts` covers linking person entities to voters: the
  name match, the evidence, the `voters --json` and `apply` round trip, and
  the refusal of keys no mention or voter has.
- `test/files.test.ts` covers the checks on the files; `test/csv.test.ts`
  the CSV round trip.
