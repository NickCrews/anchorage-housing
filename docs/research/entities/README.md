# The first review: Girdwood

[`review_girdwood.py`](review_girdwood.py) is the first review of the
entities behind Girdwood's short-term rentals, by an agent (`decided_by`
`claude`). Its docstring gives the rules. It was run on 2026-12-14 against the
latest-data database, with that day's state business license scrape, starting
from an `entities/` that held only `E000000` and the mail drops.

It added 616 entities, 1,317 decisions and 210 relations. Of the mentions
behind Girdwood's active STRs:

| role | mentions | linked or not an entity | conflicts |
| --- | ---: | ---: | ---: |
| owner | 281 | 262 | 0 |
| registrant | 331 | 244 | 0 |
| host | 156 | 85 | 0 |

21 owner groups were left for review. These are groups too large to trust, or
with more than three surnames, or with a personal name that does not parse,
such as `VARNELL GRAHAM S & CARRIE 1/3 BLAKE W & YUKI 1/3 & VARNELL T`.

## What to check

- A person is one per surname and first given name within an owner group.
  `Nick Therrien` and `Nicholas Noel Therrien` are two entities until a
  reviewer merges them, and `Mike` and `Michael Mclane` likewise.
- Relations come from a shared mailing address alone. A person at the same
  address as an LLC is `member_of` it. An association that uses a member's
  address joins that member's group: `PREMIER HANGARS OWNERS ASSOCIATION` is in
  the Faulkner group.
- A trust co-owning with people, as in `KETCHUM MT FAMILY TRUST 50% & KETCHUM
  JOHN M 50% …`, is decided as the trust alone.
- A host is matched by first name to a person among the owners and
  registrants of its listings. A host sharing a first name with a co-owner it
  does not represent is linked to that co-owner.
