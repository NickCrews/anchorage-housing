# A property tax exemption for converting Girdwood STRs to long-term rentals

As of the 2026-12-05 daily run. Asks whether exempting a dwelling from
property tax, while it is rented long-term, would move Girdwood's short-term
rentals to long-term tenants, and what it would cost other GVSA taxpayers.

Open the notebook in the browser, no install needed:
<https://molab.marimo.io/github/NickCrews/anchorage-housing/blob/main/docs/research/str-ltr-tax-incentive/notebook.py>

Or run it locally:

```sh
uvx marimo edit --sandbox docs/research/str-ltr-tax-incentive/notebook.py
```

## Files

- [`notebook.py`](notebook.py): the analysis. Every assumption is a control.
- [`extract.sql`](extract.sql): writes `public/` from the published
  database. Rerun it to refresh the data.
- `public/`: the extracts the notebook reads. No owner names or street
  addresses.

## What it finds at the default settings

The defaults are 2026 mill rates, HUD fair market rents, 30% short-term
running costs, 10% long-term running costs, and earnings at each listing's
median quoted rate with 40% of nights booked. The notebook shows how each
figure moves with every assumption.

- 278 STR dwellings on 242 Girdwood parcels would qualify (entire homes,
  including ADUs on parcels where the owner lives in another unit). 52
  registrations are left out because the owner lives in the rented
  dwelling.
- Exempting the GVSA and areawide levies would save the median dwelling
  about $3,000 a year, about 5% of what it grosses from guests.
- The exemption tips 3 of 203 dwellings with an earnings estimate. For most
  of the rest, the difference between short-term and long-term income is
  larger than the dwelling's entire property tax bill. If short-term earnings
  are half the default, the exemption tips about one dwelling in five, so
  the answer depends on the earnings model.
- If every qualifying dwelling converted, the GVSA rate would rise from 5.34
  to 6.30 mills, over the 6.00-mill cap in AMC 27.30.020: about $570 a year
  on the median owner-occupied home.

## Open questions

The notebook's last section covers the legal authority (2026's HB 13,
ch. 25 SLA 2026, as summarized; the enrolled text still needs reading),
whether an exemption can reach the GVSA levy alone, the 31-day definition
of long-term, gaming and clawback, second homes the exemption does not
reach, and paying owners directly instead.
