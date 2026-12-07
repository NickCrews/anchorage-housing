# Airbnb terminology

Airbnb's own vocabulary, and how its data behaves, for the terms that only
Airbnb's data has. Terms shared across sources — listing, host, active,
inactive, seen — are in the [root terminology](../../docs/TERMINOLOGY.md),
whose rules apply here.

**Listing type**:
How much of a dwelling a listing covers, `listing_type`. The values are
Airbnb's display text, stored verbatim: `Entire home/apt`, `Private room`,
`Shared room`, `Hotel room`. Airbnb's own key is `roomType`, which is why the
parser reads that word and nothing else does — the concept belongs to the
listing, and it is Airbnb's alone. It is not the dwelling-or-room split: an
`Entire home/apt` listing can be a combo over several dwellings, and Airbnb
labels some apartments `Private room`.
_Avoid_: room type, property type, rental type

**Night**:
One date on a listing's calendar, `night_date`. The grain of
`airbnb_calendar_status`.
_Avoid_: day, date

**Stay**:
Consecutive nights booked together. Airbnb prices a stay (e.g. "$450 for 3
nights"), not per night, so the price data is a **quote**: `quote_total` for
`quote_nights` nights from `quote_check_in`.
_Avoid_: booking, reservation, trip

**Exact and jittered**:
Whether a listing's coordinate is its real position (`location_is_exact`) or
one Airbnb has offset for privacy. A jittered coordinate is offset by
0.0002° to 0.0012° on each axis
([research](../../docs/research/airbnb-jitter/README.md)).
_Avoid_: for exact — precise, real, verified, unjittered; for jittered —
fuzzed, blurred, approximate, obfuscated

**The states of a night**:
For one (listing, night) row, Airbnb publishes one bit, `available`, so there
are two observed states and no third:

| State | Meaning | Observable |
| --- | --- | --- |
| **Available** | bookable on the calendar we read | yes, `available` |
| **Not available** | not bookable | yes, `NOT available` |
| **Booked** | not available because a guest took it | no — an interpretation |
| **Blocked** | not available because the host closed it off | no — an interpretation |

Available and not available are exhaustive and mutually exclusive. Booked and
blocked split "not available" and the calendar cannot tell them apart, so
never report either as a count: say "not available", and caveat any occupancy
figure derived from it.
_Avoid_: for available — open, free, vacant, unbooked; for booked — reserved,
occupied, sold
