"""The first review of the parties behind Girdwood's short-term rentals.

An agent's review, recorded with decided_by 'claude'. It decides only what
the rules below make clear and leaves the rest unlinked, for the dashboard's
backlog. Run after `anchorage-housing parties load`, from the repo root:

    python -I docs/research/parties/seed_girdwood.py data/anchorage_housing.duckdb parties

It appends to parties/parties.csv, decisions.csv and relations.csv.

Rules:

1. Owners. Starting from the owner of record of each parcel with an active
   Girdwood registration, gather the evidence keys reachable through
   parcel owners and state business licensees by
   - the same address key (not a mail drop), or
   - the same name key, for a company or trust name, or a person's name of
     three or more words.
   A state license's trade name joins its licensee's group. Groups of more
   than MAX_GROUP_KEYS keys, or with people of more than MAX_HOUSEHOLDS
   surnames, are left for a person.
   In a group: one party per company name; one per set of trust names that
   share a distinctive word; one per set of personal names that share one.
   Each person party is member_of each company and trustee_of each trust in
   the group, because they share a mailing address. Company names also get a
   decision at any address: Alaska requires distinguishable company names.
2. Registrants of active Girdwood registrations, by name:
   - 'Airbnb', 'None' and the like are not a party;
   - a company name, or the name of an Airbnb host, registered on the
     parcels of two or more owner parties is a manager: a new company party.
     Other names on several owners' parcels, often a listing's title, are
     left for a person;
   - otherwise a name containing every significant word of one manager's
     name (two or more words) is that manager;
   - otherwise a name sharing a word with its parcel's owner is that owner;
   - otherwise a company name is a new company party;
   - otherwise, a trade name on one owner's parcels only, it is that owner.
3. Hosts of active Girdwood listings:
   - a host of two or more words named like a registrant party is that party;
   - a host whose name shares a word with a registrant or owner party of its
     listings is that party;
   - a host listing for two or more owner parties is a manager: a new party;
   - otherwise it is left unlinked.
"""

import csv
import re
import sys
from collections import defaultdict
from datetime import date
from pathlib import Path

import duckdb

MAX_GROUP_KEYS = 12
MAX_HOUSEHOLDS = 2
BY = 'claude'
TODAY = date.today().isoformat()

COMPANY = re.compile(r'\b(LLC|INC|CORP|CO|LP|LLP|LTD|PLLC|PC|PARTNERSHIP|ASSOCIATION|ASSN|LIMITED)\b')
TRUST = re.compile(r'\b(TRUST|TRST|TRUSTEE|TRUSTEES)\b')
GOVERNMENT = re.compile(r'\b(MUNICIPALITY|STATE OF|UNITED STATES)\b')
GENERIC = re.compile(r'\b(LLC|INC|CORP|CO|LP|LLP|LTD|TRUST|TRUSTEE|TRUSTEES|REVOCABLE|IRREVOCABLE|LIVING|FAMILY|ESTATE|'
                     r'PROPERTIES|PROPERTY|RENTALS|RENTAL|HOLDINGS|INVESTMENTS|GROUP|MANAGEMENT|ALASKA|AK|ANCHORAGE|'
                     r'GIRDWOOD|JR|SR|II|III|[A-Z0-9])\b')
NOT_A_PARTY = {' '.join(sorted(set(n.split()))) for n in
               ['AIRBNB', 'NONE', 'VRBO', 'NA', 'N A', 'STR', 'RENTAL', 'RENT SHORT TERM', 'RENTAL SHORT TERM', 'TBD']}


def words(name_key: str) -> set[str]:
    """Significant words, singular: RETREATS and RETREAT compare equal."""
    return {re.sub(r'(?<=[A-Z]{3})S$', '', w) for w in GENERIC.sub(' ', name_key).split()}


def kind_of(name_key: str) -> str:
    if GOVERNMENT.search(name_key):
        return 'government'
    if COMPANY.search(name_key):
        return 'company'
    if TRUST.search(name_key):
        return 'trust'
    return 'person'


def main(db_path: str, parties_dir: str) -> None:
    c = duckdb.connect(db_path, read_only=True)
    drops = {r[0] for r in c.execute('SELECT address_key FROM curated_mail_drops').fetchall()}
    already = {(r[0], r[1]) for r in c.execute(
        "SELECT name_key, address_key FROM party_mentions_resolved WHERE status <> 'unlinked'").fetchall()}

    # Evidence keys of parcel owners and state licensees, with a raw example.
    mentions = c.execute("""
        SELECT source, record_key, role, name, address, name_key, address_key
        FROM party_mentions
        WHERE source IN ('property_parcels', 'state_business_licenses')
    """).fetchall()
    example: dict[tuple[str, str], tuple[str, str]] = {}
    by_name: dict[str, set] = defaultdict(set)
    by_address: dict[str, set] = defaultdict(set)
    licensee_of_license: dict[str, tuple[str, str]] = {}
    trade_names: dict[str, list[tuple[str, str]]] = defaultdict(list)
    for source, record_key, role, name, address, name_key, address_key in mentions:
        key = (name_key, address_key)
        example.setdefault(key, (name, address or ''))
        if role == 'trade_name':
            trade_names[record_key].append(key)
            continue
        if source == 'state_business_licenses':
            licensee_of_license[record_key] = key
        kind = kind_of(name_key)
        if kind in ('company', 'trust') or len(name_key.split()) >= 3:
            by_name[name_key].add(key)
        if address_key and address_key not in drops:
            by_address[address_key].add(key)
    trade_of: dict[tuple[str, str], list[tuple[str, str]]] = defaultdict(list)
    for license_number, keys in trade_names.items():
        if license_number in licensee_of_license:
            trade_of[licensee_of_license[license_number]].extend(keys)

    def neighbours(key):
        yield from by_name.get(key[0], ())
        if key[1] and key[1] not in drops:
            yield from by_address.get(key[1], ())

    seeds = [tuple(r) for r in c.execute("""
        SELECT DISTINCT name_key, address_key FROM party_mentions
        WHERE source = 'property_parcels' AND str_active AND community_council = 'Girdwood'
    """).fetchall()]

    parties: list[dict] = []
    decisions: list[dict] = []
    relations: list[dict] = []
    party_of_key: dict[tuple[str, str], str] = {}
    left_for_review: list[tuple] = []
    next_id = 1 + max(int(r['party_id'][1:]) for r in csv.DictReader(open(Path(parties_dir) / 'parties.csv')))

    def new_party(kind: str, name: str, note: str = '') -> str:
        nonlocal next_id
        party_id = f'P{next_id:06d}'
        next_id += 1
        parties.append({'party_id': party_id, 'kind': kind, 'name': name, 'note': note})
        return party_id

    def decide(key, party_id: str, note: str, any_address: bool = False) -> None:
        name, address = example.get(key, ('', ''))
        decisions.append({
            'decided_on': TODAY, 'decided_by': BY, 'name_key': key[0], 'address_key': '' if any_address else key[1],
            'verdict': 'is', 'party_id': party_id, 'example_name': name, 'example_address': '' if any_address else address,
            'note': note,
        })
        if not any_address:
            party_of_key[key] = party_id

    def relate(party_id: str, relation: str, other: str, note: str) -> None:
        relations.append({'decided_on': TODAY, 'decided_by': BY, 'party_id': party_id, 'relation': relation,
                          'other_party_id': other, 'verdict': 'is', 'note': note})

    def group_by_shared_word(keys: list) -> list[list]:
        groups: list[list] = []
        for key in sorted(keys):
            for group in groups:
                if any(words(key[0]) & words(k[0]) for k in group):
                    group.append(key)
                    break
            else:
                groups.append([key])
        return groups

    # 1. Owners.
    done: set = set()
    company_party: dict[str, str] = {}
    for seed in seeds:
        if seed in done or seed in already:
            continue
        group, todo = {seed}, [seed]
        while todo and len(group) <= MAX_GROUP_KEYS:
            for n in neighbours(todo.pop()):
                if n not in group:
                    group.add(n)
                    todo.append(n)
        done |= group
        companies = sorted({k for k in group if kind_of(k[0]) in ('company', 'government')})
        trusts = [k for k in group if kind_of(k[0]) == 'trust']
        people = [k for k in group if kind_of(k[0]) == 'person']
        households = group_by_shared_word(people)
        if len(group) > MAX_GROUP_KEYS or len(households) > MAX_HOUSEHOLDS or group & already:
            left_for_review.append((seed, len(group), len(households)))
            continue
        how = 'shares a mailing address or a name with the owner of a Girdwood STR parcel'
        for key in companies:
            if key[0] not in company_party:
                company_party[key[0]] = new_party(kind_of(key[0]), example[key][0])
                decide(key, company_party[key[0]], f'owner group: {how}', any_address=kind_of(key[0]) == 'company')
            decide(key, company_party[key[0]], f'owner group: {how}')
        trust_parties = []
        for trust_group in group_by_shared_word(trusts):
            party_id = new_party('trust', example[trust_group[0]][0])
            trust_parties.append(party_id)
            for key in trust_group:
                decide(key, party_id, f'owner group: trust names sharing a word; {how}')
        person_parties = []
        for household in households:
            raw = [example[k][0] for k in household]
            kind = 'people' if any(re.search(r'&|;| AND ', n.upper()) for n in raw) else 'person'
            party_id = new_party(kind, example[household[0]][0])
            person_parties.append(party_id)
            for key in household:
                decide(key, party_id, f'owner group: personal names sharing a word; {how}')
        for p in person_parties:
            for co in sorted({company_party[k[0]] for k in companies}):
                relate(p, 'member_of', co, 'proposed from a shared mailing address')
            for t in trust_parties:
                relate(p, 'trustee_of', t, 'proposed from a shared mailing address')
        for key in list(group):
            for trade in trade_of.get(key, []):
                if trade not in party_of_key and key in party_of_key:
                    decide(trade, party_of_key[key], 'the trade name on the state business license of this licensee')

    owner_party_of_parcel = {}
    for parcel_id, name_key, address_key in c.execute("""
        SELECT record_key, name_key, address_key FROM party_mentions WHERE source = 'property_parcels'
    """).fetchall():
        party = party_of_key.get((name_key, address_key))
        if party:
            owner_party_of_parcel[parcel_id] = party
    party_words = defaultdict(set)
    for key, party in party_of_key.items():
        party_words[party] |= words(key[0])

    # 2. Registrants, by name.
    registrant_parcels = defaultdict(set)
    registrant_example = {}
    for name_key, parcel_id, name in c.execute("""
        SELECT r.name_key, r.parcel_id, r.name FROM party_mentions r
        WHERE r.source = 'registrations' AND r.str_active AND r.name_key IN (
            SELECT name_key FROM party_mentions
            WHERE source = 'registrations' AND str_active AND community_council = 'Girdwood')
    """).fetchall():
        registrant_parcels[name_key].add(parcel_id)
        registrant_example.setdefault(name_key, name)
    host_name_keys = {' '.join(sorted(set(re.sub(r'[^A-Z0-9 ]', ' ', (n or '').upper()).split())))
                      for (n,) in c.execute('SELECT name FROM hosts WHERE valid_to IS NULL').fetchall()}
    registrant_party = {}
    owners_of = {
        name_key: {owner_party_of_parcel[p] for p in parcels if p in owner_party_of_parcel}
        for name_key, parcels in registrant_parcels.items()
    }
    todo = []
    for name_key in sorted(registrant_parcels):
        key = (name_key, '')
        example[key] = (registrant_example[name_key], '')
        if key in already:
            continue
        if name_key in company_party:
            registrant_party[name_key] = company_party[name_key]
        elif name_key in NOT_A_PARTY:
            decide(key, 'P000000', 'registrant text that names no party')
        elif len(owners_of[name_key]) >= 2 and (kind_of(name_key) == 'company' or name_key in host_name_keys):
            party = new_party('company', registrant_example[name_key],
                              f'registrant on the parcels of {len(owners_of[name_key])} owner parties')
            decide(key, party, 'registrant on the parcels of two or more owner parties: a manager')
            registrant_party[name_key] = party
        else:
            todo.append(name_key)
    managers = {name_key: words(name_key) for name_key in registrant_party if len(words(name_key)) >= 2}
    for name_key in todo:
        key = (name_key, '')
        owners = owners_of[name_key]
        manager = sorted(m for m, w in managers.items() if w <= words(name_key))
        if len(manager) == 1:
            party = registrant_party[manager[0]]
            decide(key, party, f'registrant name contains every significant word of the manager {manager[0]}')
        elif len(owners) == 1 and words(name_key) & party_words[next(iter(owners))]:
            party = next(iter(owners))
            decide(key, party, "registrant name shares a word with the parcel's owner")
        elif kind_of(name_key) == 'company':
            party = new_party('company', registrant_example[name_key])
            decide(key, party, 'registrant company name, no owner party shares it')
        elif len(owners) == 1 and len(owners_of[name_key]) == 1:
            party = next(iter(owners))
            decide(key, party, "registrant trade name on this owner's parcels only")
        else:
            continue
        registrant_party[name_key] = party
        party_words[party] |= words(name_key)

    # 3. Hosts of active Girdwood listings.
    hosts = defaultdict(lambda: {'owners': set(), 'registrants': set(), 'name': ''})
    for host_id, host_name, parcel_id, registrant_key in c.execute("""
        SELECT l.host_id, h.name, l.registration_parcel_id, r.name_key
        FROM listings_active_with_registration l
        JOIN hosts h ON h.host_id = l.host_id AND h.valid_to IS NULL
        LEFT JOIN party_mentions r ON r.source = 'registrations' AND r.record_key = l.registration_id
        WHERE l.host_id IN (
            SELECT host_id FROM listings_active_with_registration WHERE registration_community_council = 'Girdwood')
    """).fetchall():
        h = hosts[host_id]
        h['name'] = host_name or ''
        if parcel_id in owner_party_of_parcel:
            h['owners'].add(owner_party_of_parcel[parcel_id])
        if registrant_key in registrant_party:
            h['registrants'].add(registrant_party[registrant_key])
    for host_id, h in sorted(hosts.items()):
        key = (f'AIRBNB HOST {host_id}', '')
        if key in already:
            continue
        example[key] = (h['name'], '')
        host_words = words(re.sub(r'[^A-Z0-9 ]', ' ', h['name'].upper()))
        same_name = registrant_party.get(' '.join(sorted(set(re.sub(r'[^A-Z0-9 ]', ' ', h['name'].upper()).split()))))
        matches = sorted(p for p in h['registrants'] | h['owners'] if host_words & party_words[p])
        if same_name and len(h['name'].split()) > 1:
            decide(key, same_name, 'host name is the name of a registrant party')
        elif len(matches) == 1:
            decide(key, matches[0], 'host name shares a word with a registrant or owner party of its listings')
        elif len(h['owners']) >= 2:
            business = len(h['name'].split()) > 1 and not re.search(r'\b(AND|&)\b', h['name'].upper())
            party = new_party('company' if business else 'person', h['name'] if business else f"Airbnb host {h['name']} ({host_id})",
                              f"host listing for {len(h['owners'])} owner parties")
            decide(key, party, 'host listing for two or more owner parties: a manager')

    out = Path(parties_dir)
    for file, rows, header in [
        ('parties.csv', parties, ['party_id', 'kind', 'name', 'note']),
        ('decisions.csv', decisions, ['decided_on', 'decided_by', 'name_key', 'address_key', 'verdict', 'party_id',
                                      'example_name', 'example_address', 'note']),
        ('relations.csv', relations, ['decided_on', 'decided_by', 'party_id', 'relation', 'other_party_id', 'verdict', 'note']),
    ]:
        with open(out / file, 'a', newline='') as f:
            csv.DictWriter(f, header, lineterminator='\n').writerows(rows)
    print(f'{len(parties)} parties, {len(decisions)} decisions, {len(relations)} relations; '
          f'{len(left_for_review)} owner groups left for review')
    for seed, size, households in left_for_review:
        print(f'  left: {example[seed][0]} | {example[seed][1]} ({size} keys, {households} households)')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
