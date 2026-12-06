# /// script
# requires-python = ">=3.11"
# dependencies = ["marimo", "numpy", "pandas", "altair"]
# ///

import marimo

__generated_with = "0.26.0"
app = marimo.App(width="medium")


@app.cell
def _():
    import io
    import sys
    from dataclasses import dataclass
    from typing import Callable

    import altair as alt
    import marimo as mo
    import numpy as np
    import pandas as pd

    return Callable, alt, dataclass, io, mo, np, pd, sys


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    # Would a property tax break move Girdwood's short-term rentals to long-term tenants?

    Would exempting a home from property tax, for as long as it is rented to
    a long-term tenant, get owners of short-term rentals in Girdwood to
    switch? This notebook estimates, for every short-term rental registered
    on a Girdwood parcel:

    1. whether it would qualify,
    2. the most it could save in property tax each year,
    3. how that saving compares with what it earns from guests,
    4. how it compares with what the owner would earn renting long-term,
    5. what the exemptions would cost: how much the Girdwood Valley Service
       Area (GVSA) mill rate would rise to raise the same levy, and what that
       adds to everyone else's bill.

    Every assumption is a control. Change one and every figure below
    recomputes. The controls start at the values explained beside them.

    **What the data can and cannot say.** Airbnb listings and their calendars
    have been read every day since 24 September 2026, so earnings rest on
    about ten weeks of Girdwood's slowest season plus the bookings already on
    the calendar for the coming year. A full year of earnings needs a model,
    and the model is the biggest uncertainty here, so it is pluggable:
    section 3 offers several and explains how to add one.
    """)
    return


@app.cell(hide_code=True)
def _(headline):
    headline
    return


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    ## 1. Data

    `public/` holds five extracts written by [`extract.sql`](extract.sql)
    from the project's published database (`gh release download latest-data
    --repo NickCrews/anchorage-housing`). Run locally, the notebook reads them
    from `public/` beside it; on molab or in the browser, from the repository
    on GitHub. They hold no owner names or street addresses.

    | File | One row per | What |
    | --- | --- | --- |
    | `parcels.csv` | parcel in a Girdwood zoning district | type, land use, living units, appraised value, which exemptions it holds, where the owner's tax bill is mailed |
    | `registrations.csv` | active STR registration on a Girdwood parcel | its parcel, and how many active Airbnb listings print it |
    | `listings.csv` | active Airbnb listing in Girdwood | its registration, room or entire home, bedrooms |
    | `listing_months.csv` | listing and calendar month | nights available, blocked (closed more than 14 nights in a row) and booked, and the nightly rate Airbnb quoted |
    | `meta.csv` | - | the dates the data was read |

    "Girdwood" is every parcel zoned in one of Title 21's Girdwood districts
    (`GR-1`, `GC-6`, `GOS`, ...). That is close to the GVSA boundary; it
    leaves out a few parcels outside the valley's zoning.
    """)
    return


@app.cell
def _(io, mo, pd, sys):
    DATA_URL = (
        "https://raw.githubusercontent.com/NickCrews/anchorage-housing/main/"
        "docs/research/str-ltr-tax-incentive/public"
    )

    def read_csv(name, **kwargs):
        """Read `public/<name>` beside the notebook, or from GitHub when it is not there."""
        _dir = mo.notebook_dir()
        if _dir is not None and (_dir / "public" / name).exists():
            return pd.read_csv(_dir / "public" / name, **kwargs)
        if sys.platform == "emscripten":
            from pyodide.http import open_url

            return pd.read_csv(io.StringIO(open_url(f"{DATA_URL}/{name}").read()), **kwargs)
        return pd.read_csv(f"{DATA_URL}/{name}", **kwargs)

    parcels = read_csv("parcels.csv", dtype={"parcel_id": str})
    registrations = read_csv("registrations.csv", dtype={"parcel_id": str})
    listings = read_csv("listings.csv", dtype={"parcel_id": str, "listing_id": str})
    listing_months = read_csv(
        "listing_months.csv", dtype={"listing_id": str}, parse_dates=["month"]
    )
    meta = read_csv("meta.csv", parse_dates=["first_scrape_date", "latest_scrape_date"]).iloc[0]
    return listing_months, listings, meta, parcels, registrations


@app.cell
def _(listing_months, listings, meta, mo, parcels, registrations):
    def _download(df, name):
        return mo.download(
            data=df.to_csv(index=False).encode(),
            filename=name,
            mimetype="text/csv",
            label=f"{name} ({len(df):,} rows)",
        )

    mo.vstack(
        [
            mo.md(
                f"Data read {meta.first_scrape_date:%-d %B %Y} to "
                f"{meta.latest_scrape_date:%-d %B %Y}."
            ),
            mo.hstack(
                [
                    _download(parcels, "parcels.csv"),
                    _download(registrations, "registrations.csv"),
                    _download(listings, "listings.csv"),
                    _download(listing_months, "listing_months.csv"),
                ],
                justify="start",
            ),
        ]
    )
    return


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    ## 2. Girdwood's property tax

    A Girdwood property pays three kinds of levy. Rates are mills: dollars per
    \$1,000 of taxable value. The 2026 rates are from the Assembly's levy
    ordinance, [AO 2026-43](https://www.muni.org/Documents/Departments/Management%20and%20Budget/2026/Assembly%20Documents%20Revised%20Budget/AO%202026-043,%20with%20Conforming%20Amendments.pdf?t=202608111445350):

    | Levy | 2026 mills | Could a Girdwood exemption reach it? |
    | --- | --- | --- |
    | Girdwood Valley Service Area (Fund 106) | 5.34 | Yes. Capped at 6.00 mills by AMC 27.30.020 |
    | Muni areawide: general (0.36), EMS lease (0.02), APD IT systems (0.04) | 0.42 | Yes |
    | Anchorage School District, areawide | 6.32 | Left out of this analysis |

    Of the part a local exemption would touch, the GVSA is 93%. The school
    levy is counted in what an owner pays today but never exempted.

    Taxable value is computed from each parcel's appraised value less the
    exemptions it holds: wholly exempt for government, nonprofit and common
    land; 40% of value up to \$75,000 for an owner's primary residence
    (AMC 12.15.015); the first \$150,000 for a senior or disabled veteran
    (AS 29.45.030). The parcels give a GVSA levy within a few percent of the
    \$5.4 to \$5.7 million the 2026 budget documents show.
    """)
    return


@app.cell
def _(np, parcels):
    MILLS = {"GVSA": 5.34, "Muni areawide": 0.42, "School": 6.32}
    GVSA_CAP_MILLS = 6.00
    # The Muni's total taxable value: AO 2026-43 says $393,479,916 is "an
    # average tax rate of 8.97 mills" across the Muni.
    MUNI_TAXABLE_VALUE = 393_479_916 / 8.97 * 1000

    def taxable_value(p):
        """Appraised value less the exemptions the parcel holds."""
        v = p.appraised_value.astype(float)
        v = v - np.where(p.owner_occupied, np.minimum(0.4 * v, 75_000), 0)
        v = v - np.where(p.senior_exemption | p.veteran_exemption, 150_000, 0)
        v = np.where(p.fully_exempt, 0, v)
        return np.maximum(v, 0)

    parcels_taxed = parcels.assign(taxable_value=taxable_value(parcels))
    gvsa_taxable_value = parcels_taxed.taxable_value.sum()
    gvsa_levy = gvsa_taxable_value * MILLS["GVSA"] / 1000
    return (
        GVSA_CAP_MILLS,
        MILLS,
        MUNI_TAXABLE_VALUE,
        gvsa_levy,
        gvsa_taxable_value,
        parcels_taxed,
    )


@app.cell(hide_code=True)
def _(MILLS, gvsa_levy, gvsa_taxable_value, mo, parcels_taxed):
    _homes = parcels_taxed[
        parcels_taxed.owner_occupied & (parcels_taxed.land_use == "Residential 1 Family")
    ]
    _median = _homes.taxable_value.median()
    mo.md(
        rf"""
        Girdwood's parcels hold **\${gvsa_taxable_value / 1e9:,.2f} billion** of
        taxable value, so 5.34 mills raises **\${gvsa_levy / 1e6:,.2f} million**
        for the GVSA. The median owner-occupied single-family home is taxable on
        \${_median:,.0f} and pays \${_median * MILLS['GVSA'] / 1000:,.0f} to the
        GVSA, \${_median * MILLS['Muni areawide'] / 1000:,.0f} areawide and
        \${_median * MILLS['School'] / 1000:,.0f} to the schools.
        """
    )
    return


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    ## 3. What a short-term rental earns in a year

    Airbnb publishes, for each night, whether a listing is open, and a price
    for open stays. A closed night may be booked or closed by the owner, so
    the calendar estimate from the project's story site is reused: a closed
    stretch longer than 14 nights is *blocked* (owner's use, a closed season, a
    tenant), shorter stretches are *booked*. Each booked night earns the
    nightly rate Airbnb quoted for that month, before cleaning fees and taxes.
    That gives each listing's earnings for nights already past, and the
    bookings on its calendar for the coming year.

    Turning that into a year is a modelling choice. Each **earnings model**
    below takes the data and returns one figure per listing: its gross
    earnings from guests in a typical year. Pick one; its own controls appear
    beside it.

    **Adding a model.** Write a function
    `estimate(data, **params) -> DataFrame[listing_id, revenue]` and a
    function `params(data) -> dict[str, marimo UI element]` for its controls,
    wrap them in `EarningsModel(name, description, params, estimate)` in a new
    cell, and add it to `EARNINGS_MODELS`. Nothing else changes: every section
    below reads only the `revenue` column.
    """)
    return


@app.cell
def _(Callable, dataclass, listing_months, listings, meta, pd):
    @dataclass(frozen=True)
    class EarningsData:
        """What every earnings model is given."""

        listings: pd.DataFrame
        listing_months: pd.DataFrame
        first_scrape_date: pd.Timestamp
        latest_scrape_date: pd.Timestamp

    @dataclass(frozen=True)
    class EarningsModel:
        """A way to estimate each listing's gross earnings from guests in a year.

        `params(data)` returns the model's controls as a dict of marimo UI
        elements; `estimate(data, **values)` gets their values and returns a
        DataFrame with one row per listing: `listing_id` and `revenue` (dollars
        per year).
        """

        name: str
        description: str
        params: Callable[[EarningsData], dict]
        estimate: Callable[..., pd.DataFrame]

    earnings_data = EarningsData(
        listings=listings,
        listing_months=listing_months.assign(
            booked=lambda d: d.booked_observed + d.booked_inferred
        ),
        first_scrape_date=meta.first_scrape_date,
        latest_scrape_date=meta.latest_scrape_date,
    )
    return EarningsModel, earnings_data


@app.cell
def _(EarningsModel, mo, pd):
    def _params(data):
        return {
            "season_share": mo.ui.slider(
                5, 40, step=1, value=12,
                label="Share of a year's earnings made on the dates observed (%)",
                show_value=True,
            ),
            "count_inferred": mo.ui.switch(
                value=True, label="Count nights already closed when first read as booked"
            ),
        }

    def _estimate(data, season_share, count_inferred):
        m = data.listing_months
        booked_past = m.booked_observed + (m.booked_inferred if count_inferred else 0)
        # Past nights of a month that is partly past: scale the month's booked
        # nights by the share of its nights that are past.
        past = booked_past * (m.past_nights / m.nights.where(m.nights > 0))
        rev = (past * m.nightly_rate).groupby(m.listing_id).sum()
        return pd.DataFrame(
            {"listing_id": rev.index, "revenue": rev.values / (season_share / 100)}
        )

    calendar_scaled = EarningsModel(
        name="Calendar so far, scaled to a year",
        description=(
            "Earnings on nights already past (late September to early December), "
            "divided by the share of a year's earnings those dates make. They are "
            "20% of the year's nights but Girdwood's slowest weeks, between the "
            "summer season and ski season, so the default share is 12%. Nobody "
            "publishes Girdwood's seasonal split; room tax collections by month "
            "would settle it. Results swing in inverse proportion to the share."
        ),
        params=_params,
        estimate=_estimate,
    )
    return (calendar_scaled,)


@app.cell
def _(EarningsModel, mo, pd):
    def _params(data):
        return {
            "occupancy": mo.ui.slider(
                10, 80, step=1, value=40,
                label="Nights booked in a year (%)",
                show_value=True,
            ),
        }

    def _estimate(data, occupancy):
        m = data.listing_months
        rate = m.groupby("listing_id").nightly_rate.median()
        return pd.DataFrame(
            {"listing_id": rate.index, "revenue": rate.values * 365 * occupancy / 100}
        )

    rate_times_occupancy = EarningsModel(
        name="Nightly rate × occupancy",
        description=(
            "Each listing's median quoted nightly rate times the nights it is "
            "booked in a year, the same occupancy for every listing. The default "
            "40% is an assumption: observed occupancy was 17 to 21% in October and "
            "November, the off season, and ski and summer months run well above it. "
            "Quotes are for stays still open, often discounted, so the rate leans low."
        ),
        params=_params,
        estimate=_estimate,
    )
    return (rate_times_occupancy,)


@app.cell
def _(EarningsModel, mo, pd):
    def _params(data):
        return {
            "count_inferred": mo.ui.switch(
                value=True, label="Count nights already closed when first read as booked"
            ),
        }

    def _estimate(data, count_inferred):
        m = data.listing_months
        start = data.latest_scrape_date
        end = start + pd.DateOffset(years=1)
        future = m[(m.month >= start - pd.offsets.MonthBegin(1)) & (m.month < end)]
        booked = future.booked_observed + (future.booked_inferred if count_inferred else 0)
        # The current month is partly past: keep only its future share.
        booked = booked * ((future.nights - future.past_nights) / future.nights.where(future.nights > 0))
        rev = (booked * future.nightly_rate).groupby(future.listing_id).sum()
        out = pd.DataFrame({"listing_id": m.listing_id.unique()})
        out["revenue"] = out.listing_id.map(rev).fillna(0)
        return out

    booked_ahead = EarningsModel(
        name="Booked so far for the next 12 months (a floor)",
        description=(
            "Only the nights already booked for the coming year, at quoted rates. "
            "Bookings keep arriving until the night itself, so this is the least "
            "a listing will earn, not an estimate of what it will earn. Use it to "
            "see whether the conclusions hold even at the lowest possible earnings."
        ),
        params=_params,
        estimate=_estimate,
    )
    return (booked_ahead,)


@app.cell
def _(EarningsModel, mo, pd):
    def _params(data):
        return {
            "per_bedroom": mo.ui.number(
                start=0, stop=200_000, step=1000, value=15_000,
                label="Gross earnings per bedroom per year ($)",
            ),
            "studio": mo.ui.number(
                start=0, stop=200_000, step=1000, value=20_000,
                label="Gross earnings for a studio per year ($)",
            ),
        }

    def _estimate(data, per_bedroom, studio):
        l = data.listings
        rev = l.bedrooms.fillna(1).map(lambda b: studio if b == 0 else b * per_bedroom)
        return pd.DataFrame({"listing_id": l.listing_id, "revenue": rev.values})

    per_bedroom = EarningsModel(
        name="A market figure per bedroom",
        description=(
            "Every listing earns the same amount per bedroom. Use it to plug in "
            "figures from a market report (AirDNA, a property manager) or a "
            "Girdwood host survey. The defaults are placeholders to replace."
        ),
        params=_params,
        estimate=_estimate,
    )
    return (per_bedroom,)


@app.cell
def _(booked_ahead, calendar_scaled, mo, per_bedroom, rate_times_occupancy):
    EARNINGS_MODELS = {
        m.name: m
        for m in [rate_times_occupancy, calendar_scaled, booked_ahead, per_bedroom]
    }
    model_picker = mo.ui.dropdown(
        options=list(EARNINGS_MODELS),
        value=rate_times_occupancy.name,
        label="Earnings model",
    )
    return EARNINGS_MODELS, model_picker


@app.cell
def _(EARNINGS_MODELS, earnings_data, mo, model_picker):
    earnings_model = EARNINGS_MODELS[model_picker.value]
    model_params = mo.ui.dictionary(earnings_model.params(earnings_data))
    return earnings_model, model_params


@app.cell(hide_code=True)
def _(earnings_model, mo, model_params, model_picker):
    mo.vstack(
        [
            model_picker,
            mo.md(earnings_model.description),
            *model_params.values(),
        ]
    )
    return


@app.cell
def _(earnings_data, earnings_model, model_params):
    listing_revenue = earnings_model.estimate(earnings_data, **model_params.value)
    return (listing_revenue,)


@app.cell(hide_code=True)
def _(alt, listing_revenue, listings, mo):
    _df = listing_revenue.merge(listings[["listing_id", "listing_type"]])
    _df = _df[_df.listing_type == "entire_home"]
    _chart = (
        alt.Chart(_df)
        .mark_bar()
        .encode(
            alt.X("revenue:Q", bin=alt.Bin(maxbins=40), title="Gross earnings per year ($)"),
            alt.Y("count():Q", title="Entire-home listings"),
        )
        .properties(height=200, width="container")
    )
    mo.vstack(
        [
            mo.md(
                f"Under this model the median entire-home listing grosses "
                rf"**\${_df.revenue.median():,.0f}** a year; the middle half "
                rf"\${_df.revenue.quantile(0.25):,.0f} to \${_df.revenue.quantile(0.75):,.0f}."
            ),
            _chart,
        ]
    )
    return


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    ## 4. From listings to dwellings

    An exemption would be granted per dwelling: a house, condo, apartment or
    accessory unit. The project has no dwelling table yet, so each STR
    registration stands for the dwellings it covers:

    - A registration printed by one entire-home listing is one dwelling.
    - A registration printed by several entire-home listings is one dwelling
      per listing, unless one listing has at least as many bedrooms as the
      others together. That listing rents them all at once (a "combo"), so
      it is dropped: its bookings already show as closed nights on the
      others' calendars.
    - A registration printed only by room listings is a set of rooms in a
      home. A room can be rented to a long-term roommate, so rooms are a
      control below.
    - A registration with no active Airbnb listing may be on Vrbo, rented
      direct, or lapsed. It has no earnings estimate. It counts toward the
      tax-base cost when every eligible dwelling converts, and is left out of
      the earnings comparisons.

    A dwelling's value is its parcel's appraised value divided among the
    parcel's living units. That treats an accessory unit as worth as much as
    the main house, which overstates what an ADU would save.
    """)
    return


@app.cell
def _(listing_revenue, listings, np, parcels_taxed, pd, registrations):
    def _dwellings():
        lst = listings.merge(listing_revenue, on="listing_id", how="left")
        lst = lst[lst.registration_id.notna()]
        rows = []
        for reg_id, grp in lst.groupby("registration_id"):
            homes = grp[grp.listing_type == "entire_home"]
            if len(homes):
                beds = homes.bedrooms.fillna(1)
                combo = None
                if len(homes) > 1:
                    top = beds.idxmax()
                    if beds[top] >= beds.drop(top).sum():
                        combo = top
                kept = homes.drop(index=combo) if combo is not None else homes
                rows.append(
                    {
                        "registration_id": reg_id,
                        "kind": "Entire home",
                        "dwellings": len(kept),
                        "bedrooms_list": list(kept.bedrooms.fillna(1).astype(int)),
                        "rooms": 0,
                        "listings": len(grp),
                        "revenue": kept.revenue.sum(min_count=1),
                    }
                )
            else:
                rows.append(
                    {
                        "registration_id": reg_id,
                        "kind": "Rooms",
                        "dwellings": 1,
                        "bedrooms_list": [],
                        "rooms": len(grp),
                        "listings": len(grp),
                        "revenue": grp.revenue.sum(min_count=1),
                    }
                )
        d = registrations.merge(pd.DataFrame(rows), on="registration_id", how="left")
        d["kind"] = d.kind.fillna("No Airbnb listing")
        d["dwellings"] = d.dwellings.fillna(1).astype(int)
        d["rooms"] = d.rooms.fillna(0).astype(int)
        d["listings"] = d.listings.fillna(0).astype(int)
        d["bedrooms_list"] = d.bedrooms_list.apply(lambda x: x if isinstance(x, list) else [])

        d = d.merge(parcels_taxed, on="parcel_id", how="left")
        # Dwellings the parcel holds: its living units, or more if more are registered.
        registered = d.groupby("parcel_id").dwellings.transform("sum")
        units = np.maximum(d.living_units.fillna(1), registered).clip(lower=1)
        # An owner-occupied parcel's homeowner exemption belongs to the owner's
        # own dwelling, so a rented dwelling's share is of the appraised value.
        share = d.dwellings / units
        d["dwelling_value"] = np.minimum(
            d.appraised_value * share,
            np.where(d.owner_occupied, d.appraised_value * share, d.taxable_value),
        )
        # The owner lives in the rented dwelling when the parcel has no unit to spare.
        d["owner_lives_in_it"] = d.owner_occupied & (registered >= units)
        return d

    dwellings = _dwellings()
    return (dwellings,)


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    ## 5. The policy

    **Who qualifies.** The default is any STR dwelling that could be a
    full-time long-term rental: entire homes, including an ADU or apartment on
    a parcel where the owner lives in another unit. A dwelling the owner
    lives in themselves cannot be rented long-term without the owner moving
    out, so it never qualifies.

    The owner-residency switch tests the mailing address on the owner's tax
    bill, the only residency the data shows. None of the Muni's property tax
    exemptions require the owner to be registered to vote; the closest test
    is the residential exemption's primary-residence requirement. Voter
    registration fits better as proof that the *tenant* lives in Girdwood
    year-round (see section 9).

    **What it exempts.** The levies, how much of the dwelling's value, and an
    optional cap. An exemption under Alaska law reduces taxable value, so a
    cap is in dollars of assessed value, not dollars of tax.
    """)
    return


@app.cell
def _(mo):
    include_rooms = mo.ui.switch(value=False, label="Rooms rented to roommates qualify")
    include_adus = mo.ui.switch(
        value=True, label="Dwellings on a parcel where the owner lives in another unit qualify"
    )
    include_unlisted = mo.ui.switch(
        value=True, label="Registrations with no Airbnb listing qualify (counted in the cost only)"
    )
    owner_rule = mo.ui.dropdown(
        options=[
            "Anyone",
            "Tax bill mailed in Alaska",
            "Tax bill mailed in the Muni",
            "Tax bill mailed in Girdwood",
        ],
        value="Anyone",
        label="Owner residency",
    )
    levies = mo.ui.multiselect(
        options=["GVSA", "Muni areawide"],
        value=["GVSA", "Muni areawide"],
        label="Levies exempted",
    )
    exempt_pct = mo.ui.slider(
        0, 100, step=5, value=100, label="Share of the dwelling's value exempted (%)", show_value=True
    )
    exempt_cap = mo.ui.number(
        start=0, stop=5_000_000, step=25_000, value=0,
        label="Cap on exempted value per dwelling ($, 0 for none)",
    )
    years = mo.ui.slider(1, 20, step=1, value=5, label="Years the exemption lasts", show_value=True)

    mo.hstack(
        [
            mo.vstack([mo.md("**Who qualifies**"), include_rooms, include_adus, include_unlisted, owner_rule]),
            mo.vstack([mo.md("**What it exempts**"), levies, exempt_pct, exempt_cap, years]),
        ],
        widths="equal",
        gap=2,
    )
    return (
        exempt_cap,
        exempt_pct,
        include_adus,
        include_rooms,
        include_unlisted,
        levies,
        owner_rule,
        years,
    )


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    **The long-term alternative.** What the owner would collect renting the
    dwelling to a year-round tenant. The rent defaults are HUD's FY2026 Fair
    Market Rents for the Anchorage metro area (studio and one bedroom are
    averaged). Girdwood rents are likely higher; replace them with local
    figures if you have them. Costs are shares of gross: for short-term,
    cleaning, supplies, the platform's fee and management (30%, the story
    site's default); for long-term, vacancy, management and turnover (10%).
    Property tax is subtracted separately.
    """)
    return


@app.cell
def _(mo):
    rent_inputs = mo.ui.dictionary(
        {
            _k: mo.ui.number(start=0, stop=20_000, step=25, value=_v, label=_k)
            for _k, _v in {
                "Studio or 1 bedroom": 1200,
                "2 bedrooms": 1631,
                "3 bedrooms": 2268,
                "4+ bedrooms": 2736,
                "A room": 900,
            }.items()
        }
    )
    str_cost = mo.ui.slider(0, 60, step=1, value=30, label="Short-term running costs (% of gross)", show_value=True)
    ltr_cost = mo.ui.slider(0, 40, step=1, value=10, label="Long-term running costs (% of rent)", show_value=True)
    mo.hstack(
        [
            mo.vstack([mo.md("**Monthly long-term rent ($)**"), *rent_inputs.values()]),
            mo.vstack([mo.md("**Running costs**"), str_cost, ltr_cost]),
        ],
        widths="equal",
        gap=2,
    )
    return ltr_cost, rent_inputs, str_cost


@app.cell
def _(
    MILLS,
    dwellings,
    exempt_cap,
    exempt_pct,
    include_adus,
    include_rooms,
    include_unlisted,
    levies,
    ltr_cost,
    np,
    owner_rule,
    pd,
    rent_inputs,
    str_cost,
):
    def _rent(bedrooms_list, rooms):
        r = rent_inputs.value
        total = 0.0
        for b in bedrooms_list:
            if b <= 1:
                total += r["Studio or 1 bedroom"]
            elif b == 2:
                total += r["2 bedrooms"]
            elif b == 3:
                total += r["3 bedrooms"]
            else:
                total += r["4+ bedrooms"]
        return total + rooms * r["A room"]

    _owner_ok = {
        "Anyone": lambda m: pd.Series(True, index=m.index),
        "Tax bill mailed in Alaska": lambda m: m.isin(["Girdwood", "Rest of the Muni", "Elsewhere in Alaska"]),
        "Tax bill mailed in the Muni": lambda m: m.isin(["Girdwood", "Rest of the Muni"]),
        "Tax bill mailed in Girdwood": lambda m: m.eq("Girdwood"),
    }[owner_rule.value]

    def _why_not(d):
        reason = pd.Series("", index=d.index)
        reason = reason.mask(d.parcel_type.isna(), "Parcel not found")
        reason = reason.mask((reason == "") & d.owner_lives_in_it, "Owner lives in the rented dwelling")
        reason = reason.mask(
            (reason == "") & (not include_adus.value) & d.owner_occupied,
            "On a parcel where the owner lives",
        )
        reason = reason.mask((reason == "") & (not include_rooms.value) & (d.kind == "Rooms"), "Rooms only")
        reason = reason.mask(
            (reason == "") & (not include_unlisted.value) & (d.kind == "No Airbnb listing"),
            "No Airbnb listing",
        )
        reason = reason.mask((reason == "") & ~_owner_ok(d.owner_mailing), "Owner residency")
        return reason

    def _economics():
        d = dwellings.copy()
        d["why_not"] = _why_not(d)
        d["eligible"] = d.why_not == ""

        all_mills = sum(MILLS.values())
        exempt_mills = sum(MILLS[l] for l in levies.value)
        d["tax_now"] = d.dwelling_value * all_mills / 1000
        exempt_value = d.dwelling_value * exempt_pct.value / 100
        if exempt_cap.value > 0:
            exempt_value = np.minimum(exempt_value, exempt_cap.value)
        d["exempt_value"] = exempt_value
        d["saving"] = exempt_value * exempt_mills / 1000
        d["saving_gvsa"] = exempt_value * MILLS["GVSA"] / 1000 if "GVSA" in levies.value else 0.0
        d["saving_areawide"] = (
            exempt_value * MILLS["Muni areawide"] / 1000 if "Muni areawide" in levies.value else 0.0
        )

        d["rent"] = [_rent(b, r) for b, r in zip(d.bedrooms_list, d.rooms)]
        # A listing the model could not price (no quoted rate) has no estimate.
        has_earnings = (d.kind != "No Airbnb listing") & d.revenue.notna()
        d["has_earnings"] = has_earnings
        d["str_net"] = (d.revenue * (1 - str_cost.value / 100) - d.tax_now).where(has_earnings)
        d["ltr_net"] = (d.rent * 12 * (1 - ltr_cost.value / 100) - d.tax_now).where(has_earnings)
        # What the owner gives up by switching, before any exemption.
        d["gap"] = d.str_net - d.ltr_net
        d["outcome"] = np.select(
            [~has_earnings, d.gap <= 0, d.gap <= d.saving],
            [
                "No earnings estimate",
                "Long-term already pays more",
                "Exemption tips it to long-term",
            ],
            default="Short-term still pays more",
        )
        return d

    econ = _economics()
    eligible = econ[econ.eligible]
    return econ, eligible


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    ## 6. How many would qualify
    """)
    return


@app.cell(hide_code=True)
def _(econ, eligible, listings, mo, pd):
    _listings_in = listings.registration_id.isin(eligible.registration_id).sum()
    _reasons = (
        econ[~econ.eligible]
        .groupby("why_not")
        .agg(registrations=("registration_id", "size"), dwellings=("dwellings", "sum"))
        .sort_values("registrations", ascending=False)
        .reset_index()
        .rename(columns={"why_not": "Left out because"})
    )
    _by_kind = (
        eligible.groupby("kind")
        .agg(registrations=("registration_id", "size"), dwellings=("dwellings", "sum"), parcels=("parcel_id", "nunique"))
        .reset_index()
    )
    _no_reg = (~listings.registration_id.isin(econ.registration_id)).sum()
    mo.vstack(
        [
            mo.md(
                rf"""
                Of **{len(econ)}** active STR registrations on Girdwood parcels,
                **{len(eligible)}** qualify: **{int(eligible.dwellings.sum())} dwellings**
                on **{eligible.parcel_id.nunique()} parcels**, advertised by
                **{_listings_in}** active Airbnb listings.
                Another {_no_reg} active Girdwood listings print a registration
                number that matches no active registration on a Girdwood parcel, so
                they cannot be tied to a parcel and are not counted.
                """
            ),
            mo.hstack(
                [
                    mo.ui.table(_by_kind, selection=None, label="Qualifying, by kind", show_column_summaries=False),
                    mo.ui.table(_reasons, selection=None, label="Not qualifying", show_column_summaries=False),
                ],
                widths="equal",
            ),
        ]
    )
    return


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    ## 7. What each could save, against what it earns
    """)
    return


@app.cell(hide_code=True)
def _(alt, eligible, levies, mo):
    _df = eligible[eligible.has_earnings].copy()
    _df["saving_pct"] = 100 * _df.saving / _df.revenue.where(_df.revenue > 0)
    _hist = (
        alt.Chart(eligible)
        .mark_bar()
        .encode(
            alt.X("saving:Q", bin=alt.Bin(maxbins=30), title="Property tax saved per year ($)"),
            alt.Y("count():Q", title="Registrations"),
        )
        .properties(height=180, width="container", title="Most each could save")
    )
    _pct = (
        alt.Chart(_df.dropna(subset=["saving_pct"]))
        .mark_bar()
        .encode(
            alt.X("saving_pct:Q", bin=alt.Bin(maxbins=30), title="Saving as % of gross short-term earnings"),
            alt.Y("count():Q", title="Registrations"),
        )
        .properties(height=180, width="container", title="Saving against earnings")
    )
    _levies = " and ".join(levies.value) or "no levy"
    mo.vstack(
        [
            mo.md(
                rf"""
                Exempting {_levies}, the median qualifying registration would save
                **\${eligible.saving.median():,.0f}** a year; the largest
                \${eligible.saving.max():,.0f}. Together they would save
                **\${eligible.saving.sum():,.0f}** a year if every one converted.
                Against what they gross from guests, the median saving is
                **{_df.saving_pct.median():.1f}%**.
                """
            ),
            _hist,
            _pct,
        ]
    )
    return


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    ## 8. Would it change the owner's choice?

    For each dwelling with an earnings estimate, the owner compares:

    - **Short-term:** gross earnings less running costs, less property tax.
    - **Long-term:** twelve months' rent less running costs, less property tax,
      plus the exemption.

    The *gap* is what the owner gives up by switching before any exemption.
    The exemption changes the choice only when it is larger than the gap.
    Owners also weigh things the numbers leave out: using the home
    themselves, wear, the risk of a tenant they cannot remove, and selling
    with a tenant in place. So "tips it" is the most the exemption could
    move, not a forecast.
    """)
    return


@app.cell(hide_code=True)
def _(alt, eligible, mo):
    _df = eligible[eligible.has_earnings].copy()
    _order = [
        "Long-term already pays more",
        "Exemption tips it to long-term",
        "Short-term still pays more",
    ]
    _counts = _df.groupby("outcome").dwellings.sum().reindex(_order, fill_value=0)
    _n = _counts.sum()
    # Clip the axes at the 98th percentile so a few very large homes do not flatten the rest.
    _domain = max(_df.str_net.quantile(0.98), (_df.ltr_net + _df.saving).quantile(0.98), 1)
    _scatter = (
        alt.Chart(_df.assign(ltr_with=_df.ltr_net + _df.saving))
        .mark_circle(size=45, opacity=0.8, clip=True)
        .encode(
            alt.X("ltr_with:Q", title="Long-term net with the exemption ($/yr)", scale=alt.Scale(domain=[min(0, _df.ltr_net.min()), _domain])),
            alt.Y("str_net:Q", title="Short-term net ($/yr)", scale=alt.Scale(domain=[min(0, _df.str_net.min()), _domain])),
            alt.Color("outcome:N", sort=_order, title=None, legend=alt.Legend(orient="bottom")),
            tooltip=[
                "registration_id",
                "kind",
                alt.Tooltip("revenue:Q", format="$,.0f", title="Gross STR"),
                alt.Tooltip("str_net:Q", format="$,.0f", title="STR net"),
                alt.Tooltip("ltr_net:Q", format="$,.0f", title="LTR net"),
                alt.Tooltip("saving:Q", format="$,.0f", title="Exemption"),
                alt.Tooltip("gap:Q", format="$,.0f", title="Gap"),
            ],
        )
    )
    _line = (
        alt.Chart({"values": [{"x": 0, "y": 0}, {"x": _domain, "y": _domain}]})
        .mark_line(strokeDash=[4, 4], color="gray")
        .encode(x="x:Q", y="y:Q")
    )
    _gaps = _df[_df.outcome == "Short-term still pays more"]
    _beyond_bill = (_gaps.gap > _gaps.tax_now).sum()
    mo.vstack(
        [
            mo.md(
                rf"""
                Of **{_n}** qualifying dwellings with an earnings estimate:

                - **{_counts.iloc[0]}** ({_counts.iloc[0] / max(_n, 1):.0%}) would already
                  earn more renting long-term. The exemption pays them for what they
                  might do anyway.
                - **{_counts.iloc[1]}** ({_counts.iloc[1] / max(_n, 1):.0%}) earn more
                  short-term, but by less than the exemption.
                - **{_counts.iloc[2]}** ({_counts.iloc[2] / max(_n, 1):.0%}) would still earn
                  more short-term. For **{_beyond_bill}** of those, the gap is larger than
                  the dwelling's *entire* property tax bill, schools included, so no
                  property tax break of any size could close it.

                Dots below the dashed line earn more long-term once exempt. The median
                gap among those still better off short-term is
                **\${_gaps.gap.median() if len(_gaps) else 0:,.0f}** a year, against a median
                exemption of \${_gaps.saving.median() if len(_gaps) else 0:,.0f}.
                """
            ),
            (_scatter + _line).properties(height=380, width="container"),
        ]
    )
    return


@app.cell(hide_code=True)
def _(alt, eligible, mo):
    _df = eligible[eligible.has_earnings & (eligible.gap > 0)].copy()
    _df["mills_needed"] = 1000 * _df.gap / _df.dwelling_value.where(_df.dwelling_value > 0)
    _chart = (
        alt.Chart(_df.dropna(subset=["mills_needed"]).assign(mills=lambda d: d.mills_needed.clip(upper=100)))
        .mark_bar()
        .encode(
            alt.X("mills:Q", bin=alt.Bin(step=2), title="Mills of exemption needed to close the gap (capped at 100)"),
            alt.Y("count():Q", title="Registrations"),
        )
        .properties(height=180, width="container")
    )
    _rule = alt.Chart({"values": [{"m": 5.76}, {"m": 12.08}]}).mark_rule(color="red").encode(x="m:Q")
    mo.vstack(
        [
            mo.md(
                rf"""
                The same comparison from the other side: how large an exemption, in
                mills on the dwelling's value, each owner would need. The red lines
                are 5.76 mills (GVSA and areawide, everything a local exemption could
                reach) and 12.08 (the whole bill). The median owner who earns more
                short-term would need **{_df.mills_needed.median():.0f} mills**.
                """
            ),
            _chart + _rule,
        ]
    )
    return


@app.cell(hide_code=True)
def _(eligible, ltr_cost, mo, pd, str_cost):
    _df = eligible[eligible.has_earnings]
    _rows = []
    for _e in [0.5, 0.75, 1.0, 1.25]:
        _row = {"Short-term earnings": f"{_e:.0%} of the model's"}
        for _r in [1.0, 1.25, 1.5, 2.0]:
            _gap = (
                _df.revenue * _e * (1 - str_cost.value / 100)
                - _df.rent * _r * 12 * (1 - ltr_cost.value / 100)
            )
            _without = _df.dwellings[_gap <= 0].sum() / _df.dwellings.sum()
            _with = _df.dwellings[_gap <= _df.saving].sum() / _df.dwellings.sum()
            _row[f"Rent ×{_r:g}"] = f"{_with:.0%} ({_without:.0%})"
        _rows.append(_row)
    mo.vstack(
        [
            mo.md(
                """
                **How much the answer depends on earnings and rent.** Each cell is
                the share of qualifying dwellings that would earn more long-term with
                the exemption, and in brackets without it, when short-term earnings
                and long-term rents are scaled from the settings above. Where the
                two figures are close, the exemption is not what decides.
                """
            ),
            mo.ui.table(pd.DataFrame(_rows), selection=None, show_column_summaries=False),
        ]
    )
    return


@app.cell(hide_code=True)
def _(MUNI_TAXABLE_VALUE, mo):
    mo.md(rf"""
    ## 9. What it costs Girdwood and the Muni

    An exemption does not change how much the GVSA needs to raise; it moves
    the levy onto everyone else. If the Board holds its budget, the mill rate
    rises to collect the same dollars from a smaller taxable base. The GVSA
    rate cannot exceed 6.00 mills, so past that point the budget must shrink
    instead. The areawide levies are spread over the whole Muni's
    \${MUNI_TAXABLE_VALUE / 1e9:,.0f} billion of taxable value, so the same dollars there move the rate
    much less.

    Two scenarios bound the cost:

    - **Every qualifying dwelling converts:** the most the exemption could cost.
    - **Only owners for whom it pays:** dwellings whose long-term net with the
      exemption beats short-term, including those that already would. Owners
      of registrations without an Airbnb listing are left out here.

    A converted dwelling also stops paying room tax (12% of what guests pay,
    AMC 12.20), which goes to the Muni and Visit Anchorage, not the GVSA.
    """)
    return


@app.cell
def _(
    GVSA_CAP_MILLS,
    MILLS,
    MUNI_TAXABLE_VALUE,
    eligible,
    gvsa_levy,
    gvsa_taxable_value,
    parcels_taxed,
    pd,
    years,
):
    ROOM_TAX_RATE = 0.12
    _homes = parcels_taxed[
        parcels_taxed.owner_occupied & (parcels_taxed.land_use == "Residential 1 Family")
    ]
    median_home_taxable = _homes.taxable_value.median()

    def scenario(name, d):
        gvsa_exempt = d.saving_gvsa.sum() / MILLS["GVSA"] * 1000 if d.saving_gvsa.sum() else 0.0
        areawide_exempt = (
            d.saving_areawide.sum() / MILLS["Muni areawide"] * 1000 if d.saving_areawide.sum() else 0.0
        )
        new_gvsa_mills = gvsa_levy / (gvsa_taxable_value - gvsa_exempt) * 1000
        new_areawide_mills = MILLS["Muni areawide"] * MUNI_TAXABLE_VALUE / (MUNI_TAXABLE_VALUE - areawide_exempt)
        flipped = d[d.outcome == "Exemption tips it to long-term"].dwellings.sum()
        annual = d.saving.sum()
        return {
            "Scenario": name,
            "Dwellings converting": int(d.dwellings.sum()),
            "Of which the exemption tipped": int(flipped),
            "Exempted taxable value ($M)": round(gvsa_exempt / 1e6, 1),
            "Exemptions per year ($)": round(annual),
            "Exemptions over the term ($)": round(annual * years.value),
            "GVSA mills": round(new_gvsa_mills, 3),
            "Over the 6.00 cap": new_gvsa_mills > GVSA_CAP_MILLS,
            "Added GVSA tax per $100k ($/yr)": round((new_gvsa_mills - MILLS["GVSA"]) * 100, 2),
            "Added to median home bill ($/yr)": round(
                (new_gvsa_mills - MILLS["GVSA"]) * median_home_taxable / 1000
                + (new_areawide_mills - MILLS["Muni areawide"]) * median_home_taxable / 1000,
                2,
            ),
            "Added areawide tax per $100k ($/yr)": round((new_areawide_mills - MILLS["Muni areawide"]) * 100, 4),
            "Room tax no longer collected ($/yr)": round(d.revenue.fillna(0).sum() * ROOM_TAX_RATE),
            "Exemption per tipped dwelling ($/yr)": round(annual / flipped) if flipped else None,
        }

    _rational = eligible[
        eligible.outcome.isin(["Long-term already pays more", "Exemption tips it to long-term"])
    ]
    cost = pd.DataFrame(
        [
            scenario("Every qualifying dwelling converts", eligible),
            scenario("Only owners for whom it pays", _rational),
        ]
    )
    return cost, median_home_taxable


@app.cell(hide_code=True)
def _(cost, median_home_taxable, mo):
    _max, _rat = cost.iloc[0], cost.iloc[1]

    def _fmt(v):
        if isinstance(v, bool) or v is None:
            return str(v)
        if isinstance(v, float) and abs(v) < 10:
            return f"{v:.3g}"
        return f"{v:,.0f}"
    mo.vstack(
        [
            mo.md(
                rf"""
                If every qualifying dwelling converted, the GVSA rate would go from
                5.34 to **{_max['GVSA mills']:.2f} mills**{", **over the 6.00 cap**" if _max['Over the 6.00 cap'] else ""}: **\${_max['Added GVSA tax per $100k ($/yr)']:,.2f}** more a
                year per \$100,000 of taxable value, or **\${_max['Added to median home bill ($/yr)']:,.0f}**
                on the median owner-occupied home (taxable on \${median_home_taxable:,.0f}).

                If only the owners for whom it pays converted, the rate would be
                **{_rat['GVSA mills']:.2f} mills**, \${_rat['Added to median home bill ($/yr)']:,.0f}
                a year on the median home. Of the \${_rat['Exemptions per year ($)']:,.0f} a year
                in exemptions, only the dwellings the exemption tipped are new long-term
                rentals, so each costs **\${(_rat['Exemption per tipped dwelling ($/yr)'] or 0):,.0f}** a year.

                Converting every qualifying dwelling would also end about
                **\${_max['Room tax no longer collected ($/yr)']:,.0f}** a year of room tax.
                """
            ),
            mo.ui.table(
                cost.set_index("Scenario").T.map(_fmt).reset_index(names=""),
                selection=None,
                page_size=20,
                show_column_summaries=False,
            ),
        ]
    )
    return


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    ## 10. Who would receive it

    Where the qualifying parcels' owners have their tax bills mailed, and
    whether the owner of record is a person, a trust or a company. Dollars
    are the most each group could save per year.
    """)
    return


@app.cell(hide_code=True)
def _(eligible, mo):
    _t = (
        eligible.groupby(["owner_mailing", "owner_kind"])
        .agg(dwellings=("dwellings", "sum"), saving=("saving", "sum"))
        .reset_index()
        .sort_values("saving", ascending=False)
    )
    _t["share_of_saving"] = (_t.saving / _t.saving.sum()).map("{:.0%}".format)
    _t["saving"] = _t.saving.map("${:,.0f}".format)
    mo.ui.table(_t.reset_index(drop=True), selection=None, page_size=20, show_column_summaries=False)
    return


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    ## 11. Questions the numbers do not answer

    **Can the Muni do this?** Alaska's 2026 HB 13 (enacted without the
    governor's signature as ch. 25 SLA 2026, effective 20 September 2026)
    adds optional exemptions to AS 29.45.050, among them one for a dwelling
    converted from short-term to long-term rental, defined as one offered
    for 31 days or more. This notebook relies on summaries of the bill; read
    the enrolled text before drafting. A municipality must adopt the
    exemption by ordinance. Whether it can apply to one service area's levy
    alone (GVSA only) or must apply to every Muni levy on the property is a
    question for the Municipal Attorney.

    **Long-term for whom?** A 31-day minimum lets a dwelling qualify by renting
    to traveling nurses, seasonal contractors or ski-season crews by the
    month. If the goal is year-round residents, the ordinance could require
    a lease of six or twelve months and proof the tenant lives there: the
    tenant's voter registration, PFD address or driver's license.

    **Gaming.** An owner already renting long-term gets nothing, which is
    unfair to them and rewards registering as an STR first. A cutoff (an STR
    registration issued before the ordinance's introduction) prevents it.
    Owners who would switch anyway, the first group in section 8, collect the
    exemption without changing anything.

    **Verification and clawback.** Who checks each year that the tenant is
    still there, and does a dwelling that returns to short-term pay back the
    exempted tax? Property Appraisal administers exemptions by application
    due each spring; a lease and the tenant's proof of residence fit that
    process.

    **Second homes.** Many Girdwood dwellings sit empty most of the year
    without being rented at all (parcels with no homeowner exemption and no
    STR registration). An STR-conversion exemption does not reach them.

    **Paying directly.** Programs that pay owners to rent to locals, such as
    Truckee's Lease to Locals or Vail's InDEED deed restrictions, choose the
    amount instead of tying it to the home's value, can require local
    tenants, and are funded openly in a budget rather than by raising other
    owners' rates. The cost per tipped dwelling in section 9 is the number
    to compare with what those programs pay.

    **What would sharpen this.** A full year of calendars (from September
    2027); Girdwood's room tax by month, to set the seasonal share; Girdwood
    rents by size; and the Muni's registration answers on whether each STR
    was a long-term rental before.
    """)
    return


@app.cell
def _(cost, earnings_model, eligible, mo):
    _n = eligible[eligible.has_earnings]
    _tip = _n[_n.outcome == "Exemption tips it to long-term"].dwellings.sum()
    _already = _n[_n.outcome == "Long-term already pays more"].dwellings.sum()
    _total = _n.dwellings.sum()
    headline = mo.callout(
        mo.md(
            rf"""
            **At the settings below** (earnings model: *{earnings_model.name}*):
            **{int(eligible.dwellings.sum())}** STR dwellings on
            **{eligible.parcel_id.nunique()}** Girdwood parcels qualify. The median could
            save **\${eligible.saving.median():,.0f}** a year, about
            **{(eligible.saving / eligible.revenue.where(eligible.revenue > 0)).median():.0%}**
            of what it grosses from guests. Of {_total} with an earnings estimate, the
            exemption would tip **{_tip}** to long-term; **{_already}** already earn
            more long-term. If every qualifying dwelling converted, the GVSA rate would
            rise from 5.34 to **{cost.iloc[0]['GVSA mills']:.2f}** mills.
            """
        ),
        kind="info",
    )
    return (headline,)


if __name__ == "__main__":
    app.run()
