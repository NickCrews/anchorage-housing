# `@anchorage-housing/hud-scraper`

The HUD scrape, `pnpm scrape hud`, reads HUD's Fair Market Rents for the
Anchorage area from the
[HUD User API](https://www.huduser.gov/portal/dataset/fmr-api.html) into
`hud_fair_market_rents`. Fair Market Rent is defined in
[TERMINOLOGY.md](TERMINOLOGY.md). HUD sets one each fiscal year, and HUD's
fiscal year N starts October 1 of year N-1.

- **In:** one API request per fiscal year, from FY2017 (`FIRST_FISCAL_YEAR`)
  through the fiscal year of the scrape date.
- **Out:** five rows per fiscal year in `hud_fair_market_rents`, and one
  row in `hud_scrape_runs`.

## Running it

The API needs a free token from
<https://www.huduser.gov/hudapi/public/register>, in `HUD_API_TOKEN`.
`pnpm scrape` reads it from the repo's git-ignored `.env`. To save a token
from the clipboard there:

```sh
printf 'HUD_API_TOKEN=%s\n' "$(pbpaste)" >> .env
```

The token is also the repository secret `HUD_API_TOKEN`, for workflows.

```sh
pnpm scrape hud
pnpm scrape hud --db /tmp/scratch.duckdb
```

Without a token, the scrape logs a failed run and changes nothing.

From TypeScript, `scrapeHud({ dbPath, scrapeDate?, token?, fetch? })` in
`src/scrape.ts` resolves to `true` when the rows were written. `fetch` can
be swapped out for tests.

## Example

The request for FY2026:

```
GET https://www.huduser.gov/hudapi/public/fmr/data/0202099999?year=2026
Authorization: Bearer <token>
```

HUD's answer, recorded 2026-12-07:

```json
{
  "data": {
    "county_name": "Anchorage Municipality, AK",
    "counties_msa": "",
    "town_name": "",
    "metro_status": "1.0",
    "metro_name": "Anchorage, AK",
    "area_name": "Anchorage, AK HUD Metro FMR Area",
    "basicdata": {
      "Efficiency": 1152, "One-Bedroom": 1243, "Two-Bedroom": 1631,
      "Three-Bedroom": 2268, "Four-Bedroom": 2736, "year": "2026"
    }
  }
}
```

`parseFmrResponse(body, fiscalYear, scrapeDate)` turns it into these rows:

| fiscal_year | area_code | area_name | bedrooms | fair_market_rent |
| --- | --- | --- | --- | --- |
| 2026 | 0202099999 | Anchorage, AK HUD Metro FMR Area | 0 | 1152 |
| 2026 | 0202099999 | Anchorage, AK HUD Metro FMR Area | 1 | 1243 |
| 2026 | 0202099999 | Anchorage, AK HUD Metro FMR Area | 2 | 1631 |
| 2026 | 0202099999 | Anchorage, AK HUD Metro FMR Area | 3 | 2268 |
| 2026 | 0202099999 | Anchorage, AK HUD Metro FMR Area | 4 | 2736 |

- `0202099999` is the entity the scrape asks for: the Municipality of
  Anchorage's county FIPS code, 02020, plus HUD's `99999` suffix. HUD's
  answer names the FMR area but gives no code for it, so `area_code` is
  the entity id.
- `bedrooms` 0 is an efficiency.
- The Mat-Su Borough is a separate FMR area, and the scrape does not read
  it.

## Checks and writing

| Check | Severity | Fails when |
| --- | --- | --- |
| `hud_years_present` | warn | a fiscal year's request failed or had no rents |
| `hud_rents_plausible` | error | a rent is outside $300 to $10,000 a month |
| `hud_rents_rise_with_bedrooms` | warn | in some year, a larger dwelling's rent is lower |

If no error check fails, the scrape writes in one transaction. It deletes
the rows for the years it read, appends the new rows, and logs the run in
`hud_scrape_runs`. Rows for years it did not read are kept.

## Tests

`pnpm --filter @anchorage-housing/hud-scraper test`: `fiscalYear`, and
`parseFmrResponse` and `checkRows` on the recorded answer. The tests make
no requests.
