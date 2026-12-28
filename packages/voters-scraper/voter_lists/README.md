# Voter lists

The State of Alaska's statewide voter list, as the Division of Elections
provides it on request for a $20 fee, without party, gender or voting history,
gzipped and named as the Division names it: `voterlist20260408.csv.gz`. The date in the name is the date the
Division produced the list.

**Never commit the Division's own file**: this repository is public. `strip`
writes it here without those columns. To load a new list, replace the file here
with the stripped one in a commit to `main`. The `Voter list load` workflow (`.github/workflows/voters.yml`) then
loads the newest file into `state_voters` in the published database. Keep
one file: git history keeps the earlier lists.

```sh
pnpm --filter @anchorage-housing/voters-scraper strip voterlist20260408.csv
```

The columns are in
[the package README](../README.md).
