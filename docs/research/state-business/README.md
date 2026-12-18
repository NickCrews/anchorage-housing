# Alaska business licenses, entities and officials

What the State of Alaska's Division of Corporations, Business and
Professional Licensing publishes about every business licensed in Alaska,
every registered corporation and LLC, and their officials and registered
agents. Covers what each column means and how the three `state_` tables
join to each other. Each statement is checked against the data as the
notebook runs. The scrape that fills the tables, and a summary of what the
notebook shows, is in
[`packages/state-business-scraper`](../../../packages/state-business-scraper/README.md).

Open it on molab:
<https://molab.marimo.io/github/NickCrews/anchorage-housing/blob/main/docs/research/state-business/notebook.py>

The preview shows the outputs committed in `__marimo__/session/`. *Run*
starts a server that downloads the Division's files live. The WebAssembly
preview (append `/wasm`) can't download them, because the Division's server
sends no CORS headers. It reads the `state_` tables from
`anchoragehousing.info/anchorage_housing.duckdb` instead.

Locally:

```sh
uvx marimo edit --sandbox docs/research/state-business/notebook.py
```

To refresh the committed outputs after changing the notebook:

```sh
uvx --with duckdb --with pandas marimo export session docs/research/state-business/notebook.py
```
