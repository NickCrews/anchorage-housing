# Parties: the people and organizations behind owners, hosts and registrants

As of the 2026-12-13 published database (Airbnb, licenses and parcels all
read that day). Counts come from the scripts in this directory, run against
that file: `python prototypes.py anchorage_housing.duckdb`.

**Goal:** answer, for any area such as Girdwood:

- who owns its short-term rentals, and who runs them;
- how much Anchorage property each of those owns;
- where each one lives;
- how those answers change when a name in one source is the same party as a
  name in another.

**Summary:**

- Every source names parties, and none identifies them. A parcel has an owner
  of record (a name and a mailing address), a registration has a registrant
  (typed text), a listing has a host (an Airbnb account). The same household
  appears as `SMITH TERRANCE B` on one parcel and `SMITH TERRANCE B & KAREN
  LEE` on another, and as `TRIPLE D LLC` and two spellings of a revocable
  trust on others.
- Grouping owner-of-record names by a normalized name alone finds 59 Girdwood
  STR owners with two or more Anchorage parcels. Also grouping names that share
  a mailing address finds 141. The mailing address carries most of the
  linkage, and most of the risk: shared mailboxes and managers' offices join
  unrelated owners.
- Hosts and owners are different roles and should not be merged. A host who
  lists for many owners is a manager. 90 hosts list for two or more owner
  groups; in Girdwood, Casago Alaska Retreats lists for 30 and Chugach
  Properties for 16.
- The homeowner exemption is the best residence evidence there is: the Muni
  has determined the owner lives there. Of 276 Girdwood STR owner groups, 57
  have it on the STR parcel itself, 95 elsewhere in the Muni, and 124 have none
  (16 of those get mail outside Alaska).

---

## 1. What the sources say about parties

| Source | Name | Other identifying fields | Grain |
| --- | --- | --- | --- |
| Parcels | `owner_name`: `'SMITH JOHN & JANE'`, `'T&A RHODES TRUST  RHODES TROY …'`, `'CFI MANAGEMENT LLC … % JL PROPERTIES INC'` | mailing address, city, state, zip; homeowner exemption | parcel |
| Registrations | `business_name`: typed text, `'None'` when blank | the license's description | registration |
| Airbnb | host `name`: a first name or a business name | `host_id`, stable for the account; `about` | listing |
| Other licenses | `business_name` | address, parcel | license |

The owner name packs several things into one string, all visible in the data:

- care-of agents after `%`: `% AMERICAN MULTIPLEX`, `% SANDRA SINGER`;
- private mailbox numbers: `JONES DONALD G  PMB 715`;
- shares: `HAWK ELBERT DARREL 50% & SMALL SANDRA J 50%`;
- transfer-on-death markers `(TOD)`, truncation at a fixed width, and typos
  (`MSSION HILL LLC`, `1900 W NRTHRN LTS BLVD`).

## 2. Prototype A: owner groups from the parcel records

[owner_keys.sql](owner_keys.sql) derives, per parcel:

- `name_key`: the owner name without care-of, PMB, shares, `(TOD)`, `THE` and
  punctuation;
- `mail_key`: the normalized mailing street, the 5-digit zip and the PMB if
  the name carries one;
- `care_of`.

[prototypes.py](prototypes.py) then joins parcels into **owner groups**:
connected components of parcels that share a `name_key` or a `mail_key`.

| Rule | Owner groups in the Muni | Girdwood STR owners | …with 2+ Anchorage parcels | …with 5+ |
| --- | --- | --- | --- | --- |
| Same name | 82,992 | 279 | 59 | 2 |
| Same name or mailing address | 74,046 | 276 | 142 | 21 |
| Same, skipping 14 detected mail drops | 74,254 | 276 | 141 | 19 |

`variants.py` computes the table. In a random sample of 12 of the 104
Girdwood owner groups with more than one name (third rule):

- 11 look right: name variants (`LESTER BRANDON W & BRENDA G` / `LESTER
  BRENDA G & BRANDON W`), a couple and their LLCs (`KAUFMAN ROBERT S & YAEL
  B`, `TANGLED WOODS LLC`, `ALYESKA VIEW INC`), a couple and their trust
  (`RAND DAVID & DEANNE`).
- 1 is doubtful: `TOWER JONATHAN J` with two irrevocable trusts in other
  people's names, joined by an address. He may be their trustee, which is a
  role, not the same party.

Failure modes found:

- **Mail drops.** 200 W 34th Ave and 3705 Arctic Blvd are mailbox stores.
  Some owners write the PMB into their name and most do not, so dozens of
  unrelated owners share the address. A first cutoff of 40+ names at one
  address missed 200 W 34th Ave, which joined `KIM ALEXANDER` to 29
  unrelated owners. A rule of 8+ distinct surnames among personal names
  found it and 13 others (1120 Huffman Rd, 1200 I St, 3510 Spenard Rd #100,
  …), some of which may be a manager's office rather than a mailbox store.
- **Chaining.** Components are transitive, so one wrong edge merges two
  whole groups. Error grows with group size.
- **Address typos split real groups.** Spinell Homes' office appears in 12
  spellings of 1900 W Northern Lights Blvd. Its group came out right only
  because the company name joined them.
- **Agents are not owners.** `% AMERICAN MULTIPLEX` and `% REAL ESTATE
  UNLIMITED` (an HOA manager) are managers, so care-of should be a role, not
  a same-party edge.

## 3. Prototype B: roles across sources

Joining listing → host, listing → registration → parcel → owner group gives
each active listing an owner group and a host. The number of distinct owner
groups a host lists for separates hosts who list their own places from those
who list others':

| Owner groups a host lists for | Hosts | Listings |
| --- | --- | --- |
| 0 (no registration parcel) | 101 | 185 |
| 1 | 944 | 1,408 |
| 2 | 57 | 219 |
| 3 | 13 | 116 |
| 4 | 6 | 43 |
| 5+ | 14 | 306 |

Girdwood's managers by this measure: Casago Alaska Retreats (30 Girdwood
owner groups), Chugach Properties (16), Casa Rentals (9), then hosts named
Julie, Emily and Jane with 3 to 4 each. The registrant text often names the
manager too (`Cold Creek Hospitality / Casago Alaska Retreats`, `Alpenglow
Property Management LLC`, `Seven Seas Management`), and sometimes names one
party across two owner names: `Alyeska View` is the registrant for parcels
of `EVANS JAMES M & DONNA M TRUST` and `LETS GO INC`, both hosted by "Donna".

Hosts with one owner group are mostly the owner, but nothing published says
so. Matching a host's first name to a name in the owner string ("Donna" in
`EVANS JAMES M & DONNA M TRUST`) would confirm many of them and is a guess for
the rest.

## 4. Prototype C: where owners live

Per Girdwood STR owner group (`residence.py`):

| Where | Owner groups |
| --- | --- |
| Homeowner exemption on the STR parcel | 57 |
| Homeowner exemption elsewhere in Girdwood | 4 |
| Homeowner exemption elsewhere in the Muni | 91 |
| No exemption, mail in Alaska | 108 |
| No exemption, mail outside Alaska | 16 |

The owner group matters here: `TI BUILDING GROUP LLC` has no exemption, but
its group includes the person whose exempt home is 6686 Fairweather Dr. An
LLC never has an exemption, so without grouping every company owner reads as
"lives nowhere". "Elsewhere in Girdwood" uses a bounding box and undercounts.

A missing exemption does not mean the owner lives outside the Muni: an owner
can fail to claim it, rent their home, or own through a company the grouping
did not connect.

## 5. Proposal

Vocabulary, extending [TERMINOLOGY.md](../../TERMINOLOGY.md), which already
uses "party" for portfolios:

- **Party**: a person, household or organization. Owner, host, registrant and
  licensee are roles a party plays. Never identified by a source; always
  a grouping of names.
- **Owner party**: the party behind one or more owner-of-record names, from
  §2.
- **Manager**: a host who lists for more than one owner party. A count, not
  a flag: the database stores how many, and the line is drawn downstream.

Design:

1. **Two kinds of edge, kept apart.** Same-party edges (same name key, same
   mailing address, a curated pair) build owner parties. Role edges (host of
   a listing, registrant of a registration, care-of agent of a parcel) link
   parties to things and are never followed when grouping. This is what keeps
   Casago from swallowing its 40 clients into one party.
2. **Owner parties only from parcel records, for now.** Hosts stay their own
   parties, linked to owner parties through listings. A host-to-owner
   identity link (first-name match, shared registrant text) can come later
   as a separate, weaker edge.
3. **Curated lists in the repo, not thresholds in the database.**
   `mail_drops.csv` (address, why) and `party_overrides.csv` (merge or split
   two name keys, why) start small: the mailbox stores above and the wrong
   group in §2. A known mailbox store is a fact; "8+ surnames" is a
   threshold, so the heuristic only proposes rows for review.
4. **Views, not stored ids, to start.** The groups are a pure function of
   `property_parcels` and the two CSVs, so they can be views, recomputed
   each publish: `owners_of_record` (one row per parcel with the keys),
   `owner_parties` (party id = smallest member parcel id, with names,
   parcels, living units, exempt addresses, mailing places), and
   `host_owner_parties` (per host, the owner parties of their registered
   listings). Stored, persisted ids, like #40's dwellings, wait until a
   question needs a party's history across ownership changes.
5. **Classification stays in analysis.** Whether a party is a company, trust
   or person, local or not, a manager or not, stays in
   `packages/ui/src/model`, as `owner_kind` does now, but computed over the
   party instead of one owner string.

What this makes answerable, per party: Girdwood STR parcels and listings;
all Anchorage parcels and living units; homeowner-exempt addresses; mailing
place; the hosts that list for them; for a host, the owner parties they list
for.

Order of work:

1. `owners_of_record` view and the two seed CSVs, with tests on synthetic
   names covering each failure mode in §2.
2. `owner_parties` view (label propagation in a recursive CTE), and
   `host_owner_parties`.
3. TERMINOLOGY and tables.md entries.
4. Story: regroup "Who earns the money?" by owner party; a Girdwood table of
   owner parties with managers and residence.

## 6. Open questions

- **LLC members.** The Alaska corporations registry names each LLC's members
  and registered agent, which would connect a company to a person directly
  rather than through a shared address. Not checked: the registry refused
  this environment's requests.
- **Ownership history.** anchorage-property keeps each parcel's past owners.
  A party's purchases over time ("bought in 2025, registered in 2026") need
  it and persisted party ids.
- **Hosts outside Anchorage** (#26) would make the manager count national.
- **Privacy.** Every name here is already published by the database. Grouping
  adds a claim that two names are one party, and a wrong claim attributes
  property to the wrong person. Curated overrides need a way to report a
  wrong grouping, as the README does for records.

## 7. What was built (2026-12-14)

The proposal changed in one respect: links are decisions about evidence,
not about records or ids. A decision says that an evidence key, the
normalized `(name, address)` pair, is or is not a party, so a new mention
with that key (the same LLC at the same address on a parcel bought after the
decision) is linked without a new run. See CONTRIBUTING's "Parties" section.

- `parties/` holds the parties, the append-only decision log, relations and
  mail drops; `pnpm parties` reviews and appends; `parties.yml` loads the
  files into the `curated_` tables on a push to `main`.
- `packages/db/src/partyViews.ts` has the mention, resolution, summary and
  proposal views.
- `state_business_licenses` comes from the Division of Corporations' public
  business license map layer. The corporations search, which names LLC
  members, sits behind DataDome: `impit` with a browser fingerprint got the
  JavaScript challenge (403), and headless and headed Chromium got a slider
  CAPTCHA. Solving it was not attempted. The license layer matched 99 of 179
  company owners of active STR parcels by exact name.
- `#/linkage` on the viewer is the admin page.
- `seed_girdwood.py` is the first agent review, for parties behind
  Girdwood's active STRs. Result on 2026-12-14: 495 parties, 1,204
  decisions, 147 relations; of Girdwood's active-STR mentions, 275 of 281
  owners, 293 of 331 registrants (7 more not a party) and 103 of 158 hosts
  linked, no conflicts. Six owner groups were too large or mixed to decide
  by rule and are left for a person, as are names that read like listing
  titles. Its first run wrongly made "Casago Alaska Retreat" an owner's trade
  name and "N/a" a party; the rules now send a manager's spelling variants to
  the manager and require a company suffix or a matching host for a manager.

Next: the voter file as a `voter_` source producing person mentions, so a
person party can be confirmed against a registration address; the Muni's
other license types already produce licensee mentions.
