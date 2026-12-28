# `@anchorage-housing/voters-scraper`

The voter list load: copies the State of Alaska's statewide voter list into
`state_voters`, every voter, without party, gender or voting history. It is a list of people with
where they live and where they get mail, which the review of names matches
owners and hosts against. Like `packages/parcels-scraper` it keeps only the
current state: each load replaces the table. Voters who leave the list are
kept in `former_state_voters`.

- `scrape.ts`: the load: read the file, check it, replace the table
- `store.ts`: reading the CSV, the write and the run log
- `checks.ts`: the checks the file must pass before the table is replaced
- `strip.ts`: writes the Division's file to `voter_lists/` without the columns left out

```sh
pnpm scrape voters --source packages/voters-scraper/voter_lists/voterlist20260408.csv.gz
pnpm scrape voters --source ~/voters.csv --list-date 2026-04-08 --db /tmp/scratch.duckdb
```

## The source

The Division of Elections provides the list as a CSV on request, for a $20
fee. There is no URL to fetch on a schedule: the list is stripped and committed, gzipped,
to [`voter_lists/`](voter_lists/README.md). The file name carries the date
the Division produced it (`voterlist20260408.csv`); `--list-date` gives it
when the name does not. The 2026-04-08 list has 593,241 voters.

| file column | column | notes |
| --- | --- | --- |
| `ASCENSION` | `voter_id` | the Division's voter number; unique |
| `UN` | `un` | `*` (34,884) or `?` (28,684) on some voters; the file does not say what it marks |
| `DP` | `district_precinct` | house district and precinct: `23-825` |
| `LAST_NAME`, `FIRST_NAME`, `MIDDLE_NAME`, `SUFFIX_NAME` | `last_name`, ... | upper case |
| `REG_DATE` | `registration_date` | the latest registration |
| `ORG_REG_DATE` | `original_registration_date` | the first |
| `DIST_DATE` | `district_date` | when the voter was placed in the current district |
| `RESIDENCE_ADDRESS`, `_CITY`, `_ZIP` | `residence_address`, ... | `PRIVATE`, with no city or zip, for 84,607 voters whose residence is confidential |
| `MAILING_ADDRESS1` to `3`, `_CITY`, `_STATE`, `_ZIP`, `_COUNTRY` | `mailing_address1`, ... | 25,333 mail outside Alaska; 1,470 abroad |

`PARTY`, `GENDER` and `VH1` to `VH16`, the voting history, are never stored or
committed: nothing here needs them, and the repository and the database are
public.

Text is trimmed at both ends and an empty value is NULL. Spaces inside a
value are kept: residence addresses have two after the house number
(`10120  CHICKALOON ST`). Dates are the file's `MM/DD/YYYY` as dates.

## What a load does

1. Reads the CSV with DuckDB, every value as text.
2. Checks it (below). A failed error check logs the run with its
   `error_summary` and leaves `state_voters` as it was.
3. In one transaction, drops and recreates `state_voters`, inserts the
   voters with the list date, and logs the run in `state_voter_list_loads`.

The checks:

- the header is the Division's columns, in order, or those a stripped file keeps;
- the list has a date;
- at least 450,000 voters;
- every voter number is present and unique;
- every date parses;
- every voter has a last name;
- no registration is after the list date;
- the list is not older than the one loaded.

In CI, the `Voter list load` workflow (`.github/workflows/voters.yml`) runs
when a commit to `main` changes `voter_lists/`, loads the newest list there
and publishes the database.

## Tests

`test/scrape.test.ts` writes CSV files shaped like the Division's and loads
them: the columns, trimming and dates, a stripped file loading as the full one
does, and each failed check leaving the table empty. It also reads the header of
each file in `voter_lists/`, which must have no column left out. No network.
