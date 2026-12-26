# Booking model

The words for working out which nights guests booked. They extend the
repo's [TERMINOLOGY.md](../../docs/TERMINOLOGY.md), which has **night**, **stay**,
**stay length**, **run**, **unsold** and the states of a night, in the same format: an
_Avoid_ list holds words that are wrong here, not synonyms. The pages of the site
that explain the estimates use these words too.

## What we see

**Look**:
A run of the Airbnb scrape, as the site's pages call it. The **last look** at a night is
the last run before its date, since Airbnb closes most nights on their own
date, booked or not. In code and columns it is a run.
_Avoid_: check, visit, snapshot

**Closing**:
Consecutive nights of a listing that went from available to not available
between the same two runs, so probably for one reason. Nights not available when
first read are one closing for each unbroken stretch. The estimates
judge a closing, not a night.
_Avoid_: run (an execution of a scrape), block (a host's closing only), stretch
(nights in a row that are not available, whenever they closed)

**Part**:
A piece of a closing that reviews split. Each part is judged as a closing of
its own. `is_part` on `est_night_history`.
_Avoid_: segment, sub-closing

**Shared closing**:
A closing seen on two or more listings of one host: the same nights, between
the same two runs. One stay shown twice, or the host closing both. `shared` on
`est_night_states`.
_Avoid_: duplicate, linked closing

**Lead**:
How many days before a night something happened to it, such as its closing.
_Avoid_: notice (see notice cutoff), advance

**Blind spot**:
The time between the last look at a night and the night. A booking made in it
never shows on the calendar.
_Avoid_: gap (nights too few to book)

## What it may have been

**Story**:
One account of what happened that fits everything we saw. A closing is
hard to judge when several stories fit it.
_Avoid_: scenario, explanation, truth

**Gap**:
A closing of fewer nights than the listing's minimum stay, usually left between two
stays, that nobody could book.
_Avoid_: orphan night, hole

**Notice cutoff**:
How many days before a night a listing stops taking bookings, found from its
own nights: most of those still open close on reaching that lead. A closing at the
cutoff is not a stay.
_Avoid_: booking window (how far ahead a night can be booked)

**Late booking**:
A stay booked in the blind spot. A **same-day booking** is one missed even when the last
look was the day before.
_Avoid_: last-minute booking in code and docs (the site's pages may say it)

## What reviews add

**Reviewed stay**:
A stay whose guest wrote a review. Its date is the checkout, and its stay length, when there is
one, the fewest and most nights it had.
_Avoid_: confirmed stay, verified stay

**Review share**:
The share of a listing's stays that end with a review, from its short
closings, blended with the average listing's.
_Avoid_: review rate (Airbnb rates stays too), habit (in UI copy)

## What we make of it

**Stay chance**:
The estimated chance that a closing was a stay, not the host's. Each of its
nights counts as that much of a booked night, `stay_chance` on `est_night_states`. The
chance from the calendar alone, before asking whether a review came, is the **kind
chance**.
_Avoid_: probability (in UI copy), confidence, score

**Hidden review**:
A review left out of an estimate, to test whether the estimate predicts it.
_Avoid_: held-out review, test set
