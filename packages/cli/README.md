# `@anchorage-housing/cli`

The one command line for every scraper. It parses the options and calls a
`*-scraper` package's run; it holds no logic of its own.

```sh
pnpm scrape airbnb      # scrapeAirbnb, packages/airbnb-scraper
pnpm scrape licenses    # scrapeLicenses, packages/licenses-scraper
pnpm scrape parcels     # scrapeParcels, packages/parcels-scraper
pnpm scrape permits     # scrapePermits, packages/permits-scraper
pnpm scrape new-housing # scrapeNewHousing, packages/permits-scraper
pnpm scrape --help
```

`--db`, `--date` and `--verbose` apply to every source.
`--read-budget-seconds` and `--geocode-budget-seconds` apply only to
`licenses`, and `--source` only to `parcels`; any of them with another source
is a usage error. A usage error exits 2, a run that fails an
error-severity check exits 1.
