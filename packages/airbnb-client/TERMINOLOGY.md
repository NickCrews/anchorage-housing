# Airbnb terminology

Airbnb's own vocabulary, and how its data behaves, for the terms that only
Airbnb's data has. Terms shared across sources — listing, host, active,
inactive, seen — are in the [root terminology](../../docs/TERMINOLOGY.md),
whose rules apply here.

**Listing status**:
The status a host sets on a listing in Airbnb's settings. Airbnb's labels,
from its help pages as of 2026-12:

| Status | In search | Guests can book | Ends |
| --- | --- | --- | --- |
| **Listed** | yes | nights not blocked | — |
| **Unlisted** | no | nights not blocked, but no one finds it in search | on chosen dates (up to six months), or when the host relists |
| **Removed** | no | no | never; a host can remove a listing only once every reservation is complete |

We never observe a listing's status. All we see is whether a run's search
results include the listing (seen), and a listing not seen for long enough
is inactive. Unlisted and removed listings both become inactive, and so can a
listed one that search stops returning. Name the observation, not a status
we did not see: never call an inactive listing unlisted or removed. An
unlisted listing keeps its calendar, so a stretch of unlisting is not a
stretch of not available nights.

Airbnb's older names, **snooze** (unlist for set dates) and **deactivate**
(unlist or remove), survive in help-page URLs and host forums. Do not use
them.
_Avoid_: snoozed, deactivated, deleted, archived, paused, delisted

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
| **Blocked** | not available because the host, a host setting or Airbnb closed it off | no — an interpretation |

Available and not available are exhaustive and mutually exclusive. Booked and
blocked split "not available" and the calendar cannot tell them apart, so
never report either as a count: say "not available", and caveat any occupancy
figure derived from it.

Blocked is Airbnb's own word: a host marks nights "Available or Blocked".
Host settings such as advance notice and preparation time block nights too,
as does Airbnb while an invitation is open. Blocking is per night and leaves
the listing in search; unlisting is per listing and takes it out (see
**Listing status**). Neither is booked.
_Avoid_: for available — open, free, vacant, unbooked; for booked — reserved,
occupied, sold; for blocked — blocked out, closed, unavailable (for the
whole of not available), snoozed
