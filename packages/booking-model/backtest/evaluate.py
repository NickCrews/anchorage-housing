"""Scores ways to tell guests from hosts by whether they predict reviews they were not shown.

    pip install duckdb numpy pandas scipy
    python3 packages/booking-model/backtest/evaluate.py [path/to/anchorage_housing.duckdb]

Airbnb dates a guest's review by their checkout, so a review shows that the night before
was booked. Half of the reviews are hidden, the estimates are made with the other half, and
each is asked how likely every hidden review was. Then the halves are swapped.

A missing review says little, since most stays bring none. So a rule is scored on the
chance it gives each day of a review, and never on whether a night "was booked".
Only the product of the chance of a stay and the chance that it is reviewed shows in
the data, so the chances are relative to short closings, which are taken to be stays.
"""

from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pandas as pd
from scipy.optimize import minimize

from backtest import build, show

# `SHARED_CLOSING`, to score the rules without it.
SHARED = 0.75

POSTED = "CAST(created_at AT TIME ZONE 'UTC' AT TIME ZONE 'America/Anchorage' AS DATE)"

# A listing's oldest review stays, since it marks how far back its reviews are known.
SHOWN = f"""
CREATE OR REPLACE TABLE airbnb_reviews_shown AS
SELECT * FROM a.main.airbnb_reviews
WHERE hash(listing_id, {POSTED}) % 2 = {{half}} OR review_id IN (SELECT arg_min(review_id, created_at) FROM a.main.airbnb_reviews GROUP BY listing_id);
CREATE OR REPLACE VIEW airbnb_reviews AS SELECT * {{replace}} FROM airbnb_reviews_shown {{where}};
CREATE OR REPLACE TABLE airbnb_review_reads_shown AS
SELECT r.* REPLACE (CASE WHEN r.review_count <= s.n THEN 0 ELSE r.review_count END AS review_count)
FROM a.main.airbnb_review_reads r LEFT JOIN (SELECT listing_id, count(*) AS n FROM a.main.airbnb_reviews GROUP BY listing_id) s USING (listing_id);
CREATE OR REPLACE VIEW airbnb_review_reads AS SELECT * FROM airbnb_review_reads_shown {{where}};
"""

# One row per listing per past night whose next day could show a hidden review.
NIGHTS = f"""
WITH hidden AS (
  SELECT listing_id, {POSTED} AS day, any_value(stay_length) AS stay_length FROM a.main.airbnb_reviews
  WHERE review_id NOT IN (SELECT review_id FROM airbnb_reviews_shown) GROUP BY ALL
),
shown AS (SELECT DISTINCT listing_id, {POSTED} AS day FROM airbnb_reviews_shown),
known AS (
  SELECT r.listing_id, max(r.scrape_date) - 15 AS known_to,
         CASE WHEN count(v.review_id) >= max(r.review_count) THEN DATE '1970-01-01' ELSE min(v.created_at)::DATE + 1 END AS known_from
  FROM (SELECT listing_id, max(scrape_date) AS scrape_date, arg_max(review_count, scrape_date) AS review_count FROM a.main.airbnb_review_reads GROUP BY 1) r
  LEFT JOIN a.main.airbnb_reviews v USING (listing_id) GROUP BY r.listing_id
)
SELECT s.*, n.booked, l.listing_kind, d.booked_share, f.booked AS former, h.day IS NOT NULL AS found, h.stay_length,
       -- Whether a stay on the night would have to end the next day, and if not, why.
       CASE WHEN s.reviewed THEN 'inside a reviewed stay'
            WHEN s.available AND s.days_unread = 1 THEN 'open the day before'
            WHEN s.available THEN 'open days before'
            WHEN s.night_date - s.closed_on = s.closing_end_lead THEN 'end'
            WHEN s.night_date + 1 = s.closing_checkout THEN 'before a reviewed stay may have begun'
            ELSE 'inside a closing' END AS place
FROM est_night_states s
JOIN est_nights n USING (listing_id, night_date)
JOIN former f USING (listing_id, night_date)
JOIN est_listings l USING (listing_id)
JOIN known k ON k.listing_id = s.listing_id AND s.night_date + 1 BETWEEN k.known_from AND k.known_to
LEFT JOIN est_listing_demand d ON d.listing_id = s.listing_id
LEFT JOIN hidden h ON h.listing_id = s.listing_id AND h.day = s.night_date + 1
ANTI JOIN shown v ON v.listing_id = s.listing_id AND v.day = s.night_date + 1
WHERE s.is_past AND s.night_date >= (SELECT first_run_date FROM est_run_dates)
ORDER BY s.listing_id, s.night_date
"""

# A half that `SHOWN` matches with every review.
ALL = "hash(listing_id, " + POSTED + ") % 2"

READS = {
    "calendar": {"replace": "", "where": "WHERE false"},
    "dates": {"replace": "REPLACE (NULL AS stay_length)", "where": ""},
    "dates and lengths": {"replace": "", "where": ""},
}


def nights(reads, half):
    con = build(before=SHOWN.format(half=half, **READS[reads]))
    return con.execute(NIGHTS).df().assign(half=half), con.execute("SELECT listing_id, review_share FROM est_review_habit").df()


def log_loss(y, p):
    p = np.clip(p, 1e-7, 1 - 1e-6)
    return -np.where(y, np.log(p), np.log(1 - p))


def predict(n, booked):
    """The chance of a review after each night. Its rate is fitted for each place, since a stay of several nights ends on one of them."""
    y, habit = n.found.values, n.habit.values
    p = np.zeros(len(n))
    for place in n.place.unique():
        part = (n.place == place).values

        x, found = habit[part] * booked[part], y[part]

        def loss(w):
            q = np.clip(w[0] * x + w[1], 1e-7, 1 - 1e-6)
            slope = np.where(found, -1 / q, 1 / (1 - q))
            return log_loss(found, q).sum(), [(slope * x).sum(), slope.sum()]
        # The loss is convex, so where it starts does not matter.
        start = [0.5, max(found.mean() / 2, 1e-6)]
        w = minimize(loss, start, jac=True, method="L-BFGS-B", bounds=[(0, 5), (1e-7, 0.9)], options={"ftol": 1e-12, "maxiter": 500}).x
        p[part] = np.clip(w[0] * x + w[1], 1e-7, 1 - 1e-6)
    return p


def twice_error(gain, listings):
    """Two standard errors of a sum, with a listing's nights taken as alike."""
    by = pd.Series(np.asarray(gain)).groupby(np.asarray(listings)).sum()
    return 2 * np.sqrt(((by - by.mean()) ** 2).sum())


def up_to(n, limit):
    return ((n.state != "available") & ~n.under_min_stay.fillna(False).astype(bool) & (n.state != "unsold") & (n.closing_nights.fillna(0) <= limit)).values.astype(float)


def kind(n):
    """The kinds of closing `STAY_CHANCE` tells apart, for nights that end one."""
    size = n.closing_nights.fillna(0).astype(int)
    under, seen, part = (n[k].fillna(False).astype(bool) for k in ("under_min_stay", "seen_open", "is_part"))
    return pd.Series(np.select(
        [under, n.state == "unsold", size > 60, size > 14, size > 7, n.shared.astype(bool), part, seen & (n.closing_end_lead.fillna(-1) == size)],
        ["gap", "cutoff", "over 60 nights", "15 to 60", "8 to 14", "shared", "rest of a split closing", "closed the day before"], "short"), n.index)


def compare(data):
    base = data["calendar"]
    rules = {
        "no closing is a stay": (base, np.zeros(len(base))),
        "former: any 14 closed nights in a row": (base, base.former.values.astype(float)),
        "closings of up to 7 nights": (base, up_to(base, 7)),
        "closings of up to 14 nights": (base, up_to(base, 14)),
        "closings of up to 60 nights": (base, up_to(base, 60)),
        "a chance for each kind of closing": (base, np.where(base.shared & (base.state == "booked_observed"), base.kind_chance / SHARED, base.kind_chance)),
        "less for dates shared with the host's other listings": (base, base.kind_chance.values),
        "and late bookings": (base, base.booked.values),
        "and the dates of reviews": (data["dates"], data["dates"].booked.values),
        "and stay lengths (in use)": (data["dates and lengths"], data["dates and lengths"].booked.values),
    }
    losses = {name: log_loss(n.found.values, predict(n, booked)) for name, (n, booked) in rules.items()}
    zero = losses["closings of up to 7 nights"]
    before = zero
    rows = []
    for name, loss in losses.items():
        rows.append({"rule": name, "gain": round((zero - loss).sum()), "± 2 se": round(twice_error(zero - loss, base.listing_id)), "over the rule above": round((before - loss).sum()), "± 2 se ": round(twice_error(before - loss, base.listing_id))})
        before = loss
    show("Log likelihood of the hidden reviews, over that of the 7-night rule (higher is better)", pd.DataFrame(rows))


def rate_of(y, scale):
    """The rate r at which reviews y are likeliest, if each has the chance r * scale."""
    grid = np.linspace(0, 1.5, 301)
    return grid[np.argmin([log_loss(y, r * scale).sum() for r in grid])]


def chances(title, n):
    """The chances to copy into `STAY_CHANCE` and `SAME_DAY_PER_SHARE`, with 95% ranges over listings."""
    n = n[n.place.isin(["end", "open the day before"])].assign(kind=lambda x: kind(x).where(x.place == "end", "open"))
    groups = n.groupby("listing_id").indices
    ids = list(groups)
    rng = np.random.default_rng(0)
    draws = [np.concatenate([groups[ids[i]] for i in rng.integers(0, len(ids), len(ids))]) for _ in range(60)]
    # A shared closing's chance is relative to what it would have had alone.
    usual = np.where(n.kind == "shared", n.kind_chance / SHARED, 1)
    y, habit, kinds = n.found.values, n.habit.values * usual, n.kind.values
    share = n.booked_share.fillna(0).values

    def fit(at, name):
        at = at[kinds[at] == name]
        return rate_of(y[at], habit[at])
    every = np.arange(len(n))
    base, bases = fit(every, "short"), [fit(d, "short") for d in draws]
    rows = []
    for name in ["short", "closed the day before", "8 to 14", "15 to 60", "over 60 nights", "gap", "cutoff", "rest of a split closing", "shared"]:
        if not (kinds == name).any():
            continue
        spread = [fit(d, name) / b for d, b in zip(draws, bases)]
        rows.append({"closing": name, "closings": (kinds == name).sum(), "reviewed": round(y[kinds == name].mean(), 3), "chance": round(fit(every, name) / base, 2), "from": round(np.quantile(spread, 0.025), 2), "to": round(np.quantile(spread, 0.975), 2), "the site's": round((n.kind_chance / usual)[n.kind == name].mean(), 2)})
    show(title, pd.DataFrame(rows))

    # A stay booked after the last run before its first night has at most two nights read open the day before.
    labels = n.stay_length[(n.kind == "open") & n.stay_length.notna()]
    nights_each = np.where(labels == "one-night", 1, 2).mean()

    def same_day(at):
        at = at[kinds[at] == "open"]
        return nights_each * rate_of(y[at], habit[at] * share[at])
    spread = [same_day(d) / b for d, b in zip(draws, bases)]
    show("Bookings after the last run before the night, per unit of the listing's booked share (`SAME_DAY_PER_SHARE`)", pd.DataFrame([{"nights": (kinds == "open").sum(), "reviewed": round(y[kinds == "open"].mean(), 3), "estimate": round(same_day(every) / base, 3), "from": round(np.quantile(spread, 0.025), 3), "to": round(np.quantile(spread, 0.975), 3)}]))


def by_group(n):
    """Whether the estimates predict the hidden reviews of each group of nights."""
    n = n.assign(expected=predict(n, n.booked.values), kind=kind(n).where(n.place == "end", n.place))
    groups = {"night": n.kind, "month": n.night_date.dt.strftime("%Y-%m"), "listing": n.listing_kind, "days unread, open nights": n.days_unread.clip(upper=8).where(n.available)}
    show("Hidden reviews found, and expected by the estimates in use", pd.DataFrame([
        {"by": by, "group": g, "nights": m.sum(), "found": int(n.found[m].sum()), "expected": round(n.expected[m].sum()), "± 2 se": round(twice_error((n.found - n.expected)[m], n.listing_id[m]))}
        for by, labels in groups.items() for g in sorted(labels.dropna().unique()) for m in [(labels == g).values]]))


def lengths(n):
    n = n[(n.place == "end") & ~n.available & n.found & n.stay_length.notna() & n.seen_open & ~n.is_part.fillna(False).astype(bool) & ~n.under_min_stay.fillna(False).astype(bool)]
    sizes = pd.cut(n.closing_nights, [0, 1, 3, 6, 8, 14, 1000], labels=["1", "2-3", "4-6", "7-8", "9-14", "15+"])
    show("Airbnb's label for the stay, by the nights in the closing it ended", pd.crosstab(sizes, n.stay_length).reindex(columns=["one-night", "few-nights", "about-a-week", "over-a-week"]).reset_index())


def main():
    with ThreadPoolExecutor(3) as pool:
        # No review is in half 2, so it hides them all.
        runs = [*((r, h) for r in READS for h in (0, 1)), ("calendar", 2), ("dates and lengths", ALL)]
        made = dict(zip(runs, pool.map(lambda x: nights(*x), runs)))
    # Every rule is scored with the same review habits, so that a gain is about bookings.
    habits = {h: made["dates and lengths", h][1].set_index("listing_id").review_share for h in (0, 1)}
    data = {r: pd.concat([made[r, h][0].assign(habit=lambda n: n.listing_id.map(habits[h]).fillna(habits[h].mean())) for h in (0, 1)], ignore_index=True) for r in READS}
    use = data["dates and lengths"]
    habit = made["dates and lengths", ALL][1].set_index("listing_id").review_share
    everything = made["calendar", 2][0].assign(habit=lambda n: n.listing_id.map(habit).fillna(habit.mean()))
    print(f"{int(use.found.sum()):,} hidden reviews of {use[use.found].listing_id.nunique():,} listings, over {len(use) // 2:,} nights of {use.listing_id.nunique():,} listings from {use.night_date.min():%Y-%m-%d} to {use.night_date.max():%Y-%m-%d}")
    compare(data)
    chances("Chance that each kind of closing was a stay, on all reviews", everything)
    chances("The same for closings no shown review ended, with the shown ones splitting closings", use)
    by_group(use)
    lengths(everything)


if __name__ == "__main__":
    main()
