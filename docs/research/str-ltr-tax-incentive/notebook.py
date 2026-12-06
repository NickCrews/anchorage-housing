# /// script
# requires-python = ">=3.11"
# dependencies = ["marimo", "numpy", "pandas", "altair"]
# ///

import marimo

__generated_with = "0.26.1"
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
    rentals would qualify, how much would each owner save, how does that
    compare with what the rental earns, and what would it cost everyone else
    in the Girdwood Valley Service Area (GVSA)?

    **Change the assumptions in the panel on the left** and every number
    below updates. How the numbers are made, and what they can't tell you,
    is at the bottom of the page.
    """)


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
):
    def _help(text):
        """A collapsed "what do these mean?" note under a group of controls."""
        return mo.accordion({"ⓘ What these mean": mo.md(text)})

    mo.sidebar(
        [
            mo.md("### Assumptions"),
            mo.md("**1. Who qualifies**"),
            include_adus,
            include_rooms,
            include_unlisted,
            owner_rule,
            _help(
                r"""
                **ADUs and apartments.** On: a rental on the same property as the
                owner's own home (a basement apartment, an accessory unit, the other
                side of a duplex) can qualify. Off: any property where the owner
                lives is out. A rental that *is* the owner's home never qualifies,
                since the owner would have to move out.

                **Rooms.** A room in a home, rented on Airbnb. On: renting it to a
                year-round roommate counts as long-term.

                **No Airbnb listing.** Registered with the Muni but not on Airbnb:
                maybe on Vrbo, rented direct, or no longer rented. We can't tell what
                they earn, so they count toward the rentals that qualify and the
                average cost of a switch, but have no earnings estimate.

                **Owner must live.** Limits the break to owners whose tax bill is
                mailed to Girdwood, the Muni or Alaska. The mailing address is the
                only clue to residency in the public records.
                """
            ),
            mo.md("---\n**2. The tax break**"),
            levies,
            exempt_pct,
            exempt_cap,
            _help(
                r"""
                **Taxes waived.** A Girdwood property tax bill has three parts, in
                *mills*: dollars per \$1,000 of value. The **GVSA** (5.34 mills) pays
                for Girdwood's own services. **Muni areawide** (0.42 mills) goes to
                the whole Muni. The school tax (6.32 mills) is never waived here. A
                \$600,000 parcel pays \$3,204 a year to the GVSA and \$252 areawide.

                **Share exempt.** 100% waives the chosen taxes on the rental's whole
                value; 50% waives half.

                **Cap.** The most value per parcel the break covers, for all its
                qualifying rentals together. A cap puts more of the break, as a share
                of the tax bill, on lower-value parcels: with a \$500,000 cap, a
                \$400,000 rental is fully exempt, while a \$1,000,000 one is still
                taxed on \$500,000. 0 means no cap.
                """
            ),
            mo.md("---\n**3. Short-term rental income**"),
            model_picker,
            mo.md(f"<small>{earnings_model.short}</small>"),
            *model_params.values(),
            str_cost,
            _help(
                r"""
                **How earnings are estimated.** We know which nights each Airbnb
                listing is booked and its nightly price, but only since late
                September, Girdwood's slowest season. Each choice turns that into a
                year's earnings from guests a different way, and they disagree a
                lot, so try each:

                - *Nightly price × share of nights booked*: you set the share.
                - *Earnings so far, scaled to a year*: you set how much of a year's
                  earnings those slow weeks make.
                - *Bookings already made*: the least a rental will earn.
                - *A set amount per bedroom*: enter figures from a market report.

                **Running costs.** The share of guest earnings spent on cleaning,
                supplies, Airbnb's fee and a manager. Costs an owner pays either way
                (mortgage, insurance, HOA dues) cancel out and are left out.
                Property tax is subtracted separately.
                """
            ),
            mo.md("---\n**4. Long-term rental income**"),
            *rent_inputs.values(),
            ltr_cost,
            _help(
                r"""
                **Rent.** The monthly rent a year-round tenant would pay, by the
                rental's bedrooms. The defaults are HUD's 2026 fair market rents for
                the Anchorage area; Girdwood rents are likely higher, so enter
                local figures if you know them.

                **Running costs.** The share of rent lost to empty months between
                tenants, a property manager and turnover repairs.
                """
            ),
        ],
        width="24rem",
    )


@app.cell(hide_code=True)
def _(cost_per_10, econ, eligible, mo, summary):
    _known = eligible[eligible.has_earnings]
    _pct = (eligible.saving / eligible.revenue.where(eligible.revenue > 0)).median()
    _gap = _known[_known.gap > 0]
    _qualify = int(eligible.dwellings.sum())

    mo.vstack(
        [
            mo.hstack(
                [
                    mo.stat(
                        f"{_qualify}",
                        label="Rentals that qualify",
                        caption=(
                            f"on {eligible.parcel_id.nunique()} Girdwood parcels; "
                            f"{_qualify / int(econ.dwellings.sum()):.0%} of all registered"
                        ),
                        bordered=True,
                    ),
                    mo.stat(
                        f"${eligible.saving.median():,.0f}",
                        label="Median yearly tax break",
                        caption=f"median rental saves about {_pct:.0%} of what it earns from guests",
                        bordered=True,
                    ),
                    mo.stat(
                        f"${_gap.gap.median():,.0f}" if len(_gap) else "-",
                        label="Median: how much more short-term pays",
                        caption="a year, at the earnings and rents in the panel",
                        bordered=True,
                    ),
                    mo.stat(
                        f"+${cost_per_10:,.0f}",
                        label=(
                            f"Every 10 rentals that switch ({10 / _qualify:.0%} of those that qualify)"
                            if _qualify else "Every 10 rentals that switch"
                        ),
                        caption="add this a year to the median owner-occupied Girdwood parcel's tax bill",
                        bordered=True,
                    ),
                ],
                wrap=True,
                gap=1,
            ),
            mo.md(summary),
        ]
    )


@app.cell(hide_code=True)
def _(eligible):
    def _summary():
        k = eligible[eligible.has_earnings]
        if not len(k):
            return "No qualifying rental has an earnings estimate under these settings."
        pct = (k.saving / k.revenue.where(k.revenue > 0)).median()
        more = k[k.gap > 0]
        lines = [
            f"The median tax break is **\\${eligible.saving.median():,.0f}** a year. "
            f"As a share of each rental's own guest earnings, the break has a median "
            f"of **{pct:.0%}**."
        ]
        if len(more):
            ratio = (more.gap / more.saving.where(more.saving > 0)).median()
            beyond = more[more.gap > more.tax_now].dwellings.sum()
            known = k.dwellings.sum()
            qualify = eligible.dwellings.sum()
            lines.append(
                f"Counting money alone, the median rental earns "
                f"**\\${more.gap.median():,.0f}** a year more short-term than from a long-term "
                f"tenant. Divided by each rental's own break, that difference has a median "
                f"of **{ratio:.0f} to 1**. For {beyond} of the {known} rentals with an "
                f"earnings estimate ({beyond / qualify:.0%} of the {qualify} that qualify), "
                f"that difference is larger than the whole property tax bill."
            )
        lines.append(
            "Owners also weigh using the home themselves, flexibility, wear and the "
            "risk of a tenant they can't remove, so these figures size the break against "
            "the money involved; they don't predict who would switch."
        )
        return " ".join(lines)

    summary = _summary()
    return (summary,)


@app.cell(hide_code=True)
def _(
    cost_tab,
    explore_tab,
    mo,
    qualify_tab,
    sensitivity_tab,
    who_tab,
):
    mo.ui.tabs(
        {
            "Explore the rentals": explore_tab,
            "Cost to other taxpayers": cost_tab,
            "If earnings or rents differ": sensitivity_tab,
            "Who gets the break": who_tab,
            "Who qualifies": qualify_tab,
        }
    )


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

    **How long should it last?** A longer break is worth more to an owner
    weighing whether to sign a lease, but it commits other GVSA taxpayers to
    a higher rate for longer. A short break renewed each year with proof of
    a lease is easier to verify and easier to end, but owners may not give up
    short-term renting for a break they could lose next year.

    **Checking up.** Who confirms each year that the tenant is still there,
    and does an owner who goes back to short-term renting repay the tax?

    **Empty second homes.** Many Girdwood homes sit empty most of the year
    without being rented at all. This break would not reach them.

    **Paying owners directly.** Programs such as Truckee's Lease to Locals
    and Vail's InDEED pay owners a set amount to rent to locals or to
    deed-restrict a home. They can target the payment, require local
    tenants, and are paid from a budget rather than by raising other owners'
    rates. Compare what they pay per home with the yearly break per rental
    here.
    """)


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
    wear, and the risk of a tenant they can't remove. So the notebook sets the
    break against the money involved and does not predict how many owners
    would switch. 20 Girdwood listings show a
    registration number that matches no Girdwood parcel and are left out.

    The details are below for anyone who wants to check the work.
    """)


@app.cell(hide_code=True)
def _(details, mo):
    mo.accordion(details, multiple=True)


@app.cell(hide_code=True)
def _(
    MILLS,
    MUNI_TAXABLE_VALUE,
    data_downloads,
    gvsa_levy,
    gvsa_taxable_value,
    median_parcel_taxable,
    mo,
):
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
            documents. "The median parcel" is the median owner-occupied
            single-family parcel, taxable on \${median_parcel_taxable:,.0f}.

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
            The Muni taxes parcels, so the break would be applied to a parcel's
            bill: it exempts the share of the parcel's value made up by its
            qualifying rentals, up to the cap. Most parcels hold one rental, and
            each condo unit is its own parcel; a house with a rented ADU is one
            parcel with two homes on it. Each short-term rental registration stands for the
            homes it covers. A registration advertised by several whole-home
            listings is one home per listing, unless one listing has at least as
            many bedrooms as the rest together: that one rents them all at once
            and is dropped, since its bookings already show on the others'
            calendars. A registration with only room listings is one set of
            rooms. A registration with no Airbnb listing may be on Vrbo, rented
            direct, or lapsed: it counts toward the rentals that qualify and the
            average cost of a switch, but has no earnings estimate.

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
            is subtracted from both. The difference between the two is how much
            more short-term renting pays, which the break can be set against.
            """
        ),
        "Download the data": data_downloads,
    }
    return (details,)


@app.cell(hide_code=True)
def _(io, mo, pd, sys):
    # This cell and the ones after it load the data and compute everything
    # shown above. They have no output of their own.
    #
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
    median_parcel_taxable = parcels_taxed[
        parcels_taxed.owner_occupied & (parcels_taxed.land_use == "Residential 1 Family")
    ].taxable_value.median()
    return (
        GVSA_CAP_MILLS,
        MILLS,
        MUNI_TAXABLE_VALUE,
        gvsa_levy,
        gvsa_taxable_value,
        median_parcel_taxable,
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
            "Each listing's median quoted nightly price times the share of the year's "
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
                label="Earnings per bedroom per year ($)",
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
        0, 100, step=5, value=100, label="Share of the rental's value exempt (%)", show_value=True
    )
    exempt_cap = mo.ui.number(
        start=0, stop=5_000_000, step=25_000, value=500_000,
        label="Cap on exempt value per parcel ($, 0 = none)",
    )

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
        0, 60, step=1, value=30, label="Running costs (% of guest earnings)", show_value=True
    )
    ltr_cost = mo.ui.slider(0, 40, step=1, value=10, label="Running costs (% of rent)", show_value=True)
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
            # The cap covers all of a parcel's qualifying rentals together; a
            # parcel over it has each rental's exempt value cut in proportion.
            parcel = d.parcel_id.fillna(d.registration_id)
            on_parcel = exempt_value.where(d.eligible, 0).groupby(parcel).transform("sum")
            on_parcel = on_parcel.where(d.eligible, exempt_value)
            exempt_value = exempt_value * np.minimum(1, exempt_cap.value / on_parcel.where(on_parcel > 0, 1))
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
        return d

    econ = _economics()
    eligible = econ[econ.eligible]
    return econ, eligible


@app.cell(hide_code=True)
def _(
    GVSA_CAP_MILLS,
    MILLS,
    MUNI_TAXABLE_VALUE,
    eligible,
    gvsa_levy,
    gvsa_taxable_value,
    median_parcel_taxable,
    np,
    pd,
):
    ROOM_TAX_RATE = 0.12

    def _cost(n):
        """What it costs when `n` qualifying rentals of average (mean) value and earnings switch."""
        per = eligible.dwellings.sum()
        share = n / per if per else 0
        gvsa_exempt = share * eligible.saving_gvsa.sum() / MILLS["GVSA"] * 1000
        areawide_exempt = share * eligible.saving_areawide.sum() / MILLS["Muni areawide"] * 1000
        new_gvsa = gvsa_levy / (gvsa_taxable_value - gvsa_exempt) * 1000
        new_areawide = (
            MILLS["Muni areawide"] * MUNI_TAXABLE_VALUE / (MUNI_TAXABLE_VALUE - areawide_exempt)
        )
        earning = eligible[eligible.has_earnings]
        mean_revenue = (earning.revenue.sum() / earning.dwellings.sum()) if len(earning) else 0
        waived = share * eligible.saving.sum()
        return {
            "Rentals switching": int(n),
            "Share of qualifying": share,
            "Tax waived per year ($)": waived,
            "GVSA tax waived ($/yr)": share * eligible.saving_gvsa.sum(),
            "GVSA shortfall at the cap ($/yr)": max(
                0.0, gvsa_levy - GVSA_CAP_MILLS / 1000 * (gvsa_taxable_value - gvsa_exempt)
            ),
            "GVSA mills": new_gvsa,
            "Over the 6.00 cap": new_gvsa > GVSA_CAP_MILLS,
            "Added to median parcel bill ($/yr)": (
                (new_gvsa - MILLS["GVSA"]) + (new_areawide - MILLS["Muni areawide"])
            ) * median_parcel_taxable / 1000,
            "Room tax no longer collected ($/yr)": n * mean_revenue * ROOM_TAX_RATE,
        }

    _total = int(eligible.dwellings.sum())
    cost_curve = pd.DataFrame([_cost(n) for n in np.arange(0, _total + 1)])
    cost_per_10 = _cost(min(10, _total))["Added to median parcel bill ($/yr)"]
    return cost_curve, cost_per_10


@app.cell(hide_code=True)
def _(alt):
    import math

    OWNER_GROUPS = ["Girdwood", "Rest of the Muni", "Elsewhere in Alaska", "Outside Alaska", "Unknown"]
    OWNER_COLORS = alt.Scale(
        domain=OWNER_GROUPS, range=["#2a9d8f", "#8ab17d", "#e9c46a", "#e76f51", "#999999"]
    )
    MUTED = "#5a5a5a"
    # Reference lines use a color no owner group uses.
    LINE_BLUE = "#4cc9f0"
    CHART_BG = "#333333"
    # True for a rental inside the box and in a picked owner group (an empty
    # selection picks everyone). Matches the `box` and `owners` params below.
    SELECTED_EXPR = (
        "(!length(data('box_store')) || vlSelectionTest('box_store', datum))"
        " && (!length(data('owners_store')) || vlSelectionTest('owners_store', datum)) ? 1 : 0"
    )

    TOOLTIP = [
        alt.Tooltip("registration_id:N", title="Registration"),
        alt.Tooltip("owner_mailing:N", title="Owner's tax bill goes to"),
        alt.Tooltip("revenue:Q", format="$,.0f", title="Earns from guests a year"),
        alt.Tooltip("dwelling_value:Q", format="$,.0f", title="Taxable value"),
        alt.Tooltip("saving:Q", format="$,.0f", title="Tax break a year"),
        alt.Tooltip("str_net:Q", format="$,.0f", title="Short-term, after costs"),
        alt.Tooltip("ltr_net:Q", format="$,.0f", title="Long-term, after costs"),
        alt.Tooltip("gap:Q", format="$,.0f", title="How much more short-term pays"),
    ]
    MONEY = alt.Axis(format="$.2~s")

    def domain(*series, low_q=0.0, high_q=0.98, floor=None):
        """An axis range that leaves out the top 2% so a few outliers don't flatten the rest."""
        lo = min(s.quantile(low_q) for s in series)
        hi = max(s.quantile(high_q) for s in series)
        if floor is not None:
            lo = min(lo, floor)
        return [float(lo), float(hi) if hi > lo else float(lo) + 1]

    def owner_color(legend=True):
        return alt.Color(
            "owner_mailing:N", sort=OWNER_GROUPS, scale=OWNER_COLORS,
            title="Owner's tax bill goes to (click to pick, shift-click for more)",
            legend=alt.Legend(orient="bottom", direction="horizontal", titleLimit=0) if legend else None,
        )

    def scatter_grid(base, variables, brush, owners, qualify, ref_lines=(), cell=175):
        """A scatter matrix: one row and one column per variable in `variables`
        [(field, title, domain), ...], with a histogram of each variable on the
        diagonal, counting `dwellings` and giving each count as a share of
        `qualify`, the rentals that qualify. Each histogram marks the selected
        rentals' median with a line and gives it, with how many are selected,
        in its corner. Every scatter shares `brush` (a box drawn on any of them) and
        `owners` (owner groups picked in the legend). Rentals outside the
        selection are grayed out in the scatters and drop out of the colored
        histogram bars.

        `ref_lines` [(x_field, y_field, slope, label, color, dash), ...] draws a
        dashed line y = slope * x in that cell, and x = slope * y in its mirror
        cell."""
        picked = brush & owners
        lines = {}
        for xf, yf, slope, label, color, dash in ref_lines:
            lines.setdefault((xf, yf), []).append((slope, label, color, dash))
            lines.setdefault((yf, xf), []).append((1 / slope, label, color, dash))
        last = len(variables) - 1

        def _axis(title, show):
            return alt.Axis(
                format="$.2~s", title=title if show else None, labels=show, ticks=show,
                tickCount=4, labelOverlap="greedy",
            )

        def _line(x_dom, y_dom, slope, label, color, dash, below=False):
            """A dashed line y = slope * x from the origin to where it leaves the
            cell, with its label written along it, above the line or `below` it,
            just inside the cell."""
            x_end = min(x_dom[1], y_dom[1] / slope)
            # Cells are square, so the line's angle on screen follows from how
            # many dollars each axis spans.
            on_screen = slope * (x_dom[1] - x_dom[0]) / (y_dom[1] - y_dom[0])
            angle = (-math.degrees(math.atan(on_screen))) % 360
            at = 0.97 * x_end
            line = (
                alt.Chart(alt.Data(values=[{"x": 0, "y": 0}, {"x": x_end, "y": x_end * slope}]))
                .mark_line(strokeDash=dash, strokeWidth=1.5, color=color, clip=True)
                .encode(x="x:Q", y="y:Q")
            )
            label_at = alt.Chart(alt.Data(values=[{"x": at, "y": at * slope, "t": label}]))
            style = dict(
                align="right", baseline="top" if below else "bottom", angle=angle,
                fontSize=11, fontWeight="bold",
                clip=True,
            )
            enc = dict(x="x:Q", y="y:Q", text="t:N")
            # A thick outline in the chart's background color, under the label,
            # keeps it readable over the dots.
            halo = label_at.mark_text(
                **style, color=CHART_BG, stroke=CHART_BG, strokeWidth=4, strokeJoin="round"
            ).encode(**enc)
            text = label_at.mark_text(**style, color=color).encode(**enc)
            return line + halo + text

        def _scatter(xv, yv, left, bottom):
            (xf, xt, xd), (yf, yt, yd) = xv, yv
            chart = (
                base.mark_circle(size=25, clip=True)
                .encode(
                    alt.X(f"{xf}:Q", scale=alt.Scale(domain=xd, nice=False), axis=_axis(xt, bottom)),
                    alt.Y(f"{yf}:Q", scale=alt.Scale(domain=yd, nice=False), axis=_axis(yt, left)),
                    color=alt.condition(picked, owner_color(), alt.value(MUTED)),
                    opacity=alt.condition(picked, alt.value(0.9), alt.value(0.2)),
                    tooltip=TOOLTIP,
                )
                .add_params(brush, owners)
            )
            # Where a cell has two lines, the shallower one's label goes under
            # it so the two labels don't stack.
            here = sorted(lines.get((xf, yf), []), key=lambda args: args[0])
            for k, args in enumerate(here):
                chart = chart + _line(xd, yd, *args, below=len(here) > 1 and k == 0)
            return chart

        def _histogram(v, left, bottom):
            field, title, dom = v
            lo, hi = f"{field}_bin", f"{field}_bin_end"
            within = base.transform_filter(
                alt.FieldRangePredicate(field=field, range=dom)
            ).transform_bin(lo, field, bin=alt.Bin(maxbins=25, extent=dom))
            enc = [
                alt.X(f"{lo}:Q", scale=alt.Scale(domain=dom, nice=False), axis=_axis(title, bottom)),
                alt.X2(f"{hi}:Q"),
                alt.Y("sum(dwellings):Q", stack=True, axis=alt.Axis(
                    title=title if left else None, labels=False, ticks=False, domain=False, grid=False)),
            ]
            everyone = within.mark_bar(color=MUTED, opacity=0.5, binSpacing=1).encode(*enc)
            chosen = within.transform_filter(picked).mark_bar(binSpacing=1).encode(*enc, owner_color())

            # The selected rentals' median, as a line and in the corner with
            # how many are selected.
            # Names carry the field: Vega-Lite merges same-named summaries across
            # cells, which would give every cell the same median.
            med, n, label_field = f"{field}_median", f"{field}_n", f"{field}_label"
            summary = (
                base.transform_filter(picked)
                .transform_aggregate(**{med: f"median({field})", n: "sum(dwellings)"})
                .transform_calculate(
                    **{
                        label_field: (
                            f"[datum.{n} + ' rentals (' + format(datum.{n} / {qualify}, '.0%') + ')', "
                            f"'median ' + format(datum.{med}, '$,.0f')]"
                        )
                    }
                )
            )
            median_line = summary.mark_rule(color="white", strokeWidth=1.5).encode(
                alt.X(f"{med}:Q"), y=alt.value(0), y2=alt.value(cell)
            )
            corner = dict(
                align="right", baseline="top", fontSize=11, fontWeight="bold", lineHeight=13
            )
            at_corner = dict(x=alt.value(cell - 3), y=alt.value(3), text=f"{label_field}:N")
            label_halo = summary.mark_text(
                **corner, color=CHART_BG, stroke=CHART_BG, strokeWidth=4, strokeJoin="round"
            ).encode(**at_corner)
            label = summary.mark_text(**corner, color="white").encode(**at_corner)

            # An invisible rectangle over each whole column carries the tooltip: the
            # column's total, then the selected rentals in each owner group.
            groups = {f"g{k}": g for k, g in enumerate(OWNER_GROUPS)}
            counts = within.transform_calculate(
                sel=f"({SELECTED_EXPR}) * datum.dwellings",
                **{k: f"datum.owner_mailing == '{g}' ? datum.sel : 0" for k, g in groups.items()},
            ).transform_aggregate(
                n="sum(dwellings)", n_sel="sum(sel)", **{k: f"sum({k})" for k in groups},
                groupby=[lo, hi],
            ).transform_calculate(
                **{
                    f"{k}_text": f"datum.{k} + ' (' + format(datum.{k} / {qualify}, '.0%') + ')'"
                    for k in ["n", "n_sel", *groups]
                }
            )
            # The target spans the whole height of the cell, so hovering anywhere
            # in a column works. A fully transparent mark isn't hit-tested
            # reliably, hence the near-zero opacity.
            target = counts.mark_rect(opacity=0.01, color="white").encode(
                alt.X(f"{lo}:Q"), alt.X2(f"{hi}:Q"), y=alt.value(0), y2=alt.value(cell),
                tooltip=[
                    alt.Tooltip(f"{lo}:Q", format="$,.0f", title=f"{title} from"),
                    alt.Tooltip(f"{hi}:Q", format="$,.0f", title="to"),
                    alt.Tooltip("n_text:N", title=f"All rentals (% of {qualify} that qualify)"),
                    alt.Tooltip("n_sel_text:N", title="Selected"),
                    *[alt.Tooltip(f"{k}_text:N", title=f"  {g}") for k, g in groups.items()],
                ],
            )
            return everyone + chosen + median_line + label_halo + label + target

        rows = []
        for i, yv in enumerate(variables):
            row = []
            for j, xv in enumerate(variables):
                left, bottom = j == 0, i == last
                c = _histogram(xv, left, bottom) if i == j else _scatter(xv, yv, left, bottom)
                row.append(c.properties(width=cell, height=cell))
            rows.append(alt.hconcat(*row, spacing=6))
        return alt.vconcat(*rows, spacing=6)

    return MONEY, domain, scatter_grid


@app.cell(hide_code=True)
def _(MILLS, alt, domain, eligible, levies, mo, scatter_grid):
    def _explore_tab():
        df = eligible[eligible.has_earnings & (eligible.revenue > 0)][
            [
                "registration_id", "dwellings", "owner_mailing", "revenue", "dwelling_value",
                "saving", "str_net", "ltr_net", "gap", "tax_now",
            ]
        ].copy()
        qualify = int(eligible.dwellings.sum())

        def share(n):
            return f"{n} rentals ({n / qualify:.0%} of the {qualify} that qualify)"
        base = alt.Chart(df)
        brush = alt.selection_interval(name="box", encodings=["x", "y"])
        owners = alt.selection_point(name="owners", fields=["owner_mailing"], bind="legend")
        picked = brush & owners

        local = MILLS["GVSA"] + MILLS["Muni areawide"]
        whole = sum(MILLS.values())
        variables = [
            ("revenue", "Earnings from guests", domain(df.revenue, floor=0)),
            ("saving", "Tax break", domain(df.saving, floor=0)),
            ("dwelling_value", "Taxable value", domain(df.dwelling_value, floor=0)),
            ("gap", "Short-term pays more by", domain(df.gap, low_q=0.02, floor=0)),
        ]
        grid = scatter_grid(
            base, variables, brush, owners, qualify,
            ref_lines=[
                ("revenue", "saving", 0.05, "break is 5% of earnings", "#cccccc", [5, 4]),
                ("revenue", "saving", 0.10, "break is 10% of earnings", "#cccccc", [2, 3]),
                ("dwelling_value", "gap", local / 1000, "all GVSA + areawide tax", LINE_BLUE, [5, 4]),
                ("dwelling_value", "gap", whole / 1000, "whole tax bill", "#cccccc", [2, 3]),
            ],
        )

        chart = (
            grid.configure_view(stroke=None)
            .configure_title(anchor="start", fontSize=14)
        )

        pct = (df.saving / df.revenue).median()
        rho = df.dwelling_value.rank().corr(df.revenue.rank())
        top = df[df.revenue >= df.revenue.quantile(0.75)]
        rest = df[df.revenue < df.revenue.quantile(0.75)]
        below_local = df[df.gap <= df.dwelling_value * local / 1000].dwellings.sum()
        above_whole = df[df.gap > df.dwelling_value * whole / 1000].dwellings.sum()
        waived = " and ".join(levies.value) or "no"
        text = mo.md(
            rf"""
            Each variable gets one row and one column. Each dot is one qualifying
            rental, the same rentals in every chart, and the charts above and below
            the diagonal are mirror images. The diagonal counts rentals for that
            variable: gray for all, colored for the selection; hover a bar for its
            counts by owner group. The white line is the selected rentals' median,
            given in the corner with how many rentals are selected and their share
            of those that qualify. **Drag a box** on any chart to select rentals:
            they stay colored everywhere else and the counts and medians update. **Click an owner group** in the legend to pick it (shift-click
            for more). Double-click to clear.

            - **Tax break vs. earnings.** Waiving the {waived} tax, the median break
              is \${df.saving.median():,.0f} a year, and the median rental's break is
              **{pct:.0%}** of its earnings (the dashed lines mark 5% and 10%). This chart rests on the fewest
              assumptions: only the earnings estimate.
            - **Taxable value vs. earnings.** A break tied to value goes furthest for
              the most valuable rentals. Value and earnings are only
              {"closely" if rho > 0.7 else ("loosely" if rho > 0.3 else "barely")}
              related (rank correlation {rho:.2f}). The quarter of rentals that earn
              the most have a median break of **\${top.saving.median():,.0f}**, against
              \${rest.saving.median():,.0f} for the rest.
            - **Taxable value vs. how much more short-term pays.** Money only, at the earnings and rents
              in the panel. Below the blue line, waiving all GVSA and areawide tax
              would cover the difference: {share(below_local)}. Above
              the dotted gray line, the difference exceeds the whole tax bill, schools
              included: {share(above_whole)}. Covering the difference doesn't mean
              an owner would switch, and falling short doesn't mean they wouldn't.
            """
        )
        return mo.vstack([text, chart])

    explore_tab = _explore_tab()
    return (explore_tab,)


@app.cell(hide_code=True)
def _(
    GVSA_CAP_MILLS,
    MONEY,
    alt,
    cost_curve,
    gvsa_levy,
    median_parcel_taxable,
    mo,
    pd,
):
    def _cost_tab():
        df = cost_curve
        qualify = int(df["Rentals switching"].max())
        x_switch = alt.X(
            "Rentals switching:Q", title=f"Rentals that switch (of {qualify} that qualify)"
        )
        share_tip = alt.Tooltip("Share of qualifying:Q", format=".0%", title="Share of those that qualify")
        mills = (
            alt.Chart(df)
            .mark_line(color="#e76f51")
            .encode(
                x_switch,
                alt.Y("GVSA mills:Q", title="GVSA mill rate", scale=alt.Scale(zero=False)),
                tooltip=["Rentals switching:Q", share_tip, alt.Tooltip("GVSA mills:Q", format=".2f")],
            )
        )
        cap = (
            alt.Chart(pd.DataFrame({"y": [GVSA_CAP_MILLS]}))
            .mark_rule(strokeDash=[4, 4], color="gray")
            .encode(y="y:Q")
        )
        added = (
            alt.Chart(df)
            .mark_line(color="#2a9d8f")
            .encode(
                x_switch,
                alt.Y("Added to median parcel bill ($/yr):Q", title="Added to the median parcel's bill a year", axis=MONEY),
                tooltip=[
                    "Rentals switching:Q",
                    share_tip,
                    alt.Tooltip("Added to median parcel bill ($/yr):Q", format="$,.0f"),
                ],
            )
        )
        gvsa_lost = (
            alt.Chart(df)
            .transform_fold(
                ["GVSA tax waived ($/yr)", "GVSA shortfall at the cap ($/yr)"], as_=["what", "dollars"]
            )
            .mark_line()
            .encode(
                x_switch,
                alt.Y("dollars:Q", title="GVSA tax a year", axis=MONEY),
                alt.Color(
                    "what:N",
                    scale=alt.Scale(
                        domain=["GVSA tax waived ($/yr)", "GVSA shortfall at the cap ($/yr)"],
                        range=["#e9c46a", "#e76f51"],
                    ),
                    legend=alt.Legend(
                        orient="bottom", direction="vertical", title=None,
                        labelExpr="datum.label == 'GVSA tax waived ($/yr)' ? 'Waived (others pay it)' : 'Not collected (rate at its cap)'",
                    ),
                ),
                tooltip=["Rentals switching:Q", share_tip, "what:N", alt.Tooltip("dollars:Q", format="$,.0f")],
            )
        )
        charts = alt.hconcat(
            gvsa_lost.properties(width=280, height=240, title="GVSA tax the switched rentals stop paying"),
            (mills + cap).properties(width=280, height=240, title="GVSA rate (dashed: the 6.00 cap)"),
            added.properties(width=280, height=240, title="Cost to the median owner-occupied parcel"),
        ).resolve_scale(color="independent")
        rows = []
        for n in [k for k in [10, 25, 50, 100, 200] if k < qualify]:
            r = df[df["Rentals switching"] == min(n, df["Rentals switching"].max())].iloc[0]
            rows.append(
                {
                    "Rentals that switch": f"{int(r['Rentals switching'])} ({r['Share of qualifying']:.0%})",
                    "GVSA mills": f"{r['GVSA mills']:.2f}" + (" (over cap)" if r["Over the 6.00 cap"] else ""),
                    "Added to the median parcel a year": f"${r['Added to median parcel bill ($/yr)']:,.0f}",
                    "GVSA tax waived a year": f"${r['GVSA tax waived ($/yr)']:,.0f}",
                    "All tax waived a year": f"${r['Tax waived per year ($)']:,.0f}",
                    "Room tax lost a year": f"${r['Room tax no longer collected ($/yr)']:,.0f}",
                }
            )
        table = mo.ui.table(
            pd.DataFrame(rows).drop_duplicates(), selection=None,
            show_column_summaries=False, show_download=False,
        )
        per_10 = df[df["Rentals switching"] == min(10, qualify)].iloc[0]
        over = df[df["Over the 6.00 cap"]]
        if len(over):
            n_cap = int(over["Rentals switching"].min())
            cap_text = (
                f"The GVSA rate passes its 6.00 cap once about **{n_cap} rentals** "
                f"({n_cap / qualify:.0%} of those that qualify) switch. Past that, held at "
                f"the cap, the GVSA would collect less than it needs (the red line) and "
                f"would have to cut services."
            )
        else:
            cap_text = "The GVSA rate stays under its 6.00 cap however many switch."
        text = mo.md(
            rf"""
            Nobody can say how many owners would switch, so this shows the cost for
            any number, assuming the ones that do have the average (mean) value and
            earnings of those that qualify.
            The break doesn't change what the GVSA needs to raise, so its rate rises
            and everyone else pays the difference. "The median parcel" is the median
            owner-occupied single-family parcel, taxable on \${median_parcel_taxable:,.0f}.

            Every 10 rentals that switch ({10 / qualify:.0%} of the {qualify} that
            qualify) stop paying about **\${per_10['GVSA tax waived ($/yr)']:,.0f}** a
            year of the GVSA's \${gvsa_levy:,.0f} levy, which adds about
            **\${per_10['Added to median parcel bill ($/yr)']:,.0f}** a year to the median
            parcel. {cap_text} Switching rentals also stop paying room tax (12%), which
            goes to the Muni and Visit Anchorage, not the GVSA.
            """
        )
        return mo.vstack([text, charts, table])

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
                more = gap > 0
                if more.mean() < 0.5:
                    row[f"Rent ×{r:g}"] = "most earn as much long-term"
                else:
                    row[f"Rent ×{r:g}"] = f"${gap[more].median():,.0f} ({(df.saving[more] / gap[more]).median():.0%})"
            rows.append(row)
        return mo.vstack(
            [
                mo.md(
                    """
                    How much more short-term renting pays the median rental each year,
                    and in brackets the share of that the break would cover, if
                    earnings or rents were higher or lower than in the panel.
                    Higher Girdwood rents or a slower year for short-term rentals
                    shrink the difference fast.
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
            .agg(rentals=("dwellings", "sum"), saving=("saving", "median"))
            .reset_index()
            .sort_values("rentals", ascending=False)
        )
        t["rentals_share"] = (t.rentals / t.rentals.sum()).map("{:.0%}".format)
        t["saving"] = t.saving.map("${:,.0f}".format)
        t = t[["owner_mailing", "owner_kind", "rentals", "rentals_share", "saving"]]
        t.columns = [
            "Owner's tax bill goes to", "Owner is", "Rentals", "Share of qualifying rentals",
            "Median break a year",
        ]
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
        by_kind.insert(
            3, "Share of qualifying rentals",
            (by_kind.Rentals / by_kind.Rentals.sum()).map("{:.0%}".format),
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
