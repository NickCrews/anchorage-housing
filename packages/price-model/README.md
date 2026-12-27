# `@anchorage-housing/price-model`

Estimates what any dwelling in the Muni would rent or sell for. The Muni's
record of its parcel is always known, and is enough for an estimate. Bedrooms
and other details refine it when they are known. The model learns from the
asking prices in Facebook offers.

Its main use is to say what a short-term rental would fetch from a long-term
tenant, for one dwelling and on average over many, so it is judged both by how
far off each estimate is and by how far off their total is.

The published tables record what posts say. Every judgement about which
posts to believe and how to combine them is made here, as a field of
`ModelSettings`, so it can be seen, changed and measured.

`pnpm model` runs this code in Node. The site's prices report
(`packages/ui`, `/reports/prices`) runs the same code in the browser, with a
control for every setting.

The words used here are defined in the Facebook terms
([`facebook-parser/TERMINOLOGY.md`](../facebook-parser/TERMINOLOGY.md):
offer, asking price) and the repo's
[TERMINOLOGY.md](../../docs/TERMINOLOGY.md) (Fair Market Rent, borough).
Two words are this package's own:

- **Market:** the region an offer is in, from the place its post names,
  else its group's place (`marketOf` in `src/markets.ts`). One of
  `anchorage` (the whole Muni, Eagle River and Girdwood included),
  `mat_su`, `juneau`, `fairbanks`, `kenai_peninsula` or `other`. The model
  trains on the markets in `settings.markets`.
- **Area:** an offer's community council when its address was geocoded or
  it is in Girdwood, else its market. An area with fewer than `minAreaCount` offers is not a
  feature of its own.

## Input

Two queries over the published tables (`src/rows.ts`), run as-is by both
Node and DuckDB-WASM:

- `OFFER_ROWS_SQL` → `OfferRow[]`: one row per `for_rent` or `for_sale`
  offer in `facebook_offers_located`. Each row carries the offer's
  fields, its place, community council and parcel
  (values, living units, year built and type; a condo building's medians when
  the unit is not known), and the view's `asking_monthly_rent` and
  `asking_sale_price`, as `monthly_rent` and `sale_price`.
- `FMR_ROWS_SQL` → `FmrRow[]`: `{ fiscal_year, bedrooms, fair_market_rent }`
  from `hud_fair_market_rents` for the Muni (`county_fips` `02020`).

## Settings

`ModelSettings` (`src/settings.ts`). `withDefaults(partial)` fills in the
rest from `DEFAULT_SETTINGS`.

| Setting | Default | What it decides |
| --- | --- | --- |
| `dedupe` | `reposts` | `reposts` counts a repost once, at its latest price: the same `normalized_text_key`, or the same parcel for sale, or for rent with the same bedrooms and rent; or, with no parcel, every fact the same within a week. `none` counts every post. |
| `markets` | `['anchorage']` | Markets to train on; empty for all. |
| `postedSince` | `2024-01-01` | Older offers are dropped. |
| `rentRange` | `[300, 8000]` | Monthly rents outside it are dropped. |
| `saleRange` | `[30000, 3000000]` | Sale prices outside it are dropped. |
| `saleParcelTypes` | `['RESIDENTIAL', 'CONDO']` | Parcel types whose appraisal stands for the one dwelling offered. A dwelling in a manufactured-home park matches the whole park's parcel, so `MH PARK` is left out. |
| `ridgeLambda` | 2 | Pulls the effect of each fact on rent toward none, most for facts few offers have. |
| `unmatchedWeight` | 0.3 | How much a rent offer that matched no parcel counts, against 1 for one that did. |
| `minAreaCount` | 15 | Fewest offers for an area to get its own rent, or its own sale multiple. |
| `folds` | 5 | Cross-validation folds. |
| `intervalCoverage` | 0.8 | The interval's coverage: 0.8 gives the 10th to 90th percentile. |
| `features` | all on | Rent features: the parcel's `area`, `buildingKind`, `livingUnits`, `landValue`, `buildingValue` and `yearBuilt`; the dwelling's `bedrooms`, `bathrooms`, `sqft`, `furnished` and `utilitiesIncluded`; and `postedYear`. |

## Steps

1. **`prepare(rows, kind, settings)`** (`src/prepare.ts`) turns offer rows
   into `Example`s. Offers are dropped, in this order, for having no price,
   a price out of range, another market, an old post, and being a repost. Each drop is counted by reason in
   `dropped`.
2. **`fitRent(examples, settings)`** (`src/rent.ts`) learns how log rent, the
   parcel's facts and the dwelling's details vary together, as one multivariate
   normal distribution fitted by expectation-maximization
   (`src/gaussian.ts`). An estimate is the rent expected given the facts that
   are known, whichever those are:
   - A detail that is not known is not used. What the parcel suggests of it,
     such as more bedrooms in a dearer building, is already in the estimate.
     It is never read as a sign that a poster left it out.
   - The kind of building comes from the parcel's type and living units, and
     from the post only when no parcel matched. That is how a post
     with no address still teaches about houses.
   - In training, a post that does not say a place is furnished or includes
     utilities is taken to mean it does not.
   - Values per living unit past the 1st and 99th percentile of the offers are
     read as those percentiles, so the model never extrapolates.

   Each estimate has an interval, from the errors on held-out offers when the model
   is told as much as is known (`KNOWN`: the parcel, then
   bedrooms, bathrooms, everything). `estimate` is the middle: as likely too
   high as too low. `mean` is for sums and averages, which the few dear
   dwellings pull up.
3. **`fitSale(examples, settings)`** (`src/sale.ts`) estimates a sale
   price as the parcel's appraised value times the median ratio of asking
   price to appraisal, among offers whose parcel type is in
   `saleParcelTypes`. The ratio comes from the most specific cell with
   enough offers: parcel type and area, then parcel type, then all offers.
   The appraisal already reflects the land, building, living units and age.
   Adding them as features of their own did not lower the cross-validated
   error.
4. **`src/misses.ts`** gives the error of each offer the model did not see,
   and the median error as the model is told one more fact at a time.
5. **`src/conversions.ts`** asks the model about every dwelling listed whole as
   a short-term rental, let unfurnished with the tenant paying utilities.
   `conversionRents` gives the average rent of all of them and of groups. Its
   95% interval comes from refitting without each of 20 groups of addresses in turn. It
   covers which offers happened to be posted, not whether asking rents on Facebook
   differ from what tenants pay.
6. **`evaluate(rows, fmr, settings, strs)`** (`src/evaluate.ts`) scores the rent
   model on the offers matched to a parcel, told the parcel alone, then more. It scores them
   again weighted to the kinds and sizes of the short-term rentals in
   `strs`, since posts are mostly of apartments and short-term rentals mostly
   houses. `bias` is how far off the total is. Offers at
   one street address, and reposts, always land in one fold, so that no model is
   scored on a parcel whose price it saw. The baselines are:
   - **Bedroom median:** the median rent for the same bedroom count in the
     other folds.
   - **HUD:** the latest fiscal year's Fair Market Rent for the bedroom
     count, with 4 or more bedrooms capped at HUD's 4.

## Output

```ts
const model = fitRent(examples, settings);
model.predict(q: RentQuery): { estimate, low, high, mean }  // dollars a month
model.average(queries): { average, low, high }              // over many dwellings
model.explain(q): { typical, factors }                      // the typical rent, and what learning each fact in turn multiplies it by
model.heldOut(facts?): number[]                             // each offer's rent, estimated without it from only `facts`
fitSale(...).predict(q: SaleQuery): { estimate, low, high, cell }
evaluate(...).rent.matched.model.parcel: Metrics            // and .bedrooms, .bathrooms, .everything; likeStrs for the weighted scores
// Metrics: { n, medianAbsPctError, meanAbsPctError, bias }
```

Every field of `RentQuery` is optional. `rentQueryOf(parcel)` (`src/parcel.ts`) fills
in the parcel's. `SaleQuery` is `{ appraisedValue, parcelType, area }`.

## Examples

These were run with default settings. The numbers change with each import
and parcel scrape.

```sh
pnpm model rent --parcel 07601523000
# 160 CRYSTAL MOUNTAIN RD (RESIDENTIAL, Girdwood, 2 dwellings, built 1974, appraised $765,200)
# $2,131 a month for a dwelling there (80.0% interval $1,656 to $2,671), from 1073 offers, 258 matched to a parcel

pnpm model rent --parcel 07601523000 --bedrooms 2
# 160 CRYSTAL MOUNTAIN RD (RESIDENTIAL, Girdwood, 2 dwellings, built 1974, appraised $765,200)
# $2,323 a month for a dwelling there (80.0% interval $1,916 to $2,779), from 1073 offers, 258 matched to a parcel

pnpm model rent --bedrooms 2 --bathrooms 1 --area Spenard
# $1,705 a month (80.0% interval $1,425 to $2,006), from 1073 offers, 258 matched to a parcel

pnpm model conversions
# average long-term rent of the 1728 dwellings listed whole as short-term rentals (95% interval)
#   All                  n= 1728  $2,285 a month ($2,230 to $2,341)
#   Girdwood             n=  240  $2,732 a month ($2,588 to $2,876)
#   Rest of the Muni     n= 1488  $2,213 a month ($2,150 to $2,277)
#   Studio or 1 bedroom  n=  511  $1,623 a month ($1,541 to $1,704)
#   2 bedrooms           n=  640  $2,048 a month ($2,003 to $2,094)
#   3 bedrooms           n=  383  $2,740 a month ($2,682 to $2,798)
#   4 or more bedrooms   n=  194  $3,917 a month ($3,659 to $4,174)

pnpm model sale --parcel 07601523000
# 160 CRYSTAL MOUNTAIN RD (RESIDENTIAL, Girdwood, 2 dwellings, built 1974, appraised $765,200)
# $863,901 ($744,032 to $1,039,677), multiple from cell 'RESIDENTIAL|' of 240 offers
```

`--area` takes a community council or market name. A council
with too few offers for a rent of its own is read as none of those that have one. A
parcel's area is its community council. A rent is for one dwelling, and a sale
price for the whole parcel.

`pnpm model evaluate` prints the evaluation:

```
rent (asking monthly rent, from 1073 offers; dropped: {"other market":1170,"no price":476,"price out of range":14,"repost":697})
on offers matched to a parcel
  parcel alone             n=  258  median error  12.8%  mean error  15.5%  bias  -1.9%
  + bedrooms               n=  258  median error  10.2%  mean error  11.7%  bias  -0.8%
  + bathrooms              n=  258  median error  10.2%  mean error  11.5%  bias  -0.5%
  + all the post says      n=  258  median error   8.1%  mean error  10.5%  bias  -1.1%
  median for bedrooms      n=  258  median error  15.9%  mean error  18.8%  bias  -2.9%
  HUD FMR for bedrooms     n=  253  median error  18.0%  mean error  20.3%  bias -18.0%
the same offers, weighted to the kinds and sizes of short-term rentals
  parcel alone             n=  247  median error  14.2%  mean error  18.2%  bias   1.6%
  + bedrooms               n=  247  median error   9.6%  mean error  11.3%  bias  -1.6%
  + bathrooms              n=  247  median error   8.6%  mean error  11.7%  bias  -1.6%
  + all the post says      n=  247  median error   8.0%  mean error  11.0%  bias  -2.3%
  median for bedrooms      n=  247  median error  15.2%  mean error  17.8%  bias -10.3%
  HUD FMR for bedrooms     n=  247  median error  24.4%  mean error  24.6%  bias -25.2%
on offers with no parcel
  all the post says        n=  815  median error  10.2%  mean error  14.8%  bias  -1.3%

sale (asking price; 240 offers matched a parcel; dropped: {"price out of range":79,"other market":1619,"no price":286,"repost":328})
  appraisal multiple       n=  240  median error   8.8%  mean error  11.8%  bias  -4.1%  interval coverage 77.1%
```

`--settings` takes a JSON object of overrides, such as
`'{"dedupe":"none"}'` to count reposts.

Errors are against asking prices, which are what posts state, not what a
place rented or sold for. Parcels are matched only for posts that give a street
address, so what the model knows of parcels comes from fewer offers, of the kinds of
places people advertise that way. The Muni counts a house with a rented-out
basement as one dwelling, so the basement is priced from the value of the whole
house, and likely too high.

## Tests

`pnpm --filter @anchorage-housing/price-model test` runs offline, on synthetic offers.
