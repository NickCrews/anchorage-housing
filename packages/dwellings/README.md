# `@anchorage-housing/dwellings`

Dwellings: the resolver, which works out which dwelling each registration and
listing belongs to, and the reviewed facts under `curated/dwellings/`. See
"Dwellings" in [CONTRIBUTING.md](../../CONTRIBUTING.md#dwellings) and
[docs/tables.md](../../docs/tables.md#dwellings).

- `resolve.ts`: the rules, and how a dwelling's id is made
- `files.ts`: reading, checking and writing `curated/dwellings/`
- `load.ts`: loading the files into the `curated_` tables
- `ids.ts`: lodging ids, `lod` and a random UUID in base64url
- `cli.ts`: `anchorage-housing dwellings <command>`

The views over the links are in `packages/db/src/dwellingViews.ts` and
`lodgingViews.ts`.

```sh
pnpm dwellings resolve
pnpm dwellings conflicts
pnpm dwellings show dwlparcel00108335000_A
```
