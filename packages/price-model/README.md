# `@anchorage-housing/price-model`

Estimates what a place rents or sells for, from the asking prices in
Facebook offers, the Muni's parcel appraisals and HUD's Fair Market Rents.
The published tables record what posts say. Every judgement about which
posts to believe and how to combine them is made here, as a field of
`ModelSettings`, so it can be seen, changed and measured.

`pnpm model` runs this code in Node. The site's page on it
(`packages/ui`, `/about/prices`) runs the same code in the browser, with a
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
  `offerRowsSql(kinds)` gives the same rows for other kinds, such as
  `room_for_rent`, which the models do not use and `prepare` accepts.
- `FMR_ROWS_SQL` → `FmrRow[]`: `{ fiscal_year, bedrooms, fair_market_rent }`
  from `hud_fair_market_rents` for the Muni (`county_fips` `02020`).

## Settings

`ModelSettings` (`src/settings.ts`). `withDefaults(partial)` fills in the
rest from `DEFAULT_SETTINGS`.

| Setting | Default | What it decides |
| --- | --- | --- |
| `dedupe` | `reposts` | `reposts` counts a repost once, at its latest price: the same `normalized_text_key`, or the same parcel for sale, or for rent with the same bedrooms and rent; or, for rent, the same place, address, rent, bedrooms, bathrooms, square feet and building kind, when the post names a place within Anchorage or another town. `none` counts every post. |
| `markets` | `['anchorage']` | Markets to train on; empty for all. |
| `postedSince` | `2024-01-01` | Older offers are dropped. |
| `rentRange` | `[300, 8000]` | Monthly rents outside it are dropped. |
| `saleRange` | `[30000, 3000000]` | Sale prices outside it are dropped. |
| `saleParcelTypes` | `['RESIDENTIAL', 'CONDO']` | Parcel types whose appraisal stands for the one dwelling offered. A dwelling in a manufactured-home park matches the whole park's parcel, so `MH PARK` is left out. |
| `ridgeLambda` | 1 | Ridge penalty on the rent coefficients. |
| `minAreaCount` | 15 | Fewest offers for an area to get its own rent coefficient, or its own sale multiple. |
| `folds` | 5 | Cross-validation folds. |
| `intervalCoverage` | 0.8 | The interval's coverage: 0.8 gives the 10th to 90th percentile. |
| `features` | all on | Rent features: `bedrooms`, `bathrooms`, `sqft`, `buildingKind`, `area`, `furnished`, `utilitiesIncluded`, `postedYear`, and the parcel's `landValue`, `buildingValue`, `livingUnits`, `yearBuilt` and `parcelType`. |

## Steps

1. **`prepare(rows, kind, settings)`** (`src/prepare.ts`) turns offer rows
   into `Example`s. Offers are dropped, in this order, for having no price,
   a price out of range, another market, an old post, and being a repost. Each drop is counted by reason in
   `dropped`.
2. **`fitRent(examples, settings)`** (`src/rent.ts`) fits a ridge
   regression of log monthly rent. Its features are:
   - bedrooms, as categories `0`, `1`, `2`, `3`, `4+` and `unknown`;
   - bathrooms and log square feet, each with a missing indicator;
   - building kind, for kinds with at least 5 offers;
   - area;
   - furnished, with a missing indicator;
   - utilities included;
   - year posted;
   - the parcel's type, log land value and log building value per living unit,
     log living units, and year built, each with a missing indicator.

   The interval comes from the quantiles of cross-validated residuals.
   **`fitParcelRent(examples, settings)`** is the same regression on only the
   offers matched to a parcel and only the features the Muni records of any
   parcel: the last group, area and year posted. The Muni records no bedrooms,
   so this is what prices a parcel that was never advertised. When the bedrooms
   are known, `fitRent` with the parcel's facts is more accurate.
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
5. **`evaluate(rows, fmr, settings)`** (`src/evaluate.ts`) cross-validates
   both models, the parcel-only rent model and two rent baselines. Offers at
   one street address, and reposts, always land in one fold, so that no model is
   scored on a parcel whose price it saw.
   - **Bedroom median:** the median rent for the same bedroom count in the
     other folds.
   - **HUD:** the latest fiscal year's Fair Market Rent for the bedroom
     count, with 4 or more bedrooms capped at HUD's 4.

## Output

```ts
fitRent(...).predict(q: RentQuery): { estimate, low, high }     // dollars a month
fitRent(...).explain(q: RentQuery): { typical, factors }        // the typical rent, and what each fact multiplies it by
fitSale(...).predict(q: SaleQuery): { estimate, low, high, cell }
evaluate(...): {
  rent: { model: Metrics, modelOnParcels: Metrics, parcelOnly: Metrics | null, bedroomMedian: Metrics, hudFmr: Metrics | null, dropped },
  sale: { model: Metrics, dropped, offersWithParcel },
}
// Metrics: { n, medianAbsPctError, meanAbsPctError, intervalCoverage }
```

`RentQuery` is `{ bedrooms, bathrooms?, sqft?, buildingKind?, area?, furnished?, utilitiesIncluded?, landValue?, buildingValue?, livingUnits?, yearBuilt?, parcelType?, postedOn? }`.
A field left `null` or out is treated as missing, the way a post that
doesn't give it is. `SaleQuery` is `{ appraisedValue, parcelType, area }`.
`fitRent(...).coefficients` lists each feature's coefficient on the log
scale.

## Examples

These were run with default settings. The numbers change with each import
and parcel scrape.

```sh
pnpm model rent --bedrooms 2 --bathrooms 1 --area Spenard
# $1,658 a month (80.0% interval $1,346 to $2,049), from 1066 offers

pnpm model rent --parcel 07601523000
# 160 CRYSTAL MOUNTAIN RD (RESIDENTIAL, Girdwood, 2 dwellings, built 1974, appraised $765,200)
# $2,642 a month for a dwelling there (80.0% interval $2,043 to $3,378), from 258 offers

pnpm model rent --parcel 07601523000 --bedrooms 2
# 160 CRYSTAL MOUNTAIN RD (RESIDENTIAL, Girdwood, 2 dwellings, built 1974, appraised $765,200)
# $1,842 a month for a dwelling there (80.0% interval $1,495 to $2,276), from 1066 offers

pnpm model sale --parcel 07601523000
# 160 CRYSTAL MOUNTAIN RD (RESIDENTIAL, Girdwood, 2 dwellings, built 1974, appraised $765,200)
# $863,901 ($744,032 to $1,039,677), multiple from cell 'RESIDENTIAL|' of 240 offers
```

`--area` takes a community council or market name. A name the model has
no coefficient for, such as an area with too few offers, adds nothing. A
parcel's area is its community council. A rent is for one dwelling, and a sale
price for the whole parcel.

`pnpm model evaluate` prints the evaluation:

```
rent (asking monthly rent; dropped: {"other market":1170,"price out of range":14,"no price":476,"repost":704})
  model                  n= 1066  median error  10.2%  mean error  13.8%  interval coverage 79.9%
    on matched parcels   n=  258  median error   8.5%  mean error  12.1%  interval coverage 82.6%
    parcel facts alone   n=  258  median error  12.7%  mean error  16.5%  interval coverage 79.8%
  median for bedrooms    n= 1066  median error  15.1%  mean error  18.5%  interval coverage —
  HUD FMR for bedrooms   n= 1049  median error  18.0%  mean error  20.7%  interval coverage —

sale (asking price; 240 offers matched a parcel; dropped: {"other market":1619,"no price":286,"price out of range":79,"repost":318})
  appraisal multiple     n=  240  median error   8.8%  mean error  11.8%  interval coverage 77.1%
```

`--settings` takes a JSON object of overrides, such as
`'{"dedupe":"none"}'` to count reposts.

Errors are against asking prices, which are what posts state, not what a
place rented or sold for. Parcels are matched only for posts that give a street
address, so the parcel model learns from fewer offers, of the kinds of places
people advertise that way.

## Tests

`pnpm --filter @anchorage-housing/price-model test` runs offline, on synthetic offers.
