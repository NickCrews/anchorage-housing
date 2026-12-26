# Facebook tables

The published `facebook_` tables, one Parquet file each, with the geocodes of
the offers' addresses (`muni_address_geocodes.parquet`) and the log row of the
import that made them (`facebook_import_runs.parquet`). They hold no post
text, authors, photos or contact details:
[what is published](../README.md#what-is-published).

The files are generated. To update them, put the new export bundle in
`data/private/facebook/exports/`, have its new posts read
([the steps](../../../CONTRIBUTING.md#the-facebook-import)), run

```sh
pnpm scrape facebook --save packages/facebook-import/tables
```

and commit the result, with the readings, to `main`. The `Facebook load` workflow
(`.github/workflows/facebook.yml`) then loads them into the published
database. The bundles themselves are never committed.
