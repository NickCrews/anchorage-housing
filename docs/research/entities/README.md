# The first review: Girdwood

[`review_girdwood.py`](review_girdwood.py) is the first review of the
entities behind Girdwood's short-term rentals, by an agent (`decided_by`
`claude`). Its docstring gives the rules. It was run on 2026-12-14 against the
latest-data database, with that day's state business license scrape, starting
from an `entities/` that held only `E000000` and the mail drops.

It added 617 entities, 1,317 decisions and 210 relations. Of the mentions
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

# The second review: hosts

[`review_hosts.ts`](review_hosts.ts) is a review of every unlinked host of
an active listing, by an agent (`decided_by` `claude`). Its docstring gives
the rules: a host is a person when one surname goes with its first name among
the owners, registrants, company officials, licensees and owners' households
behind its listings, and that person is behind at least half of them. It was
run on 2026-12-23 against that day's published database, with the voter list
of 2026-04-08, starting from the first review and Airbnb host 128720603.

It linked 574 hosts, adding 904 entities, 1,688 decisions and 120 relations.
Two managers whose listings are spread over other people's homes, Casey
Knight and Troy Phillips, were decided by hand. Of the mentions behind the
Municipality's active STRs:

| role | mentions | linked before | linked after |
| --- | ---: | ---: | ---: |
| owner | 1,876 | 270 | 808 |
| registrant | 2,789 | 268 | 535 |
| host | 1,143 | 89 | 665 |

## How far to trust it

- **Chance.** With the host names shuffled among the hosts, the same rules
  linked 2 or 3 of about 1,050. A few of the 574 may be chance matches.
- **Agreement.** An earlier version of the rules gave the first review's
  answer for 74 of the 76 of its hosts it decided; for the other two it named
  a person where the first review has a placeholder, `Airbnb host Emily` and
  `Airbnb host Brittany`.
- **A co-owner is not always the host.** The rules find who the first name
  belongs to, not who runs the listing.
- The matches with one source, such as a licensee alone, are the weakest.
  Each decision's `note` names its sources.

## What is left

478 hosts of active listings:

- most have nobody of their first name behind their listings: nicknames,
  managers, and companies missing from the state's download
  ([#133](https://github.com/NickCrews/anchorage-housing/issues/133));
- some have two people of that name, or one behind less than half of the
  listings;
- some are businesses, such as hotels, which the script does not decide.
