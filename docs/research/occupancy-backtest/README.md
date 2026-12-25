# Which closed nights did guests book? A backtest

Measured on the runs of 2026-09-24 to 2026-12-23, on the published database, and on
41,893 reviews read on 2026-12-25 (the newest 24 of each active listing).
[evaluate.py](../../../packages/booking-model/backtest/evaluate.py) compares rules by the dates of reviews, and
[backtest.py](../../../packages/booking-model/backtest/backtest.py) runs the other tests. Both run the site's own SQL.
Figures marked † came from one-off queries on the same data.

```sh
pip install duckdb numpy pandas scipy
python3 packages/booking-model/backtest/evaluate.py
python3 packages/booking-model/backtest/backtest.py
```

**Goal:** test the site's estimates of bookings, occupancy and earnings
against evidence they do not use, and replace the parts that fail.

**Summary:** Three rules were tried.

1. The **former rule** called any unbroken stretch of up to 14 closed nights booked.
   It took gaps for bookings and back-to-back stays for host closings.
2. The **7-night rule** read which nights closed together, and called closings of up to 7
   nights booked. It fixed both, but long closings turned out to be stays too often to
   count as none.
3. The rule in use gives each closing a **chance** of being a stay, by its length and
   how it closed. It predicts the reviews of listings it was not fitted to best of
   the simple rules, and a logistic regression does not beat it on later weeks.

## What was wrong

| Problem in the former rule | Effect | Now |
| --- | --- | --- |
| Back-to-back stays form one long closed stretch | busy listings read as closed by their hosts | nights that closed between the same two runs are one closing; its length is what counts |
| Nights too few for the minimum stay close by themselves (gaps, notice cutoffs) | counted as bookings | unsold, with a small chance for gaps |
| Some listings shut each night a day or more ahead | counted as "observed" bookings, even in the low estimate | a listing's cutoff is found from its own nights, and closings inside it are unsold |
| Runs up to 10 days apart miss late bookings | a quarter to a third of those nights' bookings missed (test 2) | a night last read open counts as its chance of a late booking |
| The high estimate counted every closed night | seasons off and long-term tenants read as guests | closings of up to 60 nights |

## Test 1: the dates of reviews

Many guests review a stay on the day they check out, and a host's closing brings no
review. So the **eval set** has one row per closing: what was known about it, and
whether the listing got a review on the day it ended. 13,665 closings of 1,771
listings ended 2026-09-26 to 2026-12-10, and 3,817 were reviewed that day.

A missing review says little, since most stays bring none that day. So a rule is
scored on the chance it gives each outcome (log likelihood), with one fitted rate
at which stays are reviewed, and the listing's reviews on nearby days as the usual level.

Reviews from the last 14 days before they were read are left out: Airbnb hides a
guest's review until the host reviews them too or 14 days pass. Closings from
the last four days brought a third of the reviews expected, and those from the week before 60%.

### Which rule predicts best

Gain over the 7-night rule, ± 2 SE clustered by listing. "Held out" is five-fold by
listing; "later weeks" is fitted before 2026-11-15 and scored after.

| Rule | Listings held out | Later weeks |
| --- | --- | --- |
| no closing is a stay | −6,172 ± 548 | −1,983 ± 237 |
| former rule | −345 ± 207 | −77 ± 87 |
| up to 7 nights | 0 | 0 |
| up to 14 nights | +402 ± 100 | +113 ± 51 |
| up to 60 nights | +544 ± 122 | +155 ± 64 |
| **a chance for each kind** (in use) | **+671 ± 116** | **+204 ± 59** |
| logistic regression on 14 features | +757 ± 126 | +208 ± 67 |

The regression adds weekdays, lead time and what else closed that day. Its gain on
held-out listings does not carry to later weeks, so the simpler rule is used. Splitting the
kinds further (one night apart from 2 to 7, 15 to 28 from 29 to 60, already closed
from seen to close) gained nothing †.

### The chances

| Kind of closing | Closings | Reviewed that day | Usual day | Chance (95%) | Used |
| --- | --- | --- | --- | --- | --- |
| up to 7 nights | 7,055 | 37.9% | 3.9% | 1 (by definition) | 1 |
| the same, closed the day before it began | 2,267 | 29.6% | 3.8% | 0.75 (0.70–0.83) | 0.75 |
| 8 to 14 | 893 | 25.8% | 2.6% | 0.68 (0.61–0.77) | 0.7 |
| 15 to 60 | 556 | 19.1% | 2.1% | 0.49 (0.42–0.58) | 0.5 |
| over 60 | 26 | 7.7% | 1.6% | 0.18 (0.00–0.56) | 0 |
| under the minimum stay | 2,413 | 5.5% | 2.5% | 0.10 (0.07–0.13) | 0.1 |
| at the listing's notice cutoff | 455 | 0.2% | 2.2% | 0.00 | 0 |

Only the product of chance and review rate shows in the data. The chances take
the surest kind to be stays always, and every kind of stay to be reviewed equally often.

With these, the reviews expected match those that came in every month and at every
length. They do not for hotels and hostels (60 came, 131 ± 32 expected) or rooms (228
and 291 ± 46): either their guests review less on the day, or more of their
closings are not Airbnb guests.

### Long closings are single long stays

A long closing that ends with a review could be a short stay at the end of a host's closing.
Airbnb labels two thirds of reviews with the length of the stay, and says it is not:

| Closing seen to close | One night | A few nights | About a week | Over a week |
| --- | --- | --- | --- | --- |
| 1 night | 345 | 137 | 2 | 3 |
| 2–3 | 17 | 695 | 17 | 10 |
| 4–6 | 2 | 335 | 26 | 14 |
| 7–8 | 0 | 5 | 84 | 4 |
| 9–14 | 0 | 2 | 23 | 31 |
| 15+ | 0 | 0 | 2 | 34 |

### Review counts, a coarser test

Before reviews had dates, the change in each listing's `review_count` between runs was regressed on the
closings that ended 1 to 15 days before. It gave closings of 8 to 14 nights 0.16 ± 0.11
reviews each and longer ones none, against 0.60 ± 0.07 for 2 to 3 nights, and the
7-night limit came from that. Reviews spread over two weeks and overlap with those of
the next stays, so that test had little to say about rare long closings. It ends on
2026-11-30, when Airbnb's search stopped sending counts.

## Test 2: hidden runs

Real runs are hidden, everything is estimated again, and the nights booked are
compared with the estimate that saw every run.

| Hidden | Former rule | No allowance | With it |
| --- | --- | --- | --- |
| October, a run every 4 or 5 days | −9% | −9% | +1% |
| October, one 10-day gap | −27% | −20% | +4% |
| December, a run every 4 or 5 days | −11% | −10% | +1% |
| December, one 10-day gap | −30% | −21% | +6% |

The allowance fixes totals and slightly overshoots. It makes a single listing's
error a little larger (0.58 to 0.65 nights in October's gap), since it cannot
say which listing got the guest.

## Test 3: prices

1,206 quotes were made on the last run before their check-in night was booked. They
average 1.004 of the listing's median quote for the month (median 1.000), so
booked nights are not priced above or below the rate used. No quote's breakdown
has a cleaning fee †.

**Long stays are discounted.** The same first night was quoted for 3, 10, 20 and 30
nights at 170 random listings on 2026-12-25 †. Per night, against the 3-night quote:

| Nights | Listings | Mean ± SE | Middle half |
| --- | --- | --- | --- |
| 10 | 146 | 0.84 ± 0.01 | 0.76–0.90 |
| 20 | 138 | 0.82 ± 0.01 | 0.74–0.90 |
| 30 | 126 | 0.71 ± 0.01 | 0.61–0.80 |

So nights in closings of 7 or more count at 0.84 of the price and 28 or more at 0.72, unless the
listing's minimum stay is that long and its own quotes already carry the discount.

## What each month gives

| Month | Low | Middle | High | Typical occupancy (low, middle, high) | Nights: former, 7-night, now |
| --- | --- | --- | --- | --- | --- |
| October | $1.79M | $4.97M | $6.38M | 7%, 41%, 47% | 15,506, 16,728, 21,207 |
| November | $1.78M | $4.16M | $5.19M | 7%, 33%, 37% | 11,458, 13,115, 17,798 |

The 7-night rule put the middle at $4.19M and $3.36M.

## Listings with no bookings

402 of the 2,278 active listings had no night in the last 90 that was at least as likely as
not to be booked. They are not mostly abandoned:

- 251 were closed by their hosts on more than half of the nights. 76% of those had a
  booking ahead.
- 151 were mostly open. 44% had a booking ahead.
- A listing that leaves Airbnb's search stops being active, so abandoned ones are mostly
  already out. A host who forgot an open calendar looks the same as one nobody books.

So the site gives a listing a status next to its occupancy, and splits a
dwelling's nights between guests, unsold and closed. FREH's two tests are
thresholds on that split:

| Dwellings listed whole | Dwellings | Guests | Unsold | Closed |
| --- | --- | --- | --- | --- |
| mainly short-term rentals (FREHM) | 963 | 48% | 41% | 12% |
| not | 812 | 9% | 53% | 38% |

## What is not settled

- **The level.** If some closings of up to 7 nights are the host's, every chance is
  too high by the same share. Reviews cannot tell.
- **Whether long-staying guests review as often.** If less, the chances for long closings are too low.
- **Listings closed all month.** A long closing adds the same chance to nights booked and
  nights offered, so a listing with nothing else reads 100% occupied: if it was a
  stay, every night offered sold. 128 of 2,358 listings read over 95% in November,
  some of them for this reason. Their earnings are not affected.
- **Summer.** All of this is fall and early winter. Run it again after a summer.
- **Hotels, hostels and rooms** read high if their closings are guests of other sites. Any
  Vrbo booking that closes the Airbnb calendar counts as an Airbnb booking.
- **Double counting.** Entire-home listings show 48,694 booked nights, their
  dwellings 46,875: 3.9% more, from combos and homes listed twice. Totals by
  listing are not corrected.
- **The total.** The only outside figure found is the Muni's estimate that a short-term
  rental tax would raise about $450,000 per 1%
  ([ADN, 2026-12-20](https://www.adn.com/alaska-news/anchorage/2026/12/20/while-anchorage-has-many-revenue-options-formal-proposals-have-been-slow-to-emerge/)),
  so about $45M a year of sales on all platforms, presumably with fees. October and November
  alone come to $9.1M here, on Airbnb and without fees. Stays of 30 days or more, which
  the room tax leaves out, explain some of it. If summer months are much larger, as is likely, a year
  would come out above $45M. That may be growth or untaxed sales, or it may mean
  these estimates are high.
- **What each guest does.** Some guests may always review on the day they leave. Reviewers are not
  recorded, and only 4% of those in a sample appeared twice †, so there is little to learn from it.
