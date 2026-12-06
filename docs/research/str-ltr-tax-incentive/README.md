# A property tax exemption for converting Girdwood STRs to long-term rentals

As of the 2026-12-05 daily run. Asks whether exempting a dwelling from
property tax, while it is rented long-term, would move Girdwood's short-term
rentals to long-term tenants, and what it would cost other GVSA taxpayers.

Open the notebook in the browser, no install needed:
<https://molab.marimo.io/github/NickCrews/anchorage-housing/blob/main/docs/research/str-ltr-tax-incentive/notebook.py>

Or run it locally:

```sh
uvx marimo run --sandbox docs/research/str-ltr-tax-incentive/notebook.py
```

## Files

- [`notebook.py`](notebook.py): the analysis. Every assumption is a control.
- [`extract.sql`](extract.sql): writes `public/` from the published
  database. Rerun it to refresh the data.
- `public/`: the extracts the notebook reads. No owner names or street
  addresses.

## What it finds at the default settings

The defaults are 2026 mill rates, the GVSA and areawide levies waived on up
to $500,000 of value per parcel, HUD fair market rents, 30% short-term
running costs, 10% long-term running costs, and earnings at each listing's
median quoted rate with 40% of nights booked. The notebook shows how each
figure moves with every assumption.

- 278 STR dwellings on 242 Girdwood parcels would qualify (entire homes,
  including ADUs on parcels where the owner lives in another unit). 52
  registrations are left out because the owner lives in the rented
  dwelling.
- Exempting the GVSA and areawide levies would save the median dwelling
  about $2,900 a year, about 4% of what it grosses from guests. The
  $500,000 cap waives about 48% of the tax bill for the lowest-value third of
  rentals and 31% for the highest-value third.
- Counting money alone, short-term renting pays the typical owner about
  $20,000 a year more than a long-term tenant at HUD rents, about 8 times
  the exemption. For 194 of the 203 dwellings with an earnings estimate (70%
  of the 278 that qualify), that difference is larger than the dwelling's
  entire property tax bill. The
  notebook does not predict how many owners would switch: owners weigh more
  than money, and the difference shrinks quickly with higher Girdwood rents
  or lower earnings.
- Every 10 dwellings that switch stop paying about $21,000 a year of the
  GVSA's $5.57 million levy, adding about $12 a year to the median
  owner-occupied parcel's bill. With the $500,000 cap, the GVSA rate stays
  under its 6.00-mill cap in AMC 27.30.020 however many switch; without a
  cap it passes it once about 200 dwellings (72% of those that qualify)
  switch.

## Open questions

The notebook's last section covers the legal authority (2026's HB 13,
ch. 25 SLA 2026, as summarized; the enrolled text still needs reading),
whether an exemption can reach the GVSA levy alone, the 31-day definition
of long-term, gaming and clawback, second homes the exemption does not
reach, and paying owners directly instead.
