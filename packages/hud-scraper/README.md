# `@anchorage-housing/hud-scraper`

The HUD scrape, `pnpm scrape hud`, reads HUD's Fair Market Rents for every
borough and census area in Alaska from the
[HUD User API](https://www.huduser.gov/portal/dataset/fmr-api.html) into
`hud_fair_market_rents`. Fair Market Rent is defined in
[TERMINOLOGY.md](../../docs/TERMINOLOGY.md). HUD sets one each fiscal year,
and HUD's fiscal year N starts October 1 of year N-1.

- **In:** one `fmr/statedata/AK` request per fiscal year, from FY2017
  (`FIRST_FISCAL_YEAR`) through the fiscal year of the scrape date.
- **Out:** five rows (efficiency to four bedrooms) per borough or census
  area per fiscal year in `hud_fair_market_rents`, and one row in
  `hud_scrape_runs`.

## Running it

The API needs a free token from
<https://www.huduser.gov/hudapi/public/register>, in `HUD_API_TOKEN`.
`pnpm scrape` reads it from the repo's git-ignored `.env`. To save a token
from the clipboard there:

```sh
printf 'HUD_API_TOKEN=%s\n' "$(pbpaste)" >> .env
```

The `HUD scrape` workflow reads it from the repository secret
`HUD_API_TOKEN`.

```sh
pnpm scrape hud
pnpm scrape hud --db /tmp/scratch.duckdb
```

Without a token, the scrape logs a failed run and changes nothing.

From TypeScript, `scrapeHud({ dbPath, scrapeDate?, token? })` in
`src/scrape.ts` resolves to `true` when the rows were written.

## What HUD answers

```
GET https://www.huduser.gov/hudapi/public/fmr/statedata/AK?year=2026
Authorization: Bearer <token>
```

The answer lists Alaska's three metro FMR areas and its 30 boroughs and
census areas, each with its rents. Before FY2023 it lists 29:
Valdez-Cordova (`02261`) instead of Chugach (`02063`) and Copper River
(`02066`). Before FY2020 it lists Kusilvak under its old name and code, Wade
Hampton (`02270`). Abridged:

```json
{
  "data": {
    "year": "2026",
    "metroareas": [
      { "metro_name": "Anchorage, AK HUD Metro FMR Area", "code": "METRO11260M11260",
        "Efficiency": 1152, "One-Bedroom": 1243, "Two-Bedroom": 1631,
        "Three-Bedroom": 2268, "Four-Bedroom": 2736, "FMR Percentile": 40, "smallarea_status": "0" }
    ],
    "counties": [
      { "county_name": "Anchorage Municipality", "metro_name": "Anchorage, AK HUD Metro FMR Area",
        "fips_code": "0202099999", "town_name": null,
        "Efficiency": 1152, "One-Bedroom": 1243, "Two-Bedroom": 1631,
        "Three-Bedroom": 2268, "Four-Bedroom": 2736, "FMR Percentile": 40, "smallarea_status": "0" },
      { "county_name": "Bethel Census Area", "metro_name": "Bethel Census Area, AK",
        "fips_code": "0205099999", "town_name": null,
        "Efficiency": 1688, "One-Bedroom": 1719, "Two-Bedroom": 1938,
        "Three-Bedroom": 2324, "Four-Bedroom": 2566, "FMR Percentile": 40, "smallarea_status": "0" }
    ]
  }
}
```

`parseStateResponse(body, fiscalYear, scrapeDate)` keeps the `counties`
list, one row per county and bedroom count:

| fiscal_year | county_fips | county_name | fmr_area_code | fmr_area_name | bedrooms | fair_market_rent |
| --- | --- | --- | --- | --- | --- | --- |
| 2026 | 02020 | Anchorage Municipality | METRO11260M11260 | Anchorage, AK HUD Metro FMR Area | 2 | 1631 |
| 2026 | 02050 | Bethel Census Area | 0205099999 | Bethel Census Area, AK | 2 | 1938 |

- `county_fips` is HUD's `fips_code` without its `99999` suffix: the
  borough or census area's county FIPS code.
- A county in a metro FMR area carries that area's code from `metroareas`,
  matched on its name. The three metro areas are Anchorage (the
  Municipality alone), Matanuska-Susitna and Fairbanks North Star, so each
  borough's rents are its own. Any other county is its own FMR area, and
  `fmr_area_code` is its HUD entity id.
- `bedrooms` 0 is an efficiency.
- `FMR Percentile` is 40 and `smallarea_status` is `0` for every Alaska area
  in FY2017 to FY2027, so neither is kept. `town_name` is null except on
  Petersburg Borough in some years, where it is `Petersburg Census Area`,
  the borough's former name; it is not kept either.

## Checks and writing

| Check | Severity | Fails when |
| --- | --- | --- |
| `hud_any_year_answered` | error | no fiscal year's request answered |
| `hud_years_present` | warn | a fiscal year's request failed or had no rents |
| `hud_counties_present` | error | a fiscal year has fewer than 29 boroughs and census areas |
| `hud_rents_plausible` | error | a rent is outside $300 to $10,000 a month |
| `hud_rents_rise_with_bedrooms` | warn | in some county and year, a larger dwelling's rent is lower |
| `hud_metro_rents_match` | warn | a county's rents differ from its metro area's |

If no error check fails, the scrape writes in one transaction. It deletes
the rows for the years it read, appends the new rows, and logs the run in
`hud_scrape_runs`. Rows for years it did not read are kept.

## Rents below the borough

HUD sets one rent per FMR area. It also computes Small Area Fair Market
Rents for each ZIP code in a metro area, but the API serves them only for
areas where their use is required (`smallarea_status` `1`), and no Alaska
area is one. HUD publishes every metro ZIP code's Small Area FMRs in a
yearly spreadsheet on huduser.gov, which answers scripts with a browser
challenge, so the scrape does not read them.

## Tests

```sh
pnpm --filter @anchorage-housing/hud-scraper test
pnpm --filter @anchorage-housing/hud-scraper test --tags-filter='!network'
```

- `test/scrape.test.ts` is offline: `fiscalYear`, `checkRows` with no year
  answered, and the scrape without a token.
- `test/scrape.live.test.ts` is tagged `network` and `hud-api-key`. It
  scrapes every fiscal year from the live API into a scratch database, in
  about 5 seconds, and checks:
  - the number of boroughs and census areas in each year;
  - the fiscal years HUD lists each renamed or split one;
  - the three metro areas' codes;
  - that the checks catch a broken answer.

  It reads `HUD_API_TOKEN` from the environment or the repo's `.env`. Without
  one it fails rather than skipping; `--tags-filter='!network'` skips it.
