# `@anchorage-housing/dwellings`

Dwellings: the assign step that places parcels, registrations and listings in
dwellings, and the decision files under `curated/dwellings/`. See "Dwellings" in
[CONTRIBUTING.md](../../CONTRIBUTING.md#dwellings) and
[docs/tables.md](../../docs/tables.md#dwellings).

- `assign.ts`: the rules (`parcel@2`, `address@2`, `printed_id@1`,
  `matched_id@1`, `unlinked@1`, `combo@2`): mint ids, record placements, close those a rule
  no longer makes, and stop when the parcels' living units jump
- `files.ts`: reading, checking and appending `curated/dwellings/`
- `load.ts`: loading the files into the `curated_dwelling`,
  `curated_lodging` and `curated_registration_matches` tables
- `ids.ts`: dwelling and lodging ids, `dwl` or `lod` and a random UUID in
  base64url
- `cli.ts`: `anchorage-housing dwellings <command>`

The views that apply the placements and decisions are in
`packages/db/src/dwellingViews.ts` and `lodgingViews.ts`.

```sh
pnpm dwellings assign
pnpm dwellings conflicts
pnpm dwellings show dwlq2Zk7W1nT0yb3Xv8rJp4m9A
```
