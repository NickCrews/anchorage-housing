"""Tests the site's estimates of bookings against evidence they do not use.

    pip install duckdb numpy pandas
    python3 packages/booking-model/backtest/backtest.py [path/to/anchorage_housing.duckdb]

1. Review counts: guests leave them within 14 days of checking out, and a host closing
   the calendar leaves none. How many reviews follow each kind of closing?
2. Hidden runs: hide real scrape runs, estimate again, and compare with the
   estimate that saw everything.
3. Prices: quotes seen just before a night was booked, against the listing's usual one.
4. Double counting: nights several listings of one dwelling all show as booked.

`evaluate.py` compares rules by the dates of reviews, a sharper test than counts.
"""

import json
import subprocess
import sys
from pathlib import Path

import duckdb
import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
DB = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else HERE.parents[2] / "data/anchorage_housing.duckdb"

# The rule replaced: any unbroken stretch of at most 14 closed nights was booked.
FORMER = """
CREATE OR REPLACE TABLE former AS
WITH g AS (SELECT *, night_date - row_number() OVER (PARTITION BY listing_id, available ORDER BY night_date)::INT AS k FROM est_night_history)
SELECT listing_id, night_date, month, is_past, days_unread, NOT available AND count(*) OVER (PARTITION BY listing_id, available, k) <= 14 AS booked,
       available OR count(*) OVER (PARTITION BY listing_id, available, k) <= 14 AS offered
FROM g"""


def statements():
    return json.loads(subprocess.run(["node", str(HERE / "statements.ts")], check=True, capture_output=True, text=True).stdout)


def build(hidden=(), before=""):
    """The estimates, in memory, as if the runs on the `hidden` dates had failed. `before` is SQL to run on the source tables first."""
    con = duckdb.connect()
    con.execute(f"ATTACH '{DB}' AS a (READ_ONLY)")
    for (t,) in con.execute("SELECT table_name FROM information_schema.tables WHERE table_catalog = 'a' AND table_schema = 'main'").fetchall():
        con.execute(f'CREATE VIEW "{t}" AS SELECT * FROM a.main."{t}"')
    if hidden:
        dates = ", ".join(f"DATE '{d}'" for d in hidden)
        con.execute(f"CREATE OR REPLACE VIEW airbnb_scrape_runs AS SELECT * FROM a.main.airbnb_scrape_runs WHERE scrape_date NOT IN ({dates})")
        con.execute(f"CREATE OR REPLACE VIEW airbnb_listing_observations AS SELECT * FROM a.main.airbnb_listing_observations WHERE scrape_date NOT IN ({dates})")
        # A change on a hidden date is seen on the next run that is not.
        con.execute("""CREATE TABLE seen_on AS SELECT d, (SELECT min(scrape_date) FROM airbnb_scrape_runs WHERE scrape_date >= d) AS s
                       FROM (SELECT DISTINCT scrape_date AS d FROM a.main.airbnb_scrape_runs)""")
        con.execute("""CREATE OR REPLACE TABLE seen_status AS
                       SELECT c.* REPLACE (f.s AS valid_from, t.s AS valid_to)
                       FROM a.main.airbnb_calendar_status c JOIN seen_on f ON f.d = c.valid_from LEFT JOIN seen_on t ON t.d = c.valid_to
                       WHERE t.s IS DISTINCT FROM f.s AND c.night_date >= f.s""")
        con.execute("CREATE OR REPLACE VIEW airbnb_calendar_status AS SELECT * FROM seen_status")
    if before:
        con.execute(before)
    for _, sql in statements():
        con.execute(sql)
    con.execute(FORMER)
    return con


def show(title, df):
    print(f"\n## {title}\n{df.to_string(index=False)}")


def reviews(con):
    # One row per closing with its checkout date, how each rule reads it, and its features.
    closings = con.execute("""
        SELECT h.listing_id, h.closed_on, h.seen_open, h.closing_nights AS nights, max(h.night_date) + 1 AS checkout,
               bool_or(h.under_min_stay) AS under_min, arg_max(s.state, h.night_date) AS state, avg(f.booked::INT) >= 0.5 AS former,
               min(h.night_date) - h.closed_on AS lead
        FROM est_night_history h JOIN est_night_states s USING (listing_id, night_date) JOIN former f USING (listing_id, night_date)
        WHERE NOT h.available
        GROUP BY h.listing_id, h.closed_on, h.seen_open, h.closing_nights, h.closing_end_lead, h.closing_checkout
        """).df()
    return closings


def regress(con, closings, labels, title):
    """Reviews per closing of each label, by least squares over listing-intervals, standard errors clustered by listing."""
    obs = con.execute("""
        SELECT * FROM (SELECT listing_id, scrape_date AS d1, lead(scrape_date) OVER w AS d2, lead(review_count) OVER w - review_count AS y
        FROM airbnb_listing_observations WHERE review_count IS NOT NULL WINDOW w AS (PARTITION BY listing_id ORDER BY scrape_date))
        -- Stays from before the first run still bring reviews for two weeks.
        WHERE d2 IS NOT NULL AND d1 >= (SELECT first_run_date + 15 FROM est_run_dates)""").df()
    obs["y"] = obs.y.clip(0, 5).astype(float)  # a jump is Airbnb restating a count
    epoch = pd.Timestamp("2026-01-01")
    day = lambda s: (pd.to_datetime(s) - epoch).dt.days
    t1, t2 = day(obs.d1).values, day(obs.d2).values
    # When a stay's review arrives: 1 to 15 days after checkout, more on the first day and at the 14-day deadline.
    kernel = np.zeros(41)
    kernel[1:16] = 1
    kernel[[1, 14, 15]] = 2
    arrived = np.concatenate([[0], np.cumsum(kernel / kernel.sum())])
    share = lambda days: np.where(days < 0, 0, arrived[np.clip(days + 1, 0, 41)])

    used = closings.assign(label=labels).dropna(subset="label").reset_index(drop=True)
    used = used[(pd.to_datetime(used.checkout) <= obs.d2.max())].reset_index(drop=True)
    names = sorted(used.label.unique())
    rows = obs[["listing_id"]].reset_index(names="row").merge(used.assign(c=day(used.checkout), k=used.label.map(names.index))[["listing_id", "c", "k"]], on="listing_id")
    x = share(t2[rows.row] - rows.c.values) - share(t1[rows.row] - rows.c.values)
    X = np.zeros((len(obs), len(names) + 1))
    np.add.at(X, (rows.row.values, rows.k.values), x)
    X[:, -1] = t2 - t1
    w = 1 / np.sqrt(t2 - t1)
    A, b = X * w[:, None], obs.y.values * w
    G = np.linalg.pinv(A.T @ A)
    beta = G @ A.T @ b
    cluster = obs.listing_id.astype("category").cat.codes.values
    score = np.zeros((cluster.max() + 1, A.shape[1]))
    np.add.at(score, cluster, A * (b - A @ beta)[:, None])
    se = np.sqrt(np.diag(G @ score.T @ score @ G))
    n = used.groupby("label").nights.agg(["size", "sum"]).reindex(names)
    show(title, pd.DataFrame({"closing": names, "closings": n["size"].values, "nights": n["sum"].values, "reviews each": beta[:-1].round(2), "± 2 se": (2 * se[:-1]).round(2)}))


def main():
    con = build()
    c = reviews(con)
    booked = c.state.str.startswith("booked")
    length = pd.cut(c.nights, [0, 1, 3, 7, 14, 28, 1000], labels=["1", "2-3", "4-7", "8-14", "15-28", "29+"]).astype(str)
    order = {"1": "a", "2-3": "b", "4-7": "c", "8-14": "d", "15-28": "e", "29+": "f"}
    tagged = length.map(order) + " " + length
    can_be = ~c.under_min.astype(bool)
    regress(con, c, tagged.where(c.seen_open & can_be), "Reviews by nights closed together, seen to close, at least the minimum stay")
    regress(con, c, tagged.where(~c.seen_open & can_be), "The same, already closed when first read")
    regress(con, c, tagged.where(~can_be), "Closed for less than the listing's minimum stay")
    regress(con, c, c.state, "Reviews by state, as the site reads each closing")
    disputed = np.select([booked & c.former, booked & ~c.former, ~booked & c.former], ["a booked under both rules", "b booked now, not formerly", "c booked formerly, not now"], "d booked under neither")
    regress(con, c, pd.Series(disputed), "Reviews where the former rule and this one disagree")
    for half in (0, 1):
        regress(con, c, pd.Series(disputed).where(c.listing_id // 7 % 2 == half), f"The same, half {half + 1} of the listings")
    stays = c[booked & (pd.to_datetime(c.checkout) >= "2026-10-01") & (pd.to_datetime(c.checkout) < "2026-11-20")]
    n = con.execute("""SELECT sum(least(greatest(r - p, 0), 5)) FROM (SELECT scrape_date, review_count AS r, lag(review_count) OVER (PARTITION BY listing_id ORDER BY scrape_date) AS p
                       FROM airbnb_listing_observations WHERE review_count IS NOT NULL) WHERE scrape_date BETWEEN '2026-10-08' AND '2026-11-27'""").fetchone()[0]
    print(f"\n## Level\n{len(stays):,} stays checked out 2026-10-01 to 11-19; {n:,.0f} reviews arrived 2026-10-08 to 11-27: {n / len(stays):.2f} a stay")

    # Hide runs so that gaps look like November's, in stretches that were read daily.
    dates = [str(d) for (d,) in con.execute("SELECT DISTINCT scrape_date FROM airbnb_scrape_runs ORDER BY 1").fetchall()]
    out = []
    for name, first, last, keep in [
        ("October, read every 4 or 5 days", "2026-10-02", "2026-10-21", {"2026-10-06", "2026-10-11", "2026-10-16", "2026-10-21"}),
        ("October, one 10-day gap", "2026-10-07", "2026-10-15", set()),
        ("December, read every 4 or 5 days", "2026-12-02", "2026-12-20", {"2026-12-05", "2026-12-10", "2026-12-15", "2026-12-20"}),
        ("December, one 10-day gap", "2026-12-07", "2026-12-16", set()),
    ]:
        hidden = [d for d in dates if first <= d <= last and d not in keep]
        part = build(hidden)
        nights = f"night_date BETWEEN DATE '{first}' + 1 AND DATE '{last}' + 1"
        per = lambda cn, sql: cn.execute(sql).df().set_index("listing_id")
        estimate = f"SELECT listing_id, sum(booked) b, sum(stay_chance) s FROM est_nights JOIN est_night_states USING (listing_id, night_date) WHERE {nights} GROUP BY 1"
        full = per(con, estimate)
        now = per(part, estimate).reindex(full.index).fillna(0)
        was, was_full = (per(cn, f"SELECT listing_id, sum(booked::INT) b FROM former WHERE {nights} GROUP BY 1").reindex(full.index).fillna(0) for cn in (part, con))
        pct = lambda a, b: f"{100 * (a.sum() / b.sum() - 1):+.0f}%"
        out.append({"hidden": name, "nights booked": int(full.b.sum()), "former rule": pct(was.b, was_full.b), "without late bookings": pct(now.s, full.s), "as the site does": pct(now.b, full.b),
                    "mean error per listing, without": round((now.s - full.s).abs().mean(), 2), "with": round((now.b - full.b).abs().mean(), 2)})
    show("Hiding runs: error in nights booked", pd.DataFrame(out))

    show("Asking price just before a night was booked, over the listing's median for the month", con.execute("""
        WITH runs AS (SELECT d, lead(d) OVER (ORDER BY d) AS next FROM (SELECT DISTINCT scrape_date AS d FROM airbnb_scrape_runs))
        SELECT count(*) AS quotes, round(avg(p / m.quoted_nightly), 3) AS mean, round(median(p / m.quoted_nightly), 3) AS median
        FROM (SELECT listing_id, scrape_date, quote_check_in, quote_total / quote_nights AS p FROM airbnb_listing_observations WHERE quote_total IS NOT NULL AND quote_nights > 0) q
        JOIN runs r ON r.d = q.scrape_date
        JOIN est_night_states s ON s.listing_id = q.listing_id AND s.night_date = q.quote_check_in AND s.closed_on = r.next AND s.state = 'booked_observed'
        JOIN est_quotes m ON m.listing_id = q.listing_id AND m.month = date_trunc('month', q.quote_check_in) AND m.quotes >= 5""").df())

    show("Double counting: past nights booked, by listing and by dwelling (entire homes)", con.execute("""
        WITH n AS (SELECT dl.dwelling_id, n.listing_id, n.night_date, n.booked FROM est_nights n JOIN est_listings l USING (listing_id) JOIN dwelling_listings dl USING (listing_id)
                   WHERE is_past AND booked > 0 AND l.is_active AND l.listing_kind = 'Entire home' AND dl.room IS NULL)
        SELECT (SELECT round(sum(booked)) FROM (SELECT any_value(booked) AS booked FROM n GROUP BY listing_id, night_date)) AS listing_nights,
               (SELECT round(sum(booked)) FROM (SELECT max(booked) AS booked FROM n GROUP BY dwelling_id, night_date)) AS dwelling_nights""").df())

    show("Months", con.execute("""
        SELECT strftime(month, '%Y-%m') AS month, round(sum(revenue_low) / 1e6, 2) AS low, round(sum(revenue) / 1e6, 2) AS middle, round(sum(revenue_high) / 1e6, 2) AS high,
               round(median(occupancy_low), 2) AS occ_low, round(median(occupancy), 2) AS occ, round(median(occupancy_high), 2) AS occ_high,
               (SELECT round(sum(f.booked::INT)) FROM former f WHERE f.month = m.month) AS former_nights, round(sum(nights_booked)) AS nights
        FROM est_listing_months m WHERE month <= (SELECT latest_run_date FROM est_run_dates) GROUP BY month ORDER BY month""").df())
    show("Status of active listings", con.execute("""
        SELECT status, count(*) AS listings, round(avg((nights_booked_ahead > 0)::INT), 2) AS booked_ahead, round(avg(nights_open_ahead)) AS nights_open_ahead
        FROM est_listing_use JOIN est_listings USING (listing_id) WHERE is_active GROUP BY 1 ORDER BY 2 DESC""").df())
    show("Dwellings listed whole", con.execute("""
        SELECT dwelling_frehm AS frehm, count(*) AS dwellings, round(avg(guest_share)) AS guests, round(avg(unsold_share)) AS unsold, round(avg(closed_share)) AS closed FROM dwelling_use GROUP BY 1 ORDER BY 1""").df())


if __name__ == "__main__":
    main()
