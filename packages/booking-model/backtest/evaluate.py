"""Scores rules for telling stays from the host's own closings, on listings and weeks they were not fitted to.

    pip install duckdb numpy pandas scipy
    python3 packages/booking-model/backtest/evaluate.py [path/to/anchorage_housing.duckdb]

The eval set has one row per closing: what was known about it, and whether the
listing got a review on the day the closing ends. Guests often post on the day
they check out, and hosts' closings bring no reviews, so a rule that knows the
stays predicts the reviews better. Most stays bring no review that day, so a
missing one says little, and rules are scored on the chance they give each outcome:

    chance of a review that day = 1 - (1 - usual)(1 - rate * likelihood)

- `usual`: the listing's reviews on nearby days no closing ends
- `rate`: the chance that a stay brings a review that day, fitted for each rule
- `likelihood`: the rule's chance that the closing was a stay

Only rate * likelihood shows in the data. `REFERENCE` closings, the surest stays,
are taken to be stays, so likelihoods are relative to theirs.
"""

import numpy as np
import pandas as pd
from scipy.optimize import minimize

from backtest import build, show

# Days either side of a closing's end that show how often the listing is reviewed anyway.
NEARBY = 10
# Airbnb shows a guest's review once the host has reviewed them too, or after this many days.
HIDDEN_DAYS = 14
FOLDS = 5
# Later weeks are predicted from the ones before.
LATER = "2026-11-15"

CLOSINGS = """
WITH closings AS (
  SELECT h.listing_id, h.closed_on, h.seen_open, h.closing_nights AS nights, min(h.night_date) AS first_night, max(h.night_date) + 1 AS checkout,
         any_value(h.under_min_stay) AS under_min, any_value(h.closing_end_lead) AS end_lead, any_value(coalesce(n.notice_days, 0)) AS notice_days,
         any_value(s.stay_chance) AS stay_chance, avg(f.booked::INT) >= 0.5 AS former
  FROM est_night_history h JOIN est_night_states s USING (listing_id, night_date) JOIN former f USING (listing_id, night_date) LEFT JOIN est_listing_notice n USING (listing_id)
  WHERE NOT h.available
  GROUP BY h.listing_id, h.closed_on, h.seen_open, h.closing_nights, h.closing_end_lead
),
-- One listing's reviews are known back to its oldest one stored, or to the start if all of them are.
known AS (
  SELECT r.listing_id, max(r.scrape_date) AS read_on,
         CASE WHEN count(DISTINCT v.review_id) >= any_value(r.review_count) THEN DATE '2000-01-01' ELSE min(v.created_at)::DATE + 1 END AS known_from
  FROM airbnb_review_reads r LEFT JOIN airbnb_reviews v USING (listing_id) GROUP BY r.listing_id
),
posted AS (
  SELECT DISTINCT listing_id, (created_at AT TIME ZONE 'UTC' AT TIME ZONE 'America/Anchorage')::DATE AS day FROM airbnb_reviews
),
ends AS (SELECT DISTINCT listing_id, checkout AS day FROM closings),
near AS (
  SELECT c.listing_id, c.checkout, count(*) AS days, count(p.day) AS posts
  FROM (SELECT DISTINCT listing_id, checkout FROM closings) c
  CROSS JOIN (SELECT unnest(range(-{near}, {near} + 1))::INT AS offs)
  JOIN known k ON k.listing_id = c.listing_id AND c.checkout + offs BETWEEN k.known_from AND k.read_on - {hidden} - 1
  LEFT JOIN posted p ON p.listing_id = c.listing_id AND p.day = c.checkout + offs
  WHERE NOT EXISTS (FROM ends e WHERE e.listing_id = c.listing_id AND e.day = c.checkout + offs)
  GROUP BY ALL
)
SELECT c.*, l.listing_kind, c.first_night - c.closed_on AS lead, coalesce(near.days, 0) AS near_days, coalesce(near.posts, 0) AS near_posts,
       p.day IS NOT NULL AS reviewed, count(*) OVER (PARTITION BY c.listing_id, c.closed_on) AS closed_together
FROM closings c
JOIN est_listings l USING (listing_id)
JOIN known k ON k.listing_id = c.listing_id AND c.checkout BETWEEN k.known_from AND k.read_on - {hidden} - 1
LEFT JOIN near ON near.listing_id = c.listing_id AND near.checkout = c.checkout
LEFT JOIN posted p ON p.listing_id = c.listing_id AND p.day = c.checkout
WHERE c.checkout > (SELECT first_run_date FROM est_run_dates)
""".replace("{near}", str(NEARBY)).replace("{hidden}", str(HIDDEN_DAYS))


def eval_set(con):
    c = con.execute(CLOSINGS).df()
    # Several closings can end on one day only if the runs saw them apart; the longest is kept.
    c = c.sort_values("nights").drop_duplicates(["listing_id", "checkout"], keep="last").reset_index(drop=True)
    everyone = c.near_posts.sum() / c.near_days.sum()
    # Ten days of the average listing steady the estimate for a listing with few days to go on.
    c["usual"] = (c.near_posts + 10 * everyone) / (c.near_days + 10)
    c["reviewed"] = c.reviewed.astype(float)
    return c


def reference(c):
    return c.seen_open & ~c.under_min & c.nights.between(2, 6) & (c.lead >= 3) & (c.end_lead > c.notice_days)


def chance(usual, brought):
    return np.clip(1 - (1 - usual) * (1 - brought), 1e-6, 1 - 1e-6)


def log_loss(y, p):
    return -(y * np.log(p) + (1 - y) * np.log(1 - p))


def too_short(c):
    return c.under_min | at_cutoff(c)


def at_cutoff(c):
    return c.seen_open & (c.end_lead <= c.notice_days)


def kind(c):
    """The kinds of closing `STAY_CHANCE` tells apart."""
    day_before = c.seen_open & (c.lead == 1) & (c.nights <= 7)
    return pd.Series(np.select([c.under_min, at_cutoff(c), c.nights > 60, c.nights > 14, c.nights > 7, day_before], ["gap", "cutoff", "over 60 nights", "15 to 60", "8 to 14", "closed the day before"], "short"), c.index)


def up_to(nights):
    return lambda c: pd.Series(np.where(too_short(c) | (c.nights > nights), "host", "stay"), c.index)


def features(c):
    out, came = pd.to_datetime(c.checkout).dt.dayofweek, pd.to_datetime(c.first_night).dt.dayofweek
    length = np.log2(c.nights)
    return pd.DataFrame({
        "constant": 1, "gap": c.under_min, "cutoff": at_cutoff(c), "one night": c.nights == 1, "log nights": length, "over 8": (length - 3).clip(0), "over 64": (length - 6).clip(0),
        "first read": ~c.seen_open, "closed the day before": c.seen_open & (c.lead == 1), "log lead": np.where(c.seen_open, np.log2(c.lead.clip(1)), 0),
        "others closed with it": np.log2(c.closed_together), "ends Saturday": out == 5, "ends Sunday": out == 6, "ends midweek": out.isin([1, 2]), "starts Friday": came == 4,
    }, index=c.index).astype(float)


class Classes:
    """Sorts closings into classes and fits how often each brings a review. Those in `never` are taken to bring none."""

    def __init__(self, label, never=()):
        self.label, self.never = label, never

    def fit(self, c):
        labels = self.label(c)
        self.rates = {}
        for name in pd.unique(labels):
            m = (labels == name).values
            y, u = c.reviewed.values[m], c.usual.values[m]
            grid = np.linspace(0, 0.8, 161)
            self.rates[name] = 0.0 if name in self.never else grid[np.argmin([log_loss(y, chance(u, r)).sum() for r in grid])]
        return self

    def brought(self, c):
        return self.label(c).map(self.rates).fillna(0).values.astype(float)


class Shipped:
    """The likelihoods the site uses, times one fitted rate."""

    def fit(self, c):
        grid = np.linspace(0, 0.8, 161)
        self.rate = grid[np.argmin([log_loss(c.reviewed.values, chance(c.usual.values, r * c.stay_chance.values)).sum() for r in grid])]
        return self

    def brought(self, c):
        return self.rate * c.stay_chance.values


class Logistic:
    """Likelihood from a logistic regression on `features`, times the rate of the reference closings."""

    def fit(self, c):
        X, y, u = features(c).values, c.reviewed.values, c.usual.values
        self.rate = Classes(kind).fit(c[reference(c)]).rates["short"]

        def loss(w):
            s = 1 / (1 + np.exp(-np.clip(X @ w, -30, 30)))
            p = chance(u, self.rate * s)
            slope = -(y / p - (1 - y) / (1 - p)) * (1 - u) * self.rate * s * (1 - s)
            shrink = np.r_[0, w[1:]]
            return log_loss(y, p).sum() + shrink @ shrink / 2, X.T @ slope + shrink

        self.w = minimize(loss, np.zeros(X.shape[1]), jac=True, method="L-BFGS-B").x
        return self

    def brought(self, c):
        return self.rate / (1 + np.exp(-np.clip(features(c).values @ self.w, -30, 30)))


RULES = {
    "no closing is a stay": Classes(lambda c: pd.Series("host", c.index), ["host"]),
    "every closing is a stay": Classes(lambda c: pd.Series("stay", c.index)),
    "former: any 14 closed nights in a row": Classes(lambda c: pd.Series(np.where(c.former, "stay", "host"), c.index), ["host"]),
    "up to 7 nights": Classes(up_to(7), ["host"]),
    "up to 14 nights": Classes(up_to(14), ["host"]),
    "up to 60 nights": Classes(up_to(60), ["host"]),
    "a chance for each kind": Classes(kind),
    "the site's chances": Shipped(),
    "logistic regression": Logistic(),
}
BASELINE = "up to 7 nights"


def twice_error(gain, listings):
    """Two standard errors of a sum, with a listing's closings taken as alike."""
    by = pd.Series(gain).groupby(listings).sum()
    return 2 * np.sqrt(((by - by.mean()) ** 2).sum())


def compare(c):
    listing = pd.factorize(c.listing_id)[0]
    fold = np.random.default_rng(0).integers(0, FOLDS, listing.max() + 1)[listing]
    later = (pd.to_datetime(c.checkout) >= LATER).values
    y, usual = c.reviewed.values, c.usual.values
    losses = {}
    for name, rule in RULES.items():
        p = np.zeros(len(c))
        for f in range(FOLDS):
            p[fold == f] = chance(usual[fold == f], rule.fit(c[fold != f]).brought(c[fold == f]))
        losses[name] = log_loss(y, p), log_loss(y[later], chance(usual[later], rule.fit(c[~later]).brought(c[later])))
    rows = []
    for name, (held_out, weeks) in losses.items():
        gain, gain_later = losses[BASELINE][0] - held_out, losses[BASELINE][1] - weeks
        rows.append({"rule": name, "listings held out": round(gain.sum()), "± 2 se": round(twice_error(gain, listing)), "later weeks": round(gain_later.sum()), "± 2 se ": round(twice_error(gain_later, listing[later]))})
    show(f"Log likelihood gained over '{BASELINE}' (higher is better)", pd.DataFrame(rows))


def chances(c):
    """Each kind's chance of being a stay, relative to a short closing, with a 95% range over listings."""
    fit = Classes(kind).fit(c).rates
    groups = [g.index.values for _, g in c.groupby("listing_id")]
    rng = np.random.default_rng(0)
    draws = []
    for _ in range(100):
        rates = Classes(kind).fit(c.loc[np.concatenate([groups[i] for i in rng.integers(0, len(groups), len(groups))])]).rates
        draws.append({k: r / rates["short"] for k, r in rates.items()})
    draws = pd.DataFrame(draws)
    k = kind(c)
    show("Chance that each kind of closing was a stay", pd.DataFrame([{
        "closing": name, "closings": (k == name).sum(), "reviewed that day": round(c.reviewed[k == name].mean(), 3), "usual day": round(c.usual[k == name].mean(), 3),
        "chance": round(fit[name] / fit["short"], 2), "from": round(draws[name].quantile(0.025), 2), "to": round(draws[name].quantile(0.975), 2), "the site's": c.stay_chance[k == name].mean().round(2),
    } for name in ["short", "closed the day before", "8 to 14", "15 to 60", "over 60 nights", "gap", "cutoff"]]))


def by_group(c):
    """Whether the site's chances predict the reviews of each group of closings."""
    rate = Shipped().fit(c).rate
    expected = chance(c.usual.values, rate * c.stay_chance.values)
    nights = pd.cut(c.nights, [0, 1, 2, 4, 7, 14, 28, 60, 1000], labels=["1", "2", "3-4", "5-7", "8-14", "15-28", "29-60", "61+"]).astype(str)
    groups = {"nights": nights, "month": pd.to_datetime(c.checkout).dt.strftime("%Y-%m"), "kind of listing": c.listing_kind, "first read": np.where(c.seen_open, "seen to close", "already closed")}
    rows = [{"by": by, "group": g, "closings": m.sum(), "reviewed": int(c.reviewed[m].sum()), "expected": round(expected[m].sum()), "± 2 se": round(twice_error((c.reviewed - expected)[m].values, c.listing_id[m].values))}
            for by, labels in groups.items() for g in sorted(pd.unique(labels)) for m in [np.asarray(labels == g)]]
    show(f"Closings reviewed on the day they ended, and expected (a stay is, {rate:.1%} of the time)", pd.DataFrame(rows))


def lengths(con, c):
    con.register("closings", c[~c.under_min])
    show("Airbnb's label for the stay, on reviews from the day a closing ended", con.execute("""
        SELECT CASE WHEN nights = 1 THEN ' 1' WHEN nights <= 3 THEN ' 2-3' WHEN nights <= 6 THEN ' 4-6' WHEN nights <= 8 THEN ' 7-8' WHEN nights <= 14 THEN ' 9-14' ELSE '15+' END AS nights,
               count(*) FILTER (WHERE stay_length = 'one-night') AS "one night", count(*) FILTER (WHERE stay_length = 'few-nights') AS "a few nights",
               count(*) FILTER (WHERE stay_length = 'about-a-week') AS "about a week", count(*) FILTER (WHERE stay_length = 'over-a-week') AS "over a week"
        FROM closings c JOIN airbnb_reviews r ON r.listing_id = c.listing_id AND (r.created_at AT TIME ZONE 'UTC' AT TIME ZONE 'America/Anchorage')::DATE = c.checkout::DATE
        WHERE seen_open AND stay_length IS NOT NULL GROUP BY 1 ORDER BY 1""").df())


def main():
    con = build()
    c = eval_set(con)
    print(f"{len(c):,} closings of {c.listing_id.nunique():,} listings that ended {c.checkout.min():%Y-%m-%d} to {c.checkout.max():%Y-%m-%d}; {int(c.reviewed.sum()):,} were reviewed that day")
    compare(c)
    chances(c)
    by_group(c)
    lengths(con, c)


if __name__ == "__main__":
    main()
