# Voter lists

The State of Alaska's statewide voter list, as the Division of Elections
provides it on request for a $20 fee, gzipped and named as the Division
names it: `voterlist20260408.csv.gz`. The date in the name is the date the
Division produced the list.

To load a new list, replace the file here with the new one in a commit to
`main`. The `Voter list load` workflow (`.github/workflows/voters.yml`) then
loads the newest file into `state_voters` in the published database. Keep
one file: git history keeps the earlier lists.

```sh
gzip -9 -c voterlist20260408.csv > voter_lists/voterlist20260408.csv.gz
```

The columns are in
[`packages/voters-scraper/README.md`](../packages/voters-scraper/README.md).
