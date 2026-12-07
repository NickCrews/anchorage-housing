# `@anchorage-housing/price-model`

Estimates what a place rents or sells for, from the asking prices in
Facebook offers, the Muni's parcel appraisals and HUD's Fair Market Rents.
The published tables record what posts say. Every judgement about which
posts to believe and how to combine them is made here, as a field of
`ModelSettings`, so it can be seen, changed and measured.

`pnpm model` runs this code in Node. The viewer's Prices page
(`packages/ui`, `#prices`) runs the same code in the browser, with a
control for every setting.

The words used here are defined in the Facebook terms
([`facebook-parser/TERMINOLOGY.md`](../facebook-parser/TERMINOLOGY.md):
offer, asking price), the HUD terms
([`hud-scraper/TERMINOLOGY.md`](../hud-scraper/TERMINOLOGY.md): Fair
Market Rent), and the repo's [TERMINOLOGY.md](../../docs/TERMINOLOGY.md).
Two words are this package's own:

- **Market:** the region an offer is in, from the place its post names,
  else its group's place (`marketOf` in `src/markets.ts`). One of
  `anchorage` (the whole Muni, Eagle River and Girdwood included),
  `mat_su`, `juneau`, `fairbanks`, `kenai_peninsula` or `other`. The model
  trains on the markets in `settings.markets`.
- **Area:** an offer's community council when its address was geocoded,
  else its market. An area with fewer than `minAreaCount` offers is not a
  feature of its own.

## Input

Two queries over the published tables (`src/rows.ts`), run as-is by both
Node and DuckDB-WASM:

- `OFFER_ROWS_SQL` → `OfferRow[]`: one row per `for_rent` or `for_sale`
  offer in `facebook_offers_located`. Each row carries the offer's
  fields and their confidences, its place, community council and unique
  parcel (type and appraised value), and two prices from
  `facebook_offer_prices`. `monthly_rent` is the largest `rent` price with
  period `month`; `sale_price` is the largest `sale` price.
- `FMR_ROWS_SQL` → `FmrRow[]`: `{ fiscal_year, bedrooms, fair_market_rent }`
  from `hud_fair_market_rents`.

## Settings

`ModelSettings` (`src/settings.ts`). `withDefaults(partial)` fills in the
rest from `DEFAULT_SETTINGS`.

| Setting | Default | What it decides |
| --- | --- | --- |
| `minHousingProbability` | 0.5 | Offers from posts less likely than this to be about housing are dropped. |
| `minFieldConfidence` | 0.5 | A value the parser is less sure of is treated as missing. |
| `dedupe` | `normalized_text` | `normalized_text` counts a repost (same `normalized_text_key`) once, at its latest price. `none` counts every post. |
| `markets` | `['anchorage']` | Markets to train on; empty for all. |
| `postedSince` | `2024-01-01` | Older offers are dropped. |
| `rentRange` | `[300, 8000]` | Monthly rents outside it are dropped. |
| `saleRange` | `[30000, 3000000]` | Sale prices outside it are dropped. |
| `saleParcelTypes` | `['RESIDENTIAL', 'CONDO']` | Parcel types whose appraisal stands for the one dwelling offered. A home in a manufactured-home park matches the whole park's parcel, so `MH PARK` is left out. |
| `ridgeLambda` | 1 | Ridge penalty on the rent coefficients. |
| `minAreaCount` | 15 | Fewest offers for an area to get its own rent coefficient, or its own sale multiple. |
| `folds` | 5 | Cross-validation folds. |
| `intervalCoverage` | 0.8 | The interval's coverage: 0.8 gives the 10th to 90th percentile. |
| `features` | all on | Rent features: `bedrooms`, `bathrooms`, `sqft`, `buildingKind`, `area`, `furnished`, `utilitiesIncluded`, `postedYear`. |

## Steps

1. **`prepare(rows, kind, settings)`** (`src/prepare.ts`) turns offer rows
   into `Example`s. Offers are dropped, in this order, for having no price,
   being probably not housing, a price out of range, another market, an
   old post, and being a repost. Each drop is counted by reason in
   `dropped`.
2. **`fitRent(examples, settings)`** (`src/rent.ts`) fits a ridge
   regression of log monthly rent. Its features are:
   - bedrooms, as categories `0`, `1`, `2`, `3`, `4+` and `unknown`;
   - bathrooms and log square feet, each with a missing indicator;
   - building kind, for kinds with at least 5 offers;
   - area;
   - furnished, with a missing indicator;
   - utilities included;
   - year posted.

   The interval comes from the quantiles of cross-validated residuals.
3. **`fitSale(examples, settings)`** (`src/sale.ts`) estimates a sale
   price as the parcel's appraised value times the median ratio of asking
   price to appraisal, among offers whose parcel type is in
   `saleParcelTypes`. The ratio comes from the most specific cell with
   enough offers: parcel type and area, then parcel type, then all offers.
4. **`evaluate(rows, fmr, settings)`** (`src/evaluate.ts`) cross-validates
   both models and two rent baselines. Reposts always land in one fold.
   - **Bedroom median:** the median rent for the same bedroom count in the
     other folds.
   - **HUD:** the latest fiscal year's Fair Market Rent for the bedroom
     count, with 4 or more bedrooms capped at HUD's 4.

## Output

```ts
fitRent(...).predict(q: RentQuery): { estimate, low, high }     // dollars a month
fitSale(...).predict(q: SaleQuery): { estimate, low, high, cell }
evaluate(...): {
  rent: { model: Metrics, bedroomMedian: Metrics, hudFmr: Metrics | null, dropped },
  sale: { model: Metrics, dropped, offersWithParcel },
}
// Metrics: { n, medianAbsPctError, meanAbsPctError, intervalCoverage }
```

`RentQuery` is `{ bedrooms, bathrooms?, sqft?, buildingKind?, area?, furnished?, utilitiesIncluded?, postedOn? }`.
A field left `null` or out is treated as missing, the way a post that
doesn't give it is. `SaleQuery` is `{ appraisedValue, parcelType, area }`.
`fitRent(...).coefficients` lists each feature's coefficient on the log
scale.

## Examples

These were run with default settings on the 2026-12-06 export, parsed
with rules + Clef-Flash.

```sh
pnpm model rent --bedrooms 2 --bathrooms 1 --area Spenard
# $1,639 a month (80.0% interval $1,288 to $2,098), from 795 offers

pnpm model rent --bedrooms 3 --bathrooms 2 --building-kind house
# $2,683 a month (80.0% interval $2,108 to $3,433), from 795 offers

pnpm model sale --parcel 00103211000
# 1130 W 4TH AVE (RESIDENTIAL, appraised $431,400): $479,702 ($386,385 to $594,986), multiple from cell 'RESIDENTIAL|' of 126 offers
```

`--area` takes a community council or market name. A name the model has
no coefficient for, such as an area with too few offers, adds nothing.
`pnpm model sale` passes no area, so its multiple always comes from the
parcel type's cell: here `RESIDENTIAL|`, the median over all residential
offers. The Prices page has the same limit.

`pnpm model evaluate` prints the evaluation:

```
rent (asking monthly rent; dropped: {"no price":573,"price out of range":29,"other market":637,"probably not housing":5,"repost":335})
  model                  n=  795  median error  12.5%  mean error  18.2%  interval coverage 79.9%
  median for bedrooms    n=  795  median error  16.7%  mean error  21.8%  interval coverage —
  HUD FMR for bedrooms   n=  773  median error  19.3%  mean error  23.1%  interval coverage —

sale (asking price; 126 offers matched one parcel; dropped: {"no price":228,"other market":571,"probably not housing":15,"price out of range":8,"repost":82})
  appraisal multiple     n=  126  median error   9.7%  mean error  13.0%  interval coverage 79.4%
```

`--settings` takes a JSON object of overrides. Counting reposts, for
example, gives the model more offers and changes the scores:

```sh
pnpm model evaluate --settings '{"dedupe":"none"}'
# model                  n= 1130  median error  12.4%  mean error  17.8%  interval coverage 80.0%
```

Errors are against asking prices, which are what posts state, not what a
place rented or sold for. The numbers change with each import.

## Tests

`pnpm --filter @anchorage-housing/price-model test`, on synthetic offers.
