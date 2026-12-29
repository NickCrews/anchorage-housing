# The first review: Girdwood

[`review_girdwood.py`](review_girdwood.py) is the first review of the
entities behind Girdwood's short-term rentals, by an agent (`decided_by`
`claude`). Its docstring gives the rules. It was run on 2026-12-14 against the
latest-data database, with that day's state business license scrape, starting
from a `curated/entities/` that held only `E000000` and the mail drops.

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
- Relations came from a shared mailing address alone. The
  [fourth review](#the-fourth-review-what-each-relation-rests-on) looked for a
  document behind each.
- A trust co-owning with people, as in `KETCHUM MT FAMILY TRUST 50% & KETCHUM
  JOHN M 50% …`, is decided as the trust alone.
- A host is matched by first name to a person among the owners and
  registrants of its listings. A host sharing a first name with a co-owner it
  does not represent is linked to that co-owner.

# The second review: hosts

[`review_hosts.ts`](review_hosts.ts) is a review of every unlinked host of
an active listing, by an agent (`decided_by` `claude`). Its docstring gives
the rules: a host is a person when one surname goes with its first name among
the people behind its listings, and that person is behind at least half of
them. It was run on 2026-12-23 against that day's published database, with
the voter list of 2026-04-08, in two passes:

| pass | sources | hosts linked | linked with shuffled names |
| --- | --- | ---: | ---: |
| 1 | owners, registrants, company officials, licensees, voters sharing an owner's surname and mailing address; exact first names | 574 | 2 to 3 |
| 2 | also other voters at the owner's mailing address, officials of a licensee company, nicknames, and listings sharing a registrant name | 139 | 0 to 7 |

The script holds the rules of the second pass. Another 46 hosts were decided
by hand, from profile text, trade names, middle names, company filings and
the state's
[professional licenses](../../../CONTRIBUTING.md#professional-licenses). Of
the mentions behind the Municipality's active STRs:

| role | mentions | linked before | linked after |
| --- | ---: | ---: | ---: |
| owner | 1,876 | 270 | 908 |
| registrant | 2,789 | 266 | 649 |
| host | 1,143 | 88 | 847 |

## How far to trust it

- **Chance.** The last column of the first table shuffles the host names
  among the unlinked hosts and applies the same rules. By that measure up to
  1 in 20 of the second pass may be chance, and fewer than 1 in 100 of the
  first.
- **Agreement.** An earlier version of the first pass's rules gave the first
  review's answer for 74 of the 76 of its hosts it decided; for the other two
  it named a person where the first review has a placeholder, `Airbnb host
  Emily` and `Airbnb host Brittany`.
- **A co-owner is not always the host.** The rules find who the first name
  belongs to, not who runs the listing.
- **One source is weakest**, above all `resident` alone: a voter of another
  surname at the owner's address can be a partner or a tenant. Each
  decision's `note` names its sources.

## What it leaves

296 hosts of active listings:

- most have nobody of their first name behind their listings: managers, and
  companies missing from the state's download
  ([#133](https://github.com/NickCrews/anchorage-housing/issues/133));
- some have two people of that name, or one behind less than half of the
  listings;
- some are hotels and platforms, such as Evolve, which the script does not
  decide.

# The third review: the people behind companies

[`review_companies.ts`](review_companies.ts) records who is behind each company
that owns a short-term rental, by an agent (`decided_by` `claude`), from the
State's list of officials. Its docstring gives the rules: a member, shareholder,
partner or owner is `member_of` the company, and a manager with no share
`manages_for` it. A parent company is followed to its own members. Officers and
directors with no share are left to the view `parcel_owner_officials`, which has
every official of every company that owns a parcel.

A relation says what the filing said. A member's share is not recorded, and a
manager may own nothing.

# The fourth review: what each relation rests on

[`review_relations.ts`](review_relations.ts) looks for a State filing or a
trust's name behind each relation that cited no more than a shared mailing
address, or a filing without its number, by an agent (`decided_by` `claude`).
Its docstring gives the rules. Of 220 relations, 100 are now `member_of` or
`trustee_of` with a source, 11 are `manages_for`, and 109 are
`associated_with`: a shared address does not say that one owns the other.

# The fifth review: voters, and the hosts no rule links

[`review_accounts.ts`](review_accounts.ts) gives people already recorded their
voter, and looks for who the hosts and co-hosts are that no rule links, by an
agent (`decided_by` `claude`). Its docstring gives the rules. It was run on
2026-12-26 against that day's published database, with the voter list of
2026-04-08.

- **Voters**: 357 people recorded without a voter are the one voter of their name
  with an address that agrees.
- **Hosts and co-hosts**: 169 of the 641 unlinked accounts behind active listings:

| evidence | accounts |
| --- | ---: |
| a record gives their full name, and an address agrees | 55 |
| a record gives their full name, or their surname and an address agrees | 72 |
| an address alone | 31 |
| a rare surname alone | 11 |

## How far to trust it

- **Chance.** With the accounts' names shuffled, four runs link 7, 5, 2 and 4
  accounts, about 3 in 100 of the real ones. Most of those are names swapped
  within one home.
- **An address alone** can be a tenant or a relative of the owner who has the
  host's first name. Each `note` says what the link rests on.

The rules added with it were checked the same way, as of the same day:

| rule | check | result |
| --- | --- | --- |
| `each_voter` | 316 names a reviewer had linked, with those links taken away | 299 the same people or names; the other 17 are spellings, or people the reviewer had not found or had misread |
| `only_voter` | 143 the same way | 142 the same people or names; the other is one person under two surnames |
| `only_voter` | how often a voter linked by address has exactly one namesake in Alaska, so would be linked wrongly if they were not a voter | 5 in 100 with a middle name, 8 without |
| `owner_registered` | 54 the same way | 53 the same; in the other the rule has a fuller answer |
| `host_first_name` | 600 reviewed hosts and co-hosts the same way | 591 the same people or names; the other 9 look like one person under another spelling or surname |
| `host_first_name` | host names shuffled, five runs | links 0 to 4 accounts, against 167 |

The check of `host_first_name` is partly circular: the reviewed hosts were found from
the same owners.

# Girdwood, listing by listing

Every active listing in Girdwood was then traced by hand to its host, its
parcel, the parcel's owner and the people behind an owner that is a company or
trust. As of 2026-12-23, of 279 active listings, 277 have a known host and all
have a parcel; all 230 parcels have a known owner, and 228 lead to a person.

Condo listings often register the building, so facts in
`curated/dwellings/` place 19 of them on their unit's parcel, from the unit
number in the listing's text or its registration.

Not known:

| record | what the sources give |
| --- | --- |
| host 186976100, Catherine, 100 Powder Dr #D | Registered as "Girdwood Property Management", which has no State filing or license. The co-host Vicki fits an owner, Victoria Malone; no Catherine shares a surname with the owners in the voter list. |
| host 480668974, Sarah, 293 Brighton Rd | The owners are two trusts, of Janice Tower and James Tanaka. The profile says Anchorage and real estate. No Sarah is tied to the owners, or to the owner or registrant of 186 Banff Cir, which the listing's registration number belongs to. |
| owner Figuerausch LLC, 350 Hightower Rd #C303 | Not filed in Alaska. Its mail goes to Munster, Indiana; Indiana's registry refuses automated lookups. |
| owner 515 Vail Drive Trust, 515 Vail Dr | Its name and its mailing address in Buckeye, Arizona, name nobody. |

Weaker than the rest:

- host Amanda is taken to be Amanda Locke, who shares a PO box with the owner;
- host Tracy is taken to be Tracy Follett, who has the owner's surname;
- host April is taken to be April Park, who owns condos in Girdwood; the
  listing shows a registration for an address in Anchorage;
- units C-208 and 222 were matched to parcels by the order of unit numbers.

## Finding the people behind a company

- A company not filed in Alaska may be in its home state's registry. Oregon's
  [names members and managers](https://egov.sos.state.or.us/br/pkg_web_name_srch_inq.login).
- A dissolved company is missing from the State's download but not from its
  website ([#133](https://github.com/NickCrews/anchorage-housing/issues/133)).
- A trust files nothing. Its name, its co-owners, and other owners who use its
  mailing address are the only leads.
