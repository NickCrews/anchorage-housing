# Which closed nights did guests book? A backtest

Measured on the runs of 2026-09-24 to 2026-12-23, on the published database.
The figures come from [backtest.py](../../../packages/booking-model/backtest/backtest.py), which runs the site's own SQL.
Those marked † came from one-off queries on the same data.

```sh
pip install duckdb numpy pandas
python3 packages/booking-model/backtest/backtest.py
```

**Goal:** test the site's estimates of bookings, occupancy and earnings
against evidence they do not use, and replace the parts that fail.

**Summary:** The former rule called any unbroken stretch of up to 14 closed
nights booked. It was wrong both ways: 4,432 nights it alone counted were
followed by no reviews, and 4,049 it left out were followed by about three
quarters as many as ordinary bookings. The errors mostly canceled in totals but not for a
listing. It also missed about 30% of bookings where runs were ten days apart. The
rules now read how nights close, not how long they stay closed.

## What was wrong

| Problem | Effect | Now |
| --- | --- | --- |
| Back-to-back stays form one long closed stretch | busy listings read as closed by their hosts | nights that closed between the same two runs are one closing; its length is what counts |
| Nights too few for the minimum stay close by themselves (gaps, notice cutoffs) | counted as bookings | unsold: offered, not booked |
| Some listings shut each night a day or more ahead | counted as "observed" bookings, even in the low estimate | a listing's cutoff is found from its own nights, and closings inside it are unsold |
| Runs up to 10 days apart miss late bookings | a quarter to a third of those nights' bookings missed (test 2) | a night last read open counts as its chance of a late booking |
| The high estimate counted every closed night | seasons off and long-term tenants read as guests | closings up to twice as long |

## Test 1: reviews

A guest has 14 days to review a stay. A host closing the calendar gets none. So
the reviews that follow a kind of closing say how often it was a guest.
`review_count` is compared between runs and regressed on the closings whose
checkout was 1 to 15 days before, with standard errors clustered by listing.

| Closing | Closings | Nights | Reviews each (± 2 SE) |
| --- | --- | --- | --- |
| seen to close, 1 night | 1,913 | 1,913 | 0.39 ± 0.15 |
| 2–3 | 2,351 | 5,589 | 0.60 ± 0.07 |
| 4–7 | 1,551 | 7,768 | 0.50 ± 0.07 |
| 8–14 | 389 | 3,942 | 0.16 ± 0.11 |
| 15–28 | 143 | 2,907 | −0.06 ± 0.13 |
| already closed, 4–7 | 1,157 | 6,008 | 0.50 ± 0.09 |
| already closed, 8–14 | 404 | 4,114 | 0.44 ± 0.14 |
| already closed, 15–28 | 196 | 3,875 | 0.30 ± 0.21 |
| under the minimum stay, 1 night | 1,953 | 1,953 | −0.05 ± 0.01 |

Where the two rules disagree:

| | Nights | All | Half 1 | Half 2 |
| --- | --- | --- | --- | --- |
| booked under both | 24,052 | 0.58 ± 0.04 | 0.49 | 0.43 |
| booked now, not formerly | 4,049 | 0.44 ± 0.08 | 0.32 | 0.36 |
| booked formerly, not now | 4,432 | 0.00 ± 0.01 | −0.05 | −0.05 |

The 7-night limit was chosen from the first table, so that table does not test
it. The halves show it is not an accident of a few listings, but not that it
holds in another season. Only relative rates are meaningful: a listing's
closings are correlated, which shifts the level.

**Level.** 7,029 stays counted and 4,238 reviews arriving a week later is 0.60
a stay, plausible for Airbnb.

## Test 2: hidden runs

Real runs are hidden, everything is estimated again, and the nights booked are
compared with the estimate that saw every run.

| Hidden | Former rule | No allowance | With it |
| --- | --- | --- | --- |
| October, a run every 4 or 5 days | −9% | −11% | +4% |
| October, one 10-day gap | −27% | −26% | +6% |
| December, a run every 4 or 5 days | −11% | −13% | +2% |
| December, one 10-day gap | −30% | −31% | +6% |

The allowance fixes totals and slightly overshoots. It makes a single listing's
error a little larger (0.55 to 0.70 nights in October's gap), since it cannot
say which listing got the guest.

## Test 3: prices

1,206 quotes were made on the last run before their check-in night was booked. They
average 1.004 of the listing's median quote for the month (median 1.000), so
booked nights are not priced above or below the rate used. No quote's breakdown
has a cleaning fee †.

## What each month gives

| Month | Low | Middle | High | Typical occupancy (low, middle, high) | Nights, former rule → now |
| --- | --- | --- | --- | --- | --- |
| October | $1.98M | $4.19M | $5.46M | 10%, 30%, 38% | 15,506 → 16,728 |
| November | $1.93M | $3.36M | $4.16M | 10%, 23%, 28% | 11,458 → 13,115 |

## Listings with no bookings

526 of the 2,278 active listings had no booking in the last 90 nights. They are
not mostly abandoned:

- 326 were closed by their hosts on more than half of the nights. 59% of those had a
  booking ahead.
- 200 were mostly open. 37% had a booking ahead. They ask about 15% more than others
  of their type and size †.
- 3 active listings had neither a booking nor 28 open nights ahead †. A listing
  that leaves Airbnb's search stops being active, so abandoned ones are mostly
  already out. A host who forgot an open calendar looks the same as one nobody books.
- A third of the listings with no guests in November had some elsewhere in the 90
  nights †.

So the site gives a listing a status next to its occupancy, and splits a
dwelling's nights between guests, unsold and closed. FREH's two tests are
thresholds on that split:

| Dwellings listed whole | Dwellings | Guests | Unsold | Closed |
| --- | --- | --- | --- | --- |
| mainly short-term rentals (FREHM) | 686 | 47% | 41% | 11% |
| not | 1,089 | 9% | 49% | 43% |

## Follow-up, 2026-12-25: review dates

Airbnb's reviews response gives each review's exact time. For 200 random active
listings, reviews spike on the day a closing ends, which ties a review to one stay.
"Usual" is the average of days 2 to 6 before and after †.

| State | Closings | On checkout day | Usual | Extra (± 2 SE) |
| --- | --- | --- | --- | --- |
| booked, seen to close | 564 | 0.35 | 0.10 | 0.25 ± 0.04 |
| booked, already closed | 141 | 0.28 | 0.07 | 0.21 ± 0.08 |
| too long for one stay (`long_closing`) | 58 | 0.28 | 0.03 | 0.24 ± 0.12 |
| closed by the host | 37 | 0.16 | 0.01 | 0.15 ± 0.12 |
| unsold | 227 | 0.03 | 0.03 | 0.00 ± 0.02 |

**This contradicts the 7-night limit.** Closings beyond it bring as many
checkout-day reviews as bookings do. Test 1 is coarser: it spreads a review over the
two weeks after a checkout. The errors here ignore that a listing's closings are
alike, and the sample is small, so the limit needs settling on every listing.

Most reviews (68%) also carry Airbnb's own label for the length of the stay. Reviews
that came the day a closing seen to close ended †:

| Label | Reviews | Closing of 1 night | 2–3 | 4–6 | 7–8 | 9–14 | 15+ |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Stayed one night | 40 | 39 | 1 | | | | |
| Stayed a few nights | 107 | 11 | 62 | 33 | | 1 | |
| Stayed about a week | 16 | | | 1 | 10 | 5 | |
| Stayed over a week | 7 | | 1 | 2 | | 3 | 1 |

## What is not settled

- **Summer.** All of this is fall and early winter. Longer stays may be more
  common in summer, and 8 to 14 night closings already bring about 30% of a
  stay's reviews. Run it again after a summer.
- **The 7-night limit.** It matters most: at 14 nights, November's earnings go from
  $3.4M to $4.2M †. The high estimate covers that.
- **`review_count` is NULL from the run of 2026-11-30 on**, so test 1 stops there.
  Airbnb's search no longer sends it: airbnb-dlp 1.0.1, 2.0.3 and 4.0.0 all got ratings and no
  counts on 2026-12-25. Reviews by date replace it and reach back before the gap.
- **Double counting.** Entire-home listings show 35,040 booked nights, their
  dwellings 33,796: 3.7% more, from combos and homes listed twice. Totals by
  listing are not corrected.
- **Other platforms.** A Vrbo booking that closes the Airbnb calendar counts as an
  Airbnb booking.
- **The total.** The only outside figure found is the Muni's estimate that a short-term
  rental tax would raise about $450,000 per 1%
  ([ADN, 2026-12-20](https://www.adn.com/alaska-news/anchorage/2026/12/20/while-anchorage-has-many-revenue-options-formal-proposals-have-been-slow-to-emerge/)),
  so about $45M a year of sales on all platforms, presumably with fees. October and November
  alone come to $7.5M here, on Airbnb and without fees. If summer months are
  much larger, as is likely, a year would come out above $45M. That may be growth or
  untaxed sales, or it may mean these estimates are high.
