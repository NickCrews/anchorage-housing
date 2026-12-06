# /// script
# requires-python = ">=3.11"
# dependencies = ["marimo", "numpy", "pandas", "altair"]
# ///

import marimo

__generated_with = "0.26.0"
app = marimo.App(width="full", app_title="Girdwood STR-to-long-term tax break")


@app.cell(hide_code=True)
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
    # Would a property tax break turn Girdwood's short-term rentals into homes for locals?

    Suppose the Muni stopped charging property tax on a short-term rental for
    as long as its owner rents it to a long-term tenant instead. How many
    rentals would qualify, how much would each owner save, would that be
    enough to change their minds, and what would it cost everyone else in
    the Girdwood Valley Service Area (GVSA)?

    **Change the assumptions in the panel on the left** and every number
    below updates. How the numbers are made, and what they can't tell you,
    is at the bottom of the page.
    """)
    return


@app.cell(hide_code=True)
def _(
    earnings_model,
    exempt_cap,
    exempt_pct,
    include_adus,
    include_rooms,
    include_unlisted,
    levies,
    ltr_cost,
    mo,
    model_params,
    model_picker,
    owner_rule,
    rent_inputs,
    str_cost,
    years,
):
    mo.sidebar(
        [
            mo.md("### Assumptions"),
            mo.md("**What a short-term rental earns**"),
            model_picker,
            mo.md(f"<small>{earnings_model.short}</small>"),
            *model_params.values(),
            mo.md("---\n**The tax break**"),
            levies,
            exempt_pct,
            exempt_cap,
            years,
            mo.md("---\n**Who qualifies**"),
            include_adus,
            include_rooms,
            include_unlisted,
            owner_rule,
            mo.md("---\n**Long-term rent, per month**"),
            *rent_inputs.values(),
            mo.md("---\n**Running costs**"),
            str_cost,
            ltr_cost,
        ],
        width="22rem",
    )
    return


@app.cell(hide_code=True)
def _(cost, eligible, mo):
    _known = eligible[eligible.has_earnings]
    _counts = _known.groupby("outcome").dwellings.sum()
    _switch = int(_counts.get("The break makes long-term pay more", 0))
    _already = int(_counts.get("Already better off long-term", 0))
    _total = int(_known.dwellings.sum())
    _pct = (eligible.saving / eligible.revenue.where(eligible.revenue > 0)).median()
    _max = cost.iloc[0]

    mo.vstack(
        [
            mo.hstack(
                [
                    mo.stat(
                        f"{int(eligible.dwellings.sum())}",
                        label="Rentals that qualify",
                        caption=f"on {eligible.parcel_id.nunique()} Girdwood parcels",
                        bordered=True,
                    ),
                    mo.stat(
                        f"${eligible.saving.median():,.0f}",
                        label="Typical yearly tax saving",
                        caption=f"about {_pct:.0%} of what the rental earns",
                        bordered=True,
                    ),
                    mo.stat(
                        f"{_switch} of {_total}",
                        label="Owners the break would win over",
                        caption=f"{_already} already earn more long-term",
                        bordered=True,
                    ),
                    mo.stat(
                        f"+${_max['Added to median home bill ($/yr)']:,.0f}",
                        label="On a typical Girdwood home's bill",
                        caption=f"if every one switched; GVSA rate to {_max['GVSA mills']:.2f} mills",
                        bordered=True,
                    ),
                ],
                wrap=True,
                gap=1,
            ),
            mo.md(verdict),
        ]
    )
    return


@app.cell(hide_code=True)
def _(cost, eligible):
    def _verdict():
        k = eligible[eligible.has_earnings]
        if not len(k):
            return "No qualifying rental has an earnings estimate under these settings."
        n = k.dwellings.sum()
        share = lambda o: k[k.outcome == o].dwellings.sum() / n
        switch, already = (
            share("The break makes long-term pay more"),
            share("Already better off long-term"),
        )
        still = k[k.outcome == "Short-term still pays more"]
        beyond = (still.gap > still.tax_now).sum() / n
        lines = []
        if switch < 0.1:
            lines.append(
                f"**Under these assumptions the break would change few owners' minds: "
                f"{switch:.0%} of qualifying rentals.**"
            )
        else:
            lines.append(
                f"**Under these assumptions the break would win over {switch:.0%} "
                f"of qualifying rentals.**"
            )
        if beyond > 0.25:
            lines.append(
                f"For {beyond:.0%}, short-term renting earns more than long-term by more "
                f"than the owner's *entire* property tax bill, so no property tax break "
                f"could close the difference."
            )
        if already > 0.1:
            lines.append(
                f"{already:.0%} would already earn more renting long-term; the break "
                f"would pay those owners for something they might do anyway."
            )
        if cost.iloc[0]["Over the 6.00 cap"]:
            lines.append(
                "If every qualifying rental switched, the GVSA would need a mill rate "
                "above its 6.00 cap to keep its budget, so services would be cut instead."
            )
        return " ".join(lines)

    verdict = _verdict()
    return (verdict,)


@app.cell(hide_code=True)
def _(choice_tab, cost_tab, qualify_tab, savings_tab, sensitivity_tab, who_tab, mo):
    mo.ui.tabs(
        {
            "Would owners switch?": choice_tab,
            "Savings vs. earnings": savings_tab,
            "Cost to other taxpayers": cost_tab,
            "If earnings or rents differ": sensitivity_tab,
            "Who gets the break": who_tab,
            "Who qualifies": qualify_tab,
        }
    )
    return


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    ## Questions for the committee

    **Can the Muni do this?** A 2026 state law (HB 13, chapter 25 SLA 2026,
    in effect since 20 September 2026) lets a municipality, by ordinance,
    exempt a home converted from short-term to long-term rental. We have read
    only summaries of the law, so its exact terms need checking. Whether a
    break can cover only the GVSA's share of the bill is a question for the
    Municipal Attorney.

    **Long-term for whom?** The state law counts 31 days or more as long-term,
    which a month-to-month rental to traveling workers or a ski-season crew
    would meet. To house year-round residents, the ordinance could require a
    six- or twelve-month lease and proof the tenant lives in Girdwood: their
    voter registration, PFD address or driver's license.

    **Fairness and gaming.** Owners already renting long-term would get
    nothing, and anyone could register as a short-term rental first to qualify.
    A cutoff date (a registration issued before the ordinance was introduced)
    prevents that.

    **Checking up.** Who confirms each year that the tenant is still there,
    and does an owner who goes back to short-term renting repay the tax?

    **Empty second homes.** Many Girdwood homes sit empty most of the year
    without being rented at all. This break would not reach them.

    **Paying owners directly.** Programs such as Truckee's Lease to Locals
    and Vail's InDEED pay owners a set amount to rent to locals or to
    deed-restrict a home. They can target the payment, require local
    tenants, and are paid from a budget rather than by raising other owners'
    rates. Compare their cost with the "cost per rental won over" under
    *Cost to other taxpayers*.
    """)
    return


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    ## Data, methods and limitations

    **Where the numbers come from.** Every Airbnb listing in Girdwood and its
    calendar of open and booked nights, read daily since 24 September 2026;
    the Muni's short-term rental registrations, which tie each listing to a
    parcel; and the Muni's property records for every Girdwood parcel. Tax
    rates are the Assembly's 2026 levy (AO 2026-43).

    **The biggest uncertainty is what a rental earns in a year.** We have
    about ten weeks of Girdwood's slowest season plus bookings already made
    for the coming year. The panel offers several ways to turn that into a
    year's earnings; their answers differ a lot, so try them all. A full year
    of calendars (from September 2027) and Girdwood's room tax by month would
    narrow it.

    **Other limits.** Rents default to HUD's fair market rents for the
    Anchorage area, likely lower than Girdwood's; enter local rents if you
    have them. Owners weigh more than money: using the home themselves,
    wear, and the risk of a tenant they can't remove. So "would win over" is
    the most the break could do, not a forecast. 20 Girdwood listings show a
    registration number that matches no Girdwood parcel and are left out.

    The details are below for anyone who wants to check the work.
    """)
    return


@app.cell(hide_code=True)
def _(details, mo):
    mo.accordion(details, multiple=True)
    return


@app.cell(hide_code=True)
def _(MILLS, MUNI_TAXABLE_VALUE, data_downloads, gvsa_levy, gvsa_taxable_value, median_home_taxable, mo):
    details = {
        "Property tax: rates, taxable value and the GVSA levy": mo.md(
            rf"""
            | Levy | 2026 mills | Can a break reach it? |
            | --- | --- | --- |
            | Girdwood Valley Service Area | {MILLS['GVSA']} | Yes. Capped at 6.00 mills (AMC 27.30.020) |
            | Muni areawide: general 0.36, EMS 0.02, APD IT 0.04 | {MILLS['Muni areawide']} | Yes |
            | Anchorage School District | {MILLS['School']} | Not modeled |

            A mill is \$1 per \$1,000 of taxable value. Taxable value is each
            parcel's appraised value less its exemptions: all of it for
            government, nonprofit and common land; 40% up to \$75,000 for an
            owner's primary residence (AMC 12.15.015); the first \$150,000 for a
            senior or disabled veteran (AS 29.45.030).

            That gives Girdwood **\${gvsa_taxable_value / 1e9:,.2f} billion** of
            taxable value and a GVSA levy of **\${gvsa_levy / 1e6:,.2f} million**,
            within a few percent of the \$5.4 to \$5.7 million in the 2026 budget
            documents. The "typical home" is the median owner-occupied
            single-family home, taxable on \${median_home_taxable:,.0f}.

            A break doesn't change what the GVSA needs to raise, so the cost falls
            on everyone else: the rate rises to collect the same dollars from a
            smaller base. Areawide levies are spread over the whole Muni's
            \${MUNI_TAXABLE_VALUE / 1e9:,.0f} billion, so they barely move.
            Switching also ends the rental's room tax (12%, AMC 12.20), which
            goes to the Muni and Visit Anchorage, not the GVSA.
            """
        ),
        "What a rental earns: the calendar estimate and the earnings models": mo.md(
            r"""
            Airbnb shows, for each night, whether a listing is open, and a price
            for open stays. A closed stretch longer than 14 nights is treated as
            the owner's own use or a closed season; shorter stretches as
            bookings. Each booked night earns the nightly price Airbnb quoted for
            that month, before cleaning fees and taxes. This is the same estimate
            the project's [story site](https://nickcrews.github.io/anchorage-housing/)
            uses. Observed occupancy was 17 to 21% in October and November.

            Each earnings model turns this into one figure per listing: its
            gross earnings from guests in a typical year.

            - **Nightly price × share of nights booked.** The same occupancy for
              every listing. The default 40% is an assumption above the
              off-season's 17 to 21%. Quoted prices are for nights still open,
              often discounted, so they lean low.
            - **Earnings so far, scaled to a year.** Late September to early
              December is 20% of the year's nights but Girdwood's slowest weeks,
              so it is set as 12% of a year's earnings. Room tax by month would
              settle that share.
            - **Bookings already made.** Only the next 12 months' bookings so far:
              the least a listing will earn.
            - **A set amount per bedroom.** For figures from a market report or a
              host survey.

            **Adding a model** (for developers): write
            `estimate(data, **params) -> DataFrame[listing_id, revenue]` and
            `params(data) -> dict` of marimo UI elements, wrap them in
            `EarningsModel(name, short, params, estimate)` in a new cell, and add
            it to `EARNINGS_MODELS`. Nothing else changes.
            """
        ),
        "From listings to rentals (dwellings)": mo.md(
            r"""
            A break would be granted per home: a house, condo, apartment or
            accessory unit. Each short-term rental registration stands for the
            homes it covers. A registration advertised by several whole-home
            listings is one home per listing, unless one listing has at least as
            many bedrooms as the rest together: that one rents them all at once
            and is dropped, since its bookings already show on the others'
            calendars. A registration with only room listings is one set of
            rooms. A registration with no Airbnb listing may be on Vrbo, rented
            direct, or lapsed: it counts toward the cost if every rental
            switches, but has no earnings estimate.

            A home's value is its parcel's appraised value split evenly among the
            parcel's living units. That treats an accessory unit as worth as much
            as the main house, which overstates what an ADU would save. A
            registration on an owner-occupied parcel with no spare unit is the
            owner's own home and never qualifies. The owner-residency rule uses
            where the owner's tax bill is mailed, the only residency the data
            shows; none of the Muni's tax exemptions use voter registration.
            """
        ),
        "Long-term rent and running costs": mo.md(
            r"""
            Default rents are HUD's FY2026 Fair Market Rents for the Anchorage
            metro area (studio and one bedroom averaged); a room defaults to
            \$900. Short-term running costs (cleaning, supplies, platform fee,
            management) default to 30% of earnings, the story site's figure;
            long-term (vacancy, management, turnover) to 10% of rent. Property tax
            is subtracted from both. The break is worth having only if it is
            larger than how much more short-term renting pays.
            """
        ),
        "Download the data": data_downloads,
    }
    return (details,)


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    ---
    *The cells below compute everything above.*
    """)
    return


@app.cell(hide_code=True)
def _(io, mo, pd, sys):
    # On molab or in the browser the CSVs are read from main on GitHub; run
    # locally, from public/ beside the notebook. extract.sql writes them.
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


@app.cell(hide_code=True)
def _(listing_months, listings, meta, mo, parcels, registrations):
    def _download(df, name):
        return mo.download(
            data=df.to_csv(index=False).encode(),
            filename=name,
            mimetype="text/csv",
            label=f"{name} ({len(df):,} rows)",
        )

    data_downloads = mo.vstack(
        [
            mo.md(
                f"""
                Read {meta.first_scrape_date:%-d %B %Y} to {meta.latest_scrape_date:%-d %B %Y}
                from the project's published database by
                [`extract.sql`](https://github.com/NickCrews/anchorage-housing/blob/main/docs/research/str-ltr-tax-incentive/extract.sql).
                "Girdwood" is every parcel in a Girdwood zoning district, close to the
                GVSA boundary. No owner names or street addresses are included.
                """
            ),
            mo.hstack(
                [
                    _download(parcels, "parcels.csv"),
                    _download(registrations, "registrations.csv"),
                    _download(listings, "listings.csv"),
                    _download(listing_months, "listing_months.csv"),
                ],
                justify="start",
                wrap=True,
            ),
        ]
    )
    return (data_downloads,)


@app.cell(hide_code=True)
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
    median_home_taxable = parcels_taxed[
        parcels_taxed.owner_occupied & (parcels_taxed.land_use == "Residential 1 Family")
    ].taxable_value.median()
    return (
        GVSA_CAP_MILLS,
        MILLS,
        MUNI_TAXABLE_VALUE,
        gvsa_levy,
        gvsa_taxable_value,
        median_home_taxable,
        parcels_taxed,
    )


@app.cell(hide_code=True)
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

        `short` is a one-line description for the assumptions panel.
        `params(data)` returns the model's controls as a dict of marimo UI
        elements; `estimate(data, **values)` gets their values and returns a
        DataFrame with one row per listing: `listing_id` and `revenue` (dollars
        per year).
        """

        name: str
        short: str
        params: Callable[[EarningsData], dict]
        estimate: Callable[..., pd.DataFrame]

    earnings_data = EarningsData(
        listings=listings,
        listing_months=listing_months,
        first_scrape_date=meta.first_scrape_date,
        latest_scrape_date=meta.latest_scrape_date,
    )
    return EarningsModel, earnings_data


@app.cell(hide_code=True)
def _(EarningsModel, mo, pd):
    def _params(data):
        return {
            "occupancy": mo.ui.slider(
                10, 80, step=1, value=40, label="Share of nights booked (%)", show_value=True
            ),
        }

    def _estimate(data, occupancy):
        m = data.listing_months
        rate = m.groupby("listing_id").nightly_rate.median()
        return pd.DataFrame(
            {"listing_id": rate.index, "revenue": rate.values * 365 * occupancy / 100}
        )

    rate_times_occupancy = EarningsModel(
        name="Nightly price × share of nights booked",
        short=(
            "Each listing's typical nightly price times the share of the year's "
            "nights it is booked. Off-season occupancy was 17–21%."
        ),
        params=_params,
        estimate=_estimate,
    )
    return (rate_times_occupancy,)


@app.cell(hide_code=True)
def _(EarningsModel, mo, pd):
    def _params(data):
        return {
            "season_share": mo.ui.slider(
                5, 40, step=1, value=12,
                label="Those weeks' share of a year's earnings (%)",
                show_value=True,
            ),
        }

    def _estimate(data, season_share):
        m = data.listing_months
        booked = m.booked_observed + m.booked_inferred
        # A month that is partly past: keep the past share of its booked nights.
        past = booked * (m.past_nights / m.nights.where(m.nights > 0))
        rev = (past * m.nightly_rate).groupby(m.listing_id).sum()
        return pd.DataFrame(
            {"listing_id": rev.index, "revenue": rev.values / (season_share / 100)}
        )

    calendar_scaled = EarningsModel(
        name="Earnings so far, scaled to a year",
        short=(
            "What each listing earned from late September to early December, "
            "scaled up. Those are Girdwood's slowest weeks."
        ),
        params=_params,
        estimate=_estimate,
    )
    return (calendar_scaled,)


@app.cell(hide_code=True)
def _(EarningsModel, pd):
    def _params(data):
        return {}

    def _estimate(data):
        m = data.listing_months
        start = data.latest_scrape_date
        future = m[
            (m.month >= start - pd.offsets.MonthBegin(1))
            & (m.month < start + pd.DateOffset(years=1))
        ]
        booked = future.booked_observed + future.booked_inferred
        # The current month is partly past: keep only its future share.
        booked = booked * (
            (future.nights - future.past_nights) / future.nights.where(future.nights > 0)
        )
        rev = (booked * future.nightly_rate).groupby(future.listing_id).sum()
        out = pd.DataFrame({"listing_id": m.listing_id.unique()})
        out["revenue"] = out.listing_id.map(rev).fillna(0)
        return out

    booked_ahead = EarningsModel(
        name="Bookings already made (the least it will earn)",
        short=(
            "Only the next 12 months' bookings made so far. More will come, so "
            "this is a floor, not an estimate."
        ),
        params=_params,
        estimate=_estimate,
    )
    return (booked_ahead,)


@app.cell(hide_code=True)
def _(EarningsModel, mo, pd):
    def _params(data):
        return {
            "per_bedroom": mo.ui.number(
                start=0, stop=200_000, step=1000, value=15_000,
                label="Per bedroom per year ($)",
            ),
            "studio": mo.ui.number(
                start=0, stop=200_000, step=1000, value=20_000,
                label="A studio per year ($)",
            ),
        }

    def _estimate(data, per_bedroom, studio):
        l = data.listings
        rev = l.bedrooms.fillna(1).map(lambda b: studio if b == 0 else b * per_bedroom)
        return pd.DataFrame({"listing_id": l.listing_id, "revenue": rev.values})

    per_bedroom = EarningsModel(
        name="A set amount per bedroom",
        short=(
            "Every listing earns the same per bedroom. Enter figures from a market "
            "report or host survey; the defaults are placeholders."
        ),
        params=_params,
        estimate=_estimate,
    )
    return (per_bedroom,)


@app.cell(hide_code=True)
def _(booked_ahead, calendar_scaled, mo, per_bedroom, rate_times_occupancy):
    EARNINGS_MODELS = {
        m.name: m
        for m in [rate_times_occupancy, calendar_scaled, booked_ahead, per_bedroom]
    }
    model_picker = mo.ui.dropdown(
        options=list(EARNINGS_MODELS), value=rate_times_occupancy.name, full_width=True
    )
    return EARNINGS_MODELS, model_picker


@app.cell(hide_code=True)
def _(EARNINGS_MODELS, earnings_data, mo, model_picker):
    earnings_model = EARNINGS_MODELS[model_picker.value]
    model_params = mo.ui.dictionary(earnings_model.params(earnings_data))
    return earnings_model, model_params


@app.cell(hide_code=True)
def _(earnings_data, earnings_model, model_params):
    listing_revenue = earnings_model.estimate(earnings_data, **model_params.value)
    return (listing_revenue,)


@app.cell(hide_code=True)
def _(mo):
    levies = mo.ui.multiselect(
        options=["GVSA", "Muni areawide"],
        value=["GVSA", "Muni areawide"],
        label="Taxes waived",
    )
    exempt_pct = mo.ui.slider(
        0, 100, step=5, value=100, label="Share of the home's value exempt (%)", show_value=True
    )
    exempt_cap = mo.ui.number(
        start=0, stop=5_000_000, step=25_000, value=0,
        label="Cap on exempt value per home ($, 0 = none)",
    )
    years = mo.ui.slider(1, 20, step=1, value=5, label="Years it lasts", show_value=True)

    include_adus = mo.ui.switch(
        value=True, label="ADUs and apartments where the owner lives on the property"
    )
    include_rooms = mo.ui.switch(value=False, label="Rooms rented to a roommate")
    include_unlisted = mo.ui.switch(
        value=True, label="Registered rentals with no Airbnb listing (cost only)"
    )
    owner_rule = mo.ui.dropdown(
        options=[
            "Anyone",
            "Tax bill mailed in Alaska",
            "Tax bill mailed in the Muni",
            "Tax bill mailed in Girdwood",
        ],
        value="Anyone",
        label="Owner must live",
    )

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
    str_cost = mo.ui.slider(
        0, 60, step=1, value=30, label="Short-term (% of earnings)", show_value=True
    )
    ltr_cost = mo.ui.slider(0, 40, step=1, value=10, label="Long-term (% of rent)", show_value=True)
    return (
        exempt_cap,
        exempt_pct,
        include_adus,
        include_rooms,
        include_unlisted,
        levies,
        ltr_cost,
        owner_rule,
        rent_inputs,
        str_cost,
        years,
    )


@app.cell(hide_code=True)
def _(listing_revenue, listings, np, parcels_taxed, pd, registrations):
    def _dwellings():
        """One row per STR registration: the dwellings it covers and what they earn."""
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
                        "kind": "Whole home",
                        "dwellings": len(kept),
                        "bedrooms_list": list(kept.bedrooms.fillna(1).astype(int)),
                        "rooms": 0,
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
                        "revenue": grp.revenue.sum(min_count=1),
                    }
                )
        d = registrations.merge(pd.DataFrame(rows), on="registration_id", how="left")
        d["kind"] = d.kind.fillna("No Airbnb listing")
        d["dwellings"] = d.dwellings.fillna(1).astype(int)
        d["rooms"] = d.rooms.fillna(0).astype(int)
        d["bedrooms_list"] = d.bedrooms_list.apply(lambda x: x if isinstance(x, list) else [])

        d = d.merge(parcels_taxed, on="parcel_id", how="left")
        # Dwellings the parcel holds: its living units, or more if more are registered.
        registered = d.groupby("parcel_id").dwellings.transform("sum")
        units = np.maximum(d.living_units.fillna(1), registered).clip(lower=1)
        share = d.dwellings / units
        # An owner-occupied parcel's homeowner exemption belongs to the owner's
        # own dwelling, so a rented dwelling's share is of the appraised value.
        d["dwelling_value"] = np.where(
            d.owner_occupied,
            d.appraised_value * share,
            np.minimum(d.appraised_value * share, d.taxable_value),
        )
        # The owner lives in the rented dwelling when the parcel has no unit to spare.
        d["owner_lives_in_it"] = d.owner_occupied & (registered >= units)
        return d

    dwellings = _dwellings()
    return (dwellings,)


@app.cell(hide_code=True)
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
    OUTCOMES = [
        "Already better off long-term",
        "The break makes long-term pay more",
        "Short-term still pays more",
    ]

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
        reason = reason.mask((reason == "") & d.owner_lives_in_it, "It is the owner's own home")
        reason = reason.mask(
            (reason == "") & (not include_adus.value) & d.owner_occupied,
            "Owner lives on the property",
        )
        reason = reason.mask((reason == "") & (not include_rooms.value) & (d.kind == "Rooms"), "Rooms only")
        reason = reason.mask(
            (reason == "") & (not include_unlisted.value) & (d.kind == "No Airbnb listing"),
            "No Airbnb listing",
        )
        reason = reason.mask((reason == "") & ~_owner_ok(d.owner_mailing), "Owner lives elsewhere")
        return reason

    def _economics():
        d = dwellings.copy()
        d["why_not"] = _why_not(d)
        d["eligible"] = d.why_not == ""

        exempt_mills = sum(MILLS[l] for l in levies.value)
        d["tax_now"] = d.dwelling_value * sum(MILLS.values()) / 1000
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
        # How much more short-term pays than long-term, before any break.
        d["gap"] = d.str_net - d.ltr_net
        d["outcome"] = np.select(
            [~has_earnings, d.gap <= 0, d.gap <= d.saving],
            ["No earnings estimate", *OUTCOMES[:2]],
            default=OUTCOMES[2],
        )
        return d

    econ = _economics()
    eligible = econ[econ.eligible]
    return OUTCOMES, econ, eligible


@app.cell(hide_code=True)
def _(
    GVSA_CAP_MILLS,
    MILLS,
    MUNI_TAXABLE_VALUE,
    eligible,
    gvsa_levy,
    gvsa_taxable_value,
    median_home_taxable,
    pd,
    years,
):
    ROOM_TAX_RATE = 0.12

    def _scenario(name, d):
        gvsa_exempt = d.saving_gvsa.sum() / MILLS["GVSA"] * 1000
        areawide_exempt = d.saving_areawide.sum() / MILLS["Muni areawide"] * 1000
        new_gvsa = gvsa_levy / (gvsa_taxable_value - gvsa_exempt) * 1000
        new_areawide = (
            MILLS["Muni areawide"] * MUNI_TAXABLE_VALUE / (MUNI_TAXABLE_VALUE - areawide_exempt)
        )
        won = d[d.outcome == "The break makes long-term pay more"].dwellings.sum()
        annual = d.saving.sum()
        return {
            "Scenario": name,
            "Rentals switching": int(d.dwellings.sum()),
            "Of those, won over by the break": int(won),
            "Tax waived per year ($)": round(annual),
            "Tax waived over the term ($)": round(annual * years.value),
            "GVSA mills": round(new_gvsa, 3),
            "Over the 6.00 cap": new_gvsa > GVSA_CAP_MILLS,
            "Added GVSA tax per $100k of value ($/yr)": round((new_gvsa - MILLS["GVSA"]) * 100, 2),
            "Added to median home bill ($/yr)": round(
                ((new_gvsa - MILLS["GVSA"]) + (new_areawide - MILLS["Muni areawide"]))
                * median_home_taxable / 1000,
                2,
            ),
            "Room tax no longer collected ($/yr)": round(d.revenue.fillna(0).sum() * ROOM_TAX_RATE),
            "Cost per rental won over ($/yr)": round(annual / won) if won else None,
        }

    _gain = eligible[
        eligible.outcome.isin(["Already better off long-term", "The break makes long-term pay more"])
    ]
    cost = pd.DataFrame(
        [
            _scenario("Every qualifying rental switches", eligible),
            _scenario("Only owners who come out ahead switch", _gain),
        ]
    )
    return (cost,)


@app.cell(hide_code=True)
def _(OUTCOMES, alt, eligible, mo):
    def _choice_tab():
        df = eligible[eligible.has_earnings].copy()
        counts = df.groupby("outcome").dwellings.sum().reindex(OUTCOMES, fill_value=0)
        n = max(counts.sum(), 1)
        df["ltr_with"] = df.ltr_net + df.saving
        # Clip at the 98th percentile so a few very large homes don't flatten the rest.
        top = max(df.str_net.quantile(0.98), df.ltr_with.quantile(0.98), 1)
        low = min(0, df.ltr_net.quantile(0.02), df.str_net.quantile(0.02))
        scatter = (
            alt.Chart(df)
            .mark_circle(size=50, opacity=0.8, clip=True)
            .encode(
                alt.X("ltr_with:Q", title="Long-term, with the break ($ a year, after costs)", scale=alt.Scale(domain=[low, top])),
                alt.Y("str_net:Q", title="Short-term ($ a year, after costs)", scale=alt.Scale(domain=[low, top])),
                alt.Color(
                    "outcome:N", sort=OUTCOMES, title=None, legend=alt.Legend(orient="bottom"),
                    scale=alt.Scale(domain=OUTCOMES, range=["#2a9d8f", "#e9c46a", "#e76f51"]),
                ),
                tooltip=[
                    alt.Tooltip("registration_id", title="Registration"),
                    alt.Tooltip("revenue:Q", format="$,.0f", title="Earns from guests"),
                    alt.Tooltip("str_net:Q", format="$,.0f", title="Short-term, after costs"),
                    alt.Tooltip("ltr_net:Q", format="$,.0f", title="Long-term, after costs"),
                    alt.Tooltip("saving:Q", format="$,.0f", title="Tax break"),
                ],
            )
        )
        line = (
            alt.Chart({"values": [{"x": low, "y": low}, {"x": top, "y": top}]})
            .mark_line(strokeDash=[4, 4], color="gray")
            .encode(x="x:Q", y="y:Q")
        )
        still = df[df.outcome == OUTCOMES[2]]
        text = mo.md(
            rf"""
            Each dot is one qualifying rental. Dots **above the dashed line** still
            earn more as short-term rentals even with the break.

            - **{counts.iloc[0]}** ({counts.iloc[0] / n:.0%}) already earn more long-term.
            - **{counts.iloc[1]}** ({counts.iloc[1] / n:.0%}) earn more short-term, but
              the break makes long-term pay more.
            - **{counts.iloc[2]}** ({counts.iloc[2] / n:.0%}) still earn more short-term.
              Typically by **\${still.gap.median() if len(still) else 0:,.0f}** a year,
              against a typical break of \${still.saving.median() if len(still) else 0:,.0f}.
            """
        )
        return mo.vstack([text, (scatter + line).properties(height=420, width="container")])

    choice_tab = _choice_tab()
    return (choice_tab,)


@app.cell(hide_code=True)
def _(alt, eligible, levies, mo):
    def _savings_tab():
        df = eligible[eligible.has_earnings].copy()
        df["saving_pct"] = (100 * df.saving / df.revenue.where(df.revenue > 0)).clip(upper=50)
        hist = (
            alt.Chart(eligible)
            .mark_bar()
            .encode(
                alt.X("saving:Q", bin=alt.Bin(maxbins=30), title="Yearly tax saving ($)"),
                alt.Y("count():Q", title="Rentals"),
            )
            .properties(height=220, width="container", title="How much each would save")
        )
        pct = (
            alt.Chart(df.dropna(subset=["saving_pct"]))
            .mark_bar()
            .encode(
                alt.X("saving_pct:Q", bin=alt.Bin(step=1), title="Saving as % of what it earns from guests"),
                alt.Y("count():Q", title="Rentals"),
            )
            .properties(height=220, width="container", title="Saving compared with earnings")
        )
        waived = " and ".join(levies.value) or "no"
        text = mo.md(
            rf"""
            Waiving the {waived} tax, the typical qualifying rental would save
            **\${eligible.saving.median():,.0f}** a year; the largest
            \${eligible.saving.max():,.0f}. That is about
            **{df.saving_pct.median():.0f}%** of what a typical rental earns from
            guests.
            """
        )
        return mo.vstack([text, mo.hstack([hist, pct], widths="equal")])

    savings_tab = _savings_tab()
    return (savings_tab,)


@app.cell(hide_code=True)
def _(cost, median_home_taxable, mo):
    def _fmt(v):
        if isinstance(v, bool) or v is None:
            return "Yes" if v is True else ("No" if v is False else "-")
        if isinstance(v, float) and abs(v) < 10:
            return f"{v:.3g}"
        return f"{v:,.0f}"

    def _cost_tab():
        a, b = cost.iloc[0], cost.iloc[1]
        cap = ", **above the 6.00 cap**" if a["Over the 6.00 cap"] else ""
        n_anyway = b["Rentals switching"] - b["Of those, won over by the break"]
        anyway = (
            f"{n_anyway} of those {b['Rentals switching']} would have switched without the break."
            if n_anyway
            else ""
        )
        text = mo.md(
            rf"""
            The break doesn't change what the GVSA needs to raise, so the rate
            rises and everyone else pays the difference.

            **If every qualifying rental switched**, the GVSA rate would go from
            5.34 to **{a['GVSA mills']:.2f} mills**{cap}. A typical Girdwood home
            (taxable on \${median_home_taxable:,.0f}) would pay
            **\${a['Added to median home bill ($/yr)']:,.0f} more a year**, and the
            Muni would collect about \${a['Room tax no longer collected ($/yr)']:,.0f}
            less room tax a year.

            **If only owners who come out ahead switched**, the rate would be
            {b['GVSA mills']:.2f} mills, \${b['Added to median home bill ($/yr)']:,.0f}
            more a year on a typical home. {anyway} Each rental actually won over
            by the break costs **\${(b['Cost per rental won over ($/yr)'] or 0):,.0f} a year**
            in waived tax.
            """
        )
        table = mo.ui.table(
            cost.set_index("Scenario").T.map(_fmt).reset_index(names=""),
            selection=None,
            page_size=20,
            show_column_summaries=False,
            show_download=False,
        )
        return mo.vstack([text, table])

    cost_tab = _cost_tab()
    return (cost_tab,)


@app.cell(hide_code=True)
def _(eligible, ltr_cost, mo, pd, str_cost):
    def _sensitivity_tab():
        df = eligible[eligible.has_earnings]
        rows = []
        for e in [0.5, 0.75, 1.0, 1.25]:
            row = {"Short-term earnings": f"{e:.0%} of the estimate"}
            for r in [1.0, 1.25, 1.5, 2.0]:
                gap = (
                    df.revenue * e * (1 - str_cost.value / 100)
                    - df.rent * r * 12 * (1 - ltr_cost.value / 100)
                )
                without = df.dwellings[gap <= 0].sum() / df.dwellings.sum()
                with_ = df.dwellings[gap <= df.saving].sum() / df.dwellings.sum()
                row[f"Rent ×{r:g}"] = f"{with_:.0%} ({without:.0%})"
            rows.append(row)
        return mo.vstack(
            [
                mo.md(
                    """
                    The share of qualifying rentals that would earn more long-term
                    **with the break**, and in brackets **without it**, if earnings
                    or rents were higher or lower than the panel's settings. Where
                    the two numbers are close, the break isn't what decides.
                    """
                ),
                mo.ui.table(
                    pd.DataFrame(rows), selection=None, show_column_summaries=False, show_download=False
                ),
            ]
        )

    sensitivity_tab = _sensitivity_tab()
    return (sensitivity_tab,)


@app.cell(hide_code=True)
def _(eligible, mo):
    def _who_tab():
        t = (
            eligible.groupby(["owner_mailing", "owner_kind"])
            .agg(rentals=("dwellings", "sum"), saving=("saving", "sum"))
            .reset_index()
            .sort_values("saving", ascending=False)
        )
        t["share"] = (t.saving / t.saving.sum()).map("{:.0%}".format)
        t["saving"] = t.saving.map("${:,.0f}".format)
        t.columns = ["Owner's tax bill goes to", "Owner is", "Rentals", "Most they could save a year", "Share"]
        return mo.vstack(
            [
                mo.md("Where the owners of qualifying rentals live, by the address on their tax bill."),
                mo.ui.table(
                    t.reset_index(drop=True), selection=None, page_size=20,
                    show_column_summaries=False, show_download=False,
                ),
            ]
        )

    who_tab = _who_tab()
    return (who_tab,)


@app.cell(hide_code=True)
def _(econ, eligible, listings, mo):
    def _qualify_tab():
        by_kind = (
            eligible.groupby("kind")
            .agg(registrations=("registration_id", "size"), rentals=("dwellings", "sum"), parcels=("parcel_id", "nunique"))
            .reset_index()
            .rename(columns={"kind": "Kind", "registrations": "Registrations", "rentals": "Rentals", "parcels": "Parcels"})
        )
        reasons = (
            econ[~econ.eligible]
            .groupby("why_not")
            .agg(registrations=("registration_id", "size"))
            .sort_values("registrations", ascending=False)
            .reset_index()
            .rename(columns={"why_not": "Left out because", "registrations": "Registrations"})
        )
        n_listings = listings.registration_id.isin(eligible.registration_id).sum()
        return mo.vstack(
            [
                mo.md(
                    f"""
                    Of **{len(econ)}** active short-term rental registrations on Girdwood
                    parcels, **{len(eligible)}** qualify under the panel's rules:
                    **{int(eligible.dwellings.sum())} rentals** on
                    **{eligible.parcel_id.nunique()} parcels**, advertised by
                    **{n_listings}** Airbnb listings.
                    """
                ),
                mo.hstack(
                    [
                        mo.ui.table(by_kind, selection=None, label="Qualify", show_column_summaries=False, show_download=False),
                        mo.ui.table(reasons, selection=None, label="Don't qualify", show_column_summaries=False, show_download=False),
                    ],
                    widths="equal",
                ),
            ]
        )

    qualify_tab = _qualify_tab()
    return (qualify_tab,)


if __name__ == "__main__":
    app.run()
