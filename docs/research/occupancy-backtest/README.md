# Which closed nights did guests book? A backtest

Measured on the published database of 2026-12-25: 58 runs from 2026-09-24, and 41,949
reviews of 2,110 listings, 28,329 of them with a stay length.
[evaluate.py](../../../packages/booking-model/backtest/evaluate.py) compares rules by the reviews hidden from them, and
[backtest.py](../../../packages/booking-model/backtest/backtest.py) runs the other tests. Both run the site's own SQL.
Figures marked † came from one-off queries on the same data.

```sh
pip install duckdb numpy pandas scipy
python3 packages/booking-model/backtest/evaluate.py
python3 packages/booking-model/backtest/backtest.py
```

**Goal:** test the site's estimates of bookings, occupancy and earnings
against evidence they do not use, and replace the parts that fail.

**Summary:** Three kinds of rule were tried.

1. The **former rule** called any unbroken stretch of up to 14 closed nights booked.
   It took gaps for bookings and back-to-back stays for host closings.
2. The **7-night rule** read which nights closed together, and called closings of up to 7
   nights booked. It fixed both, but long closings turned out to be stays too often to
   count as none.
3. The **model in use** gives each closing a chance of being a stay, and then reads the
   reviews: when a guest left, how long they stayed, and that no review came. It
   predicts hidden reviews best.

## What was wrong

| Problem in the former rule | Effect | Now |
| --- | --- | --- |
| Back-to-back stays form one long closed stretch | busy listings read as closed by their hosts | nights that closed between the same two runs are one closing; its length is what counts |
| Nights too few for the minimum stay close by themselves (gaps, notice cutoffs) | counted as bookings | unsold, with a small chance for gaps |
| Some listings shut each night a day or more ahead | counted as "observed" bookings, even in the low estimate | a listing's cutoff is found from its own nights, and closings inside it are unsold |
| Runs up to 10 days apart miss late bookings | up to 30% of those nights' bookings missed (test 2) | a night last read open counts as its chance of a late booking |
| The high estimate counted every closed night | seasons off and long-term tenants read as guests | closings of up to 60 nights |

## What a review says

- **When the guest left.** Reviews are dated the day of checkout in most cases: they
  gather on the day a closing ends, 38.8% of short closings against about 4% on a usual day.
- **How long they stayed.** Two thirds carry Airbnb's label for it. Closings seen to close, by the label
  of the review on the day they ended:

  | Closing | One night | A few nights | About a week | Over a week |
  | --- | --- | --- | --- | --- |
  | 1 night | 331 | 138 | 2 | 3 |
  | 2–3 | 17 | 692 | 17 | 8 |
  | 4–6 | 2 | 330 | 26 | 13 |
  | 7–8 | 0 | 6 | 85 | 3 |
  | 9–14 | 0 | 2 | 24 | 29 |
  | 15+ | 0 | 0 | 2 | 33 |

  So "a few" is 2 to 6 nights, "about a week" 7 to 10, and "over a week" more. The step between
  the last two is the least certain: only a handful of closings that can only be one stay fall near it †.
  Long closings that end with a review are single long stays, not short ones at the end of a host's closing.
- **Nothing, for two weeks.** Airbnb hides a guest's review until the host reviews them
  too or 14 days pass. Closings from the last four days brought a third of the
  reviews expected. So a missing review counts only after that.

## Test 1: hidden reviews

The model reads reviews, so they cannot also be its test. Half of the reviews are
hidden, everything is estimated from the rest, and each hidden one is
scored by the chance the estimate gave that a stay ended that day (log likelihood). Then the
halves swap. 6,004 hidden reviews of 1,244 listings fall on 158,020 nights
of 2,189 listings from 2026-09-25 to 2026-12-09.

| Rule | Gain over the 7-night rule (± 2 SE) | Over the rule above |
| --- | --- | --- |
| no closing is a stay | −962 ± 165 | |
| former rule | −429 ± 141 | +534 ± 112 |
| up to 7 nights | 0 | +429 ± 141 |
| up to 14 nights | +188 ± 67 | +188 ± 67 |
| up to 60 nights | +141 ± 84 | −47 ± 64 |
| a chance for each kind of closing | +311 ± 77 | +169 ± 42 |
| less for closings shared with the host's other listings | +326 ± 78 | +15 ± 10 |
| and late bookings | +867 ± 146 | +541 ± 122 |
| and the dates of reviews | +1,074 ± 137 | +207 ± 68 |
| **and stay lengths** (in use) | **+1,181 ± 143** | **+108 ± 24** |

### The chances

Fitted on all reviews:

| Kind of closing | Closings | Reviewed that day | Chance (95%) | Used |
| --- | --- | --- | --- | --- |
| up to 7 nights | 6,677 | 38.8% | 1 (by definition) | 1 |
| the same, closed the day before it began | 1,844 | 30.6% | 0.76 (0.71–0.82) | 0.75 |
| the same, shared with another listing of the host | 784 | 22.8% | 0.78 (0.65–0.86) | × 0.75 |
| 8 to 14 | 887 | 25.5% | 0.66 (0.60–0.73) | 0.7 |
| 15 to 60 | 551 | 18.9% | 0.50 (0.42–0.58) | 0.5 |
| over 60 | 25 | 8.0% | 0.22 (0.00–0.61) | 0 |
| under the minimum stay | 2,424 | 5.7% | 0.15 (0.12–0.19) | 0.15 |
| at the listing's notice cutoff | 460 | 0.2% | 0.01 (0.00–0.04) | 0 |
| what a reviewed stay leaves of a closing | 587 | 11.4% | 0.48 (0.39–0.62) | 0.5 |

Of nights still open the day before (39,084), 1.6% were followed by a review: 0.25
(0.22–0.28) of a booking per unit of the listing's own booked share.

Only the product of chance and review rate shows in the data. The chances take
the surest kind to be stays always, and every kind of stay to be reviewed equally often.

With these, the hidden reviews expected match those found for every kind of night. They
miss for some other groups:

| Group | Found | Expected (± 2 SE) | Likely reason |
| --- | --- | --- | --- |
| hotels and hostels | 100 | 158 ± 37 | their guests review less on the day, or more of their closings are not Airbnb guests |
| September | 631 | 542 ± 56 | not known: more guests, or guests who review more |
| October | 2,718 | 2,558 ± 129 | the same |
| November | 2,063 | 2,206 ± 112 | the same, the other way |
| nights last read open 6 or more days before | 222 | 313 | late bookings are put a little high after long gaps, as in test 2 |

### Signals that were tried and left out †

| Signal | Found |
| --- | --- |
| The listing's past stay lengths | no gain. Long closings of listings that often host long stays fit a factor of 0.85 (0.59–1.14) |
| How far ahead a closing came, beyond the day before | no gain (−4.7 ± 11.5) |
| Weekend or weekday, whole weeks, exactly the minimum stay | no gain |
| No review came after an open night that a later review ends a stretch of | 30 worse if it lowers the chance of a late booking |
| Four or more stretches closing between two daily runs | 51 closings, factor 0.16 (0–0.56), gain 4.2 ± 5.6: likely hosts editing calendars, but too few to use |
| Ending at a month's end, over 7 nights | 139 closings, factor 0.43 (0.24–0.63), gain 4.7 ± 6.5: too few to use |

How far ahead guests book differs more by listing (20% of the variance) and host (17%) than by
community council (2%). Reviewed short stays were booked a median of 9 days ahead.

## Test 2: hidden runs

Real runs are hidden, everything is estimated again, and the nights booked are
compared with the estimate that saw every run.

| Hidden | Former rule | Without late bookings | With them |
| --- | --- | --- | --- |
| October, a run every 4 or 5 days | −9% | −7% | 0% |
| October, one 10-day gap | −27% | −14% | +3% |
| December, a run every 4 or 5 days | −11% | −8% | +2% |
| December, one 10-day gap | −30% | −18% | +7% |

Late bookings fix totals. They make a single listing's error a little larger (0.45 to
0.51 nights in October's gap), since they cannot say which listing got the guest.

## Test 3: prices

1,305 quotes were made on the last run before their check-in night was booked. They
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

| Month | Low | Middle | High | Typical occupancy |
| --- | --- | --- | --- | --- |
| October | $3.17M | $5.46M | $6.86M | 45% |
| November | $2.57M | $4.52M | $5.58M | 37% |

The 7-night rule put November at $3.36M and 23%.

## Listings with no bookings

Of 2,269 active listings:

| Status | Listings | With a booking ahead |
| --- | --- | --- |
| Has guests | 1,812 | 93% |
| Closed by its host | 265 | 76% |
| Open, no bookings | 167 | 46% |
| Too new to say | 25 | |

A listing that leaves Airbnb's search stops being active, so abandoned ones are mostly
already out. A host who forgot an open calendar looks the same as one nobody books.

So the site gives a listing a status next to its occupancy, and splits a
dwelling's nights between guests, unsold and closed. FREH's two tests are
thresholds on that split:

| Dwellings listed whole | Dwellings | Guests | Unsold | Closed |
| --- | --- | --- | --- | --- |
| mainly short-term rentals (FREHM) | 989 | 52% | 39% | 9% |
| not | 790 | 9% | 50% | 40% |

The 7-night rule gave 686 FREHM dwellings.

## What is not settled

`unsettled.test.ts` in the package records what the estimates do in each of these cases.

- **The level.** If some closings of up to 7 nights are the host's, every chance is
  too high by the same share. Reviews cannot tell.
- **Whether long-staying guests review as often.** If less, the chances for long closings are too low.
- **One long closing.** Nothing says whether it was a guest or the host until a review comes. It
  counts as its chance, which is right over many and wrong for each.
- **Listings closed all month.** A long closing adds the same chance to nights booked and
  nights offered, so a listing with nothing else reads 100% occupied: if it was a
  stay, every night offered sold. About 130 listings read over 95% in November,
  some of them for this reason. Their earnings are not affected.
- **Summer.** All of this is fall and early winter. Run it again after a summer.
- **Hotels and hostels** read high if their closings are guests of other sites. Any
  Vrbo booking that closes the Airbnb calendar counts as an Airbnb booking.
- **Double counting.** Entire-home listings show 55,055 booked nights, their
  dwellings 52,972: 3.9% more, from combos and homes listed twice. Totals by
  listing are not corrected.
- **The total.** The only outside figure found is the Muni's estimate that a short-term
  rental tax would raise about $450,000 per 1%
  ([ADN, 2026-12-20](https://www.adn.com/alaska-news/anchorage/2026/12/20/while-anchorage-has-many-revenue-options-formal-proposals-have-been-slow-to-emerge/)),
  so about $45M a year of sales on all platforms, presumably with fees. October and November
  alone come to $10.0M here, on Airbnb and without fees. Stays of 30 days or more, which
  the room tax leaves out, explain some of it. If summer months are much larger, as is likely, a year
  would come out above $45M. That may be growth or untaxed sales, or it may mean
  these estimates are high.
- **What each guest does.** Some guests may always review on the day they leave. Reviewers are not
  recorded, and only 4% of those in a sample appeared twice †, so there is little to learn from it.
