# `@anchorage-housing/cli`

The one command line for every scraper, the entity and dwelling reviews, and
database maintenance. It parses
the options and calls another package; it holds no logic of its own.

```sh
pnpm scrape airbnb      # scrapeAirbnb, packages/airbnb-scraper
pnpm scrape licenses    # scrapeLicenses, packages/licenses-scraper
pnpm scrape parcels     # scrapeParcels, packages/parcels-scraper
pnpm scrape permits     # scrapePermits, packages/permits-scraper
pnpm scrape state-business  # scrapeStateBusiness, packages/state-business-scraper
pnpm scrape voters      # scrapeVoters, packages/voters-scraper
pnpm scrape hud         # scrapeHud, packages/hud-scraper
pnpm scrape facebook    # importFacebook, packages/facebook-import
pnpm scrape --help
pnpm entities --help    # packages/entities
pnpm dwellings --help   # packages/dwellings
pnpm db migrate         # and needs-migration, compact: packages/db
```

`--db`, `--date` and `--verbose` apply to every source. The other options belong
to particular sources, as `--help` lists; one given to another source is a usage
error. A usage error exits 2, a run that fails an
error-severity check exits 1.
