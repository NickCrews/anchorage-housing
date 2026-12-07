# `@anchorage-housing/price-model`

Estimates what a place rents or sells for, from the asking prices in
Facebook offers, the Muni's parcel appraisals and HUD's Fair Market Rents.
The published tables record what posts say; every judgement about which
posts to believe and how to combine them is here, as a field of
`ModelSettings` (`src/settings.ts`), so it can be seen, changed and
measured. The browser's prices page (`packages/ui`, `#prices`) runs this
code and exposes every setting.

Its words are those of [Facebook](../facebook-parser/TERMINOLOGY.md)
(offer, asking price) and [HUD](../hud-scraper/TERMINOLOGY.md) (Fair
Market Rent), on top of the repo's
[TERMINOLOGY.md](../../docs/TERMINOLOGY.md).

- `rows.ts`: the SQL the model reads, over `facebook_offers_located`,
  `facebook_offer_prices` and `hud_fair_market_rents`. Node and DuckDB-WASM
  run the same query.
- `markets.ts`: an offer's **market**, the region whose prices are fitted
  separately (`anchorage`, the Muni, or `mat_su`), from the place its post
  names or its group's place. An **area** is finer: a community council or
  named place, used as a feature inside a market.
- `prepare.ts`: offers into examples: drops posts probably not about
  housing, prices out of range, other markets and old posts; treats values
  below `minFieldConfidence` as missing; keeps one copy of a repost (same
  `normalized_text_key`), its latest.
- `rent.ts`: ridge regression on log monthly rent over bedrooms,
  bathrooms, log square feet, building kind, community council or market,
  furnished, utilities included and year posted. A missing number gets an
  indicator; rare categories are pooled. The interval is the spread of
  cross-validated residuals.
- `sale.ts`: asking price as a multiple of the matched parcel's appraised
  value, the median for the parcel's type and community council, else its
  type, else overall. Only parcel types whose appraisal stands for the one
  dwelling offered count (`saleParcelTypes`): a home in a manufactured-home
  park matches the whole park's parcel.
- `evaluate.ts`: five-fold cross-validation with reposts kept in one fold,
  against the median rent for the bedroom count and HUD's Fair Market Rent.
- `cli.ts`: `pnpm model`.

```sh
pnpm model evaluate
pnpm model evaluate --settings '{"markets":[],"dedupe":"none"}'
pnpm model rent --bedrooms 2 --bathrooms 1 --area Spenard
pnpm model sale --parcel 00103211000
```

## How well it does

`pnpm model evaluate` on the 2026-12-06 export, rules parser, default
settings, Anchorage offers posted since 2024:

| | Offers | Median error | Mean error | In 80% interval |
| --- | --- | --- | --- | --- |
| Rent model | 739 | 14.5% | 22.8% | 80.0% |
| Median rent for the bedroom count | 739 | 17.5% | 26.1% | |
| Sale price as a multiple of appraisal | 118 | 9.5% | 13.3% | 78.0% |

Errors are against asking prices, which are what posts state, not what a
place rented or sold for. Re-run after each import; the numbers change
with the data.

## Tests

`pnpm --filter @anchorage-housing/price-model test`, on synthetic offers.
