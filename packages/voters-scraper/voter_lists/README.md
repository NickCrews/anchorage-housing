# Voter lists

The State of Alaska's statewide voter list, which the Division of Elections
provides on request for a $20 fee, without party and voting history, gzipped
and named as the Division names it: `voterlist20260408.csv.gz`. The date in the name is the date the
Division produced the list.

To load a new list, write it here without those columns and delete the old
file, in a commit to `main`. Never commit the file as the Division sends it. The `Voter list load` workflow (`.github/workflows/voters.yml`) then
loads the newest file into `state_voters` in the published database. Keep
one file: git history keeps the earlier lists.

```sh
node packages/voters-scraper/src/trim.ts voterlist20260408.csv packages/voters-scraper/voter_lists/voterlist20260408.csv.gz
```

The columns are in
[the package README](../README.md).
