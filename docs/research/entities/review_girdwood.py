"""The first review of the entities behind Girdwood's short-term rentals.

An agent's review, recorded with decided_by 'claude'. It decides only what
the rules below make clear and leaves the rest unlinked, for the backlog.
Run after `pnpm entities load`, from the repo root:

    python -I docs/research/entities/review_girdwood.py data/anchorage_housing.duckdb curated/entities

It appends to curated/entities/entities.csv, decisions.csv and relations.csv.

Rules:

1. Owners. Starting from the owner of record of each parcel with an active
   Girdwood registration, gather the evidence keys reachable through
   parcel owners and state business licensees by
   - the same address key (not a mail drop), or
   - the same name key, for a company or trust name, or a person's name of
     three or more words.
   A state license's trade name joins its licensee's group. Groups of more
   than MAX_GROUP_KEYS keys, or with people of more than MAX_SURNAMES
   surnames, or with a personal name that does not parse, are left for a
   person.
   In a group:
   - one company entity per company name, decided at any address as well:
     Alaska requires distinguishable company names;
   - one trust entity per set of trust names that share a distinctive word;
   - one person entity per (surname, first given name). An owner name is
     split into people at '&', ';' and 'AND': 'SMITH JOHN & JANE M' is John
     Smith and Jane M Smith, 'BRIDGES JOHN C & DODDS CARLA' is John C
     Bridges and Carla Dodds. A state business license lists its owners
     given name first: 'ROBERT AMES; KAARA AMES'. A part takes the previous part's surname
     unless its first word is used as a surname, first in an owner name,
     more often than as a given name, second, across all parcels. A name of
     one person is 'is' that person; a name of several 'includes' each.
   Each person is member_of each company and trustee_of each trust in the
   group, because they share a mailing address.
2. Registrants of active Girdwood registrations, by name:
   - 'Airbnb', 'None' and the like are not an entity;
   - a company name, or the name of an Airbnb host, registered on the
     parcels of two or more owner groups is a manager: a new company;
   - otherwise a name containing every significant word of one manager's
     name (two or more words) is that manager;
   - otherwise, on one owner group's parcels:
     - a name holding a person's surname and first given name is that person;
     - a name sharing a word with one of the group's entities is that entity;
     - a name sharing a word with the group's people only, two or more of
       them, includes each;
   - otherwise a company name is a new company;
   - otherwise a trade name on one owner group's parcels only, not one that
     reads as a manager's ('Property Management', 'Realty'), is its one
     entity, or includes each of its people when it has only people.
3. Hosts of active Girdwood listings. Airbnb shows a first name, or two
   joined by '&' or 'And':
   - a host of two or more words named like a registrant entity is it;
   - a host whose every first name is the first given name of exactly one
     person among the owners and registrants of its listings is that person,
     or includes each;
   - a host whose name shares a word with exactly one company of its
     listings is that company;
   - a host listing for two or more owner groups is a manager: a new entity;
   - otherwise it is left unlinked.
"""

import csv
import re
import sys
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

import duckdb

MAX_GROUP_KEYS = 12
MAX_SURNAMES = 3
BY = 'claude'
TODAY = date.today().isoformat()

COMPANY = re.compile(r'\b(LLC|INC|CORP|CO|LP|LLP|LTD|PLLC|PC|PARTNERSHIP|ASSOCIATION|ASSN|LIMITED)\b')
TRUST = re.compile(r'\b(TRUST|TRUS|TRST|TRUSTEE|TRUSTEES|TTEES|TR)\b')
GOVERNMENT = re.compile(r'\b(MUNICIPALITY|STATE OF|UNITED STATES)\b')
GENERIC = re.compile(r'\b(LLC|INC|CORP|CO|LP|LLP|LTD|TRUST|TRUSTEE|TRUSTEES|REVOCABLE|IRREVOCABLE|LIVING|FAMILY|ESTATE|'
                     r'PROPERTIES|PROPERTY|RENTALS|RENTAL|HOLDINGS|INVESTMENTS|GROUP|MANAGEMENT|ALASKA|AK|ANCHORAGE|'
                     r'GIRDWOOD|JR|SR|II|III|[A-Z0-9])\b')
NOT_AN_ENTITY = {' '.join(sorted(set(n.split()))) for n in
                 ['AIRBNB', 'NONE', 'VRBO', 'NA', 'N A', 'STR', 'RENTAL', 'RENT SHORT TERM', 'RENTAL SHORT TERM', 'TBD']}
# Text in an owner name that is not part of a person's name.
OWNER_NOISE = re.compile(r'\(TOD\)|\bETAL\b|\bET AL\b|\b\d+(/\d+)?%?|%|\bPMB\b.*$')
# A registrant name that reads as a manager's, never taken for the parcel owner's trade name.
MANAGER = re.compile(r'\b(MANAGEMENT|REALTY|HOSPITALITY|VACATION|RENTALS|PROPERTIES)\b')
SPLIT = re.compile(r'\s*(?:&|;|\bAND\b)\s*')
INITIAL = re.compile(r'^[A-Z]$')


# Words that make a name a business's, not a person's, where kind_of says person.
BUSINESS = re.compile(r'\b(BANK|GROUP|SERVICES?|ENTERPRISES?|CONSTRUCTION|COMPANY|REALTY|LODGE|CABINS?|CHALETS?|'
                      r'RENTALS?|PROPERTIES|PROPERTY|MANAGEMENT|HOLDINGS|INVESTMENTS|ALASKA|GIRDWOOD|HOMES?|DBA)\b')


def plain(text: str) -> str:
    """Upper case, apostrophes removed, other punctuation but '&', ';' and '-' made spaces."""
    return re.sub(r"[^A-Z0-9 &;\-]", ' ', re.sub(r"['’]", '', (text or '').upper()))


def words(name_key: str) -> set[str]:
    """Significant words, singular: RETREATS and RETREAT compare equal."""
    return {re.sub(r'(?<=[A-Z]{3})S$', '', w) for w in GENERIC.sub(' ', name_key.replace('-', ' ')).split()}


def kind_of(name_key: str) -> str:
    if GOVERNMENT.search(name_key):
        return 'government'
    if COMPANY.search(name_key):
        return 'company'
    if TRUST.search(name_key):
        return 'trust'
    return 'person'


def main(db_path: str, entities_dir: str) -> None:
    c = duckdb.connect(db_path, read_only=True)
    drops = {r[0] for r in c.execute('SELECT address_key FROM curated_mail_drops').fetchall()}
    already = {(r[0], r[1]) for r in c.execute(
        "SELECT name_key, address_key FROM entity_mentions_resolved WHERE status <> 'unlinked'").fetchall()}

    # How often each word is a surname (first) or a given name (second) in a
    # person's owner name, across every parcel.
    as_surname: Counter = Counter()
    as_given: Counter = Counter()
    for (name,) in c.execute("SELECT owner_name FROM property_parcels WHERE owner_name IS NOT NULL").fetchall():
        first = SPLIT.split(OWNER_NOISE.sub(' ', plain(name)))[0].split()
        if len(first) >= 2 and kind_of(' '.join(first)) == 'person':
            as_surname[first[0]] += 1
            as_given[first[1]] += 1

    def people_of(raw: str, source: str) -> list[tuple[str, tuple[str, ...]]] | None:
        """(surname, given names) for each person a name lists, or None if a part does not parse.

        A parcel's owner name puts the surname first ('SMITH JOHN & JANE'); a
        state business license's owners put it last ('ROBERT AMES; KAARA AMES').
        """
        text = OWNER_NOISE.sub(' ', plain(raw.split('%')[0] if ' % ' in raw else raw))
        if BUSINESS.search(text):
            return None
        if source == 'state_business_licenses':
            parts = [p.split() for p in SPLIT.split(text) if p.split()]
            if not parts or any(len(p) > 3 for p in parts) or len(parts[-1]) < 2:
                return None
            people = []
            for i, part in enumerate(parts):
                surname = part[-1] if len(part) >= 2 else next(q[-1] for q in parts[i:] if len(q) >= 2)
                given = part[:-1] if len(part) >= 2 else part
                if INITIAL.match(given[0]):
                    return None
                people.append((surname, tuple(given)))
            return people
        people = []
        surname = None
        for part in SPLIT.split(text):
            ws = part.split()
            if not ws:
                continue
            if surname is None:
                if len(ws) < 2:
                    return None
                surname, given = ws[0], ws[1:]
            elif len(ws) >= 2 and not INITIAL.match(ws[0]) and (
                    ws[0] == surname or as_surname[ws[0]] > as_given[ws[0]]):
                surname, given = ws[0], ws[1:]
            else:
                given = ws
            if INITIAL.match(given[0]) or len(given) > 3:
                return None
            people.append((surname, tuple(given)))
        return people or None

    # Evidence keys of parcel owners and state licensees, with a raw example.
    mentions = c.execute("""
        SELECT source, record_key, role, name, address, name_key, address_key
        FROM entity_mentions
        WHERE source IN ('property_parcels', 'state_business_licenses')
    """).fetchall()
    example: dict[tuple[str, str], tuple[str, str]] = {}
    source_of: dict[tuple[str, str], str] = {}
    by_name: dict[str, set] = defaultdict(set)
    by_address: dict[str, set] = defaultdict(set)
    licensee_of_license: dict[str, tuple[str, str]] = {}
    trade_names: dict[str, list[tuple[str, str]]] = defaultdict(list)
    for source, record_key, role, name, address, name_key, address_key in mentions:
        key = (name_key, address_key)
        example.setdefault(key, (name, address or ''))
        source_of.setdefault(key, source)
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
        SELECT DISTINCT name_key, address_key FROM entity_mentions
        WHERE source = 'property_parcels' AND str_active AND community_council = 'Girdwood'
        ORDER BY name_key, address_key
    """).fetchall()]

    entities: list[dict] = []
    decisions: list[dict] = []
    relations: list[dict] = []
    entities_of_key: dict[tuple[str, str], list[str]] = {}
    kind_of_entity: dict[str, str] = {}
    entity_words: dict[str, set] = defaultdict(set)
    person_first: dict[str, str] = {}
    person_surname: dict[str, str] = {}
    left_for_review: list[tuple] = []
    next_id = 1 + max(int(r['entity_id'][1:]) for r in csv.DictReader(open(Path(entities_dir) / 'entities.csv')))

    def new_entity(kind: str, name: str, note: str = '') -> str:
        nonlocal next_id
        entity_id = f'E{next_id:06d}'
        next_id += 1
        entities.append({'entity_id': entity_id, 'kind': kind, 'name': name, 'note': note})
        kind_of_entity[entity_id] = kind
        return entity_id

    def decide(key, entity_ids: list[str], note: str, any_address: bool = False) -> None:
        name, address = example.get(key, ('', ''))
        verdict = 'is' if len(entity_ids) == 1 else 'includes'
        for entity_id in entity_ids:
            decisions.append({
                'decided_on': TODAY, 'decided_by': BY, 'name_key': key[0], 'address_key': '' if any_address else key[1],
                'verdict': verdict, 'entity_id': entity_id, 'example_name': name,
                'example_address': '' if any_address else address, 'note': note,
            })
            if entity_id != 'E000000':
                entity_words[entity_id] |= words(key[0])
        if not any_address:
            entities_of_key[key] = list(entity_ids)

    def relate(entity_id: str, relation: str, other: str, note: str) -> None:
        relations.append({'decided_on': TODAY, 'decided_by': BY, 'entity_id': entity_id, 'relation': relation,
                          'other_entity_id': other, 'verdict': 'is', 'note': note})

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
    company_entity: dict[str, str] = {}
    group_of_key: dict[tuple[str, str], int] = {}
    group_entities: list[list[str]] = []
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
        named = {k: people_of(example[k][0], source_of[k]) for k in group if kind_of(k[0]) == 'person'}
        surnames = {s for people in named.values() if people for s, _ in people}
        unparsed = [k for k, people in named.items() if people is None]
        if len(group) > MAX_GROUP_KEYS or len(surnames) > MAX_SURNAMES or unparsed or group & already:
            left_for_review.append((seed, len(group), len(surnames), len(unparsed)))
            continue
        how = 'shares a mailing address or a name with the owner of a Girdwood STR parcel'
        ids: list[str] = []
        for key in companies:
            if key[0] not in company_entity:
                company_entity[key[0]] = new_entity(kind_of(key[0]), example[key][0])
                decide(key, [company_entity[key[0]]], f'owner group: {how}', any_address=kind_of(key[0]) == 'company')
            decide(key, [company_entity[key[0]]], f'owner group: {how}')
            ids.append(company_entity[key[0]])
        trust_ids = []
        for trust_group in group_by_shared_word(trusts):
            entity_id = new_entity('trust', example[trust_group[0]][0])
            trust_ids.append(entity_id)
            for key in trust_group:
                decide(key, [entity_id], f'owner group: trust names sharing a word; {how}')
        person_of: dict[tuple[str, str], str] = {}
        for key in sorted(named):
            listed = []
            for surname, given in named[key]:
                person = (surname, given[0])
                if person not in person_of:
                    full = ' '.join(given) + ' ' + surname
                    person_of[person] = new_entity('person', full.title())
                    person_first[person_of[person]] = given[0]
                    person_surname[person_of[person]] = surname
                listed.append(person_of[person])
            listed = list(dict.fromkeys(listed))
            decide(key, listed, f'owner group: the people the owner name lists; {how}')
        person_ids = list(dict.fromkeys(person_of.values()))
        for p in person_ids:
            for co in sorted({company_entity[k[0]] for k in companies}):
                relate(p, 'member_of', co, 'proposed from a shared mailing address')
            for t in trust_ids:
                relate(p, 'trustee_of', t, 'proposed from a shared mailing address')
        for key in list(group):
            for trade in trade_of.get(key, []):
                if trade not in entities_of_key and key in entities_of_key:
                    decide(trade, entities_of_key[key], 'the trade name on the state business license of this licensee')
        g = len(group_entities)
        group_entities.append(list(dict.fromkeys(ids + trust_ids + person_ids)))
        for key in group:
            group_of_key[key] = g

    owner_group_of_parcel = {}
    for parcel_id, name_key, address_key in c.execute("""
        SELECT record_key, name_key, address_key FROM entity_mentions WHERE source = 'property_parcels'
    """).fetchall():
        g = group_of_key.get((name_key, address_key))
        if g is not None and (name_key, address_key) in entities_of_key:
            owner_group_of_parcel[parcel_id] = g

    def people(ids) -> list[str]:
        return [e for e in ids if kind_of_entity.get(e) == 'person']

    # 2. Registrants, by name.
    registrant_parcels = defaultdict(set)
    registrant_example = {}
    for name_key, parcel_id, name in c.execute("""
        SELECT r.name_key, r.parcel_id, r.name FROM entity_mentions r
        WHERE r.source = 'registrations' AND r.str_active AND r.name_key IN (
            SELECT name_key FROM entity_mentions
            WHERE source = 'registrations' AND str_active AND community_council = 'Girdwood')
    """).fetchall():
        registrant_parcels[name_key].add(parcel_id)
        registrant_example.setdefault(name_key, name)
    host_name_keys = {' '.join(sorted(set(plain(n).split())))
                      for (n,) in c.execute('SELECT name FROM hosts WHERE valid_to IS NULL').fetchall()}
    registrant_entities: dict[str, list[str]] = {}
    groups_of = {
        name_key: {owner_group_of_parcel[p] for p in parcels if p in owner_group_of_parcel}
        for name_key, parcels in registrant_parcels.items()
    }
    todo = []
    for name_key in sorted(registrant_parcels):
        key = (name_key, '')
        example[key] = (registrant_example[name_key], '')
        if key in already:
            continue
        if name_key in company_entity:
            registrant_entities[name_key] = [company_entity[name_key]]
        elif name_key in NOT_AN_ENTITY:
            decide(key, ['E000000'], 'registrant text that names no entity')
        elif len(groups_of[name_key]) >= 2 and (kind_of(name_key) == 'company' or name_key in host_name_keys):
            entity = new_entity('company', registrant_example[name_key],
                                f'registrant on the parcels of {len(groups_of[name_key])} owner groups')
            decide(key, [entity], 'registrant on the parcels of two or more owner groups: a manager')
            registrant_entities[name_key] = [entity]
        else:
            todo.append(name_key)
    managers = {name_key: words(name_key) for name_key in registrant_entities if len(words(name_key)) >= 2}
    for name_key in todo:
        key = (name_key, '')
        name_words = words(name_key)
        groups = groups_of[name_key]
        manager = sorted(m for m, w in managers.items() if w <= name_words)
        group = group_entities[next(iter(groups))] if len(groups) == 1 else []
        named_people = [p for p in people(group)
                        if person_first[p] in name_key.split() and person_surname[p] in name_key.split()]
        sharing = [e for e in group if name_words & entity_words[e]]
        if len(manager) == 1:
            ids = registrant_entities[manager[0]]
            decide(key, ids, f'registrant name contains every significant word of the manager {manager[0]}')
        elif len(named_people) == 1:
            ids = named_people
            decide(key, ids, "registrant name is the name of a person who owns the parcel")
        elif len(sharing) == 1:
            ids = sharing
            decide(key, ids, "registrant name shares a word with an owner of the parcel")
        elif len(sharing) >= 2 and sharing == people(sharing):
            ids = sharing
            decide(key, ids, "registrant name shares a word with the people who own the parcel, and with nothing else")
        elif kind_of(name_key) == 'company':
            ids = [new_entity('company', registrant_example[name_key])]
            decide(key, ids, 'registrant company name, no owner shares it')
        elif group and (len(group) == 1 or group == people(group)) and not MANAGER.search(name_key):
            ids = group
            decide(key, ids, "registrant trade name on this owner group's parcels only")
        else:
            continue
        registrant_entities[name_key] = ids

    # 3. Hosts of active Girdwood listings.
    hosts = defaultdict(lambda: {'groups': set(), 'registrants': set(), 'name': ''})
    for host_id, host_name, parcel_id, registrant_key in c.execute("""
        SELECT l.host_id, h.name, l.registration_parcel_id, r.name_key
        FROM listings_active_with_registration l
        JOIN hosts h ON h.host_id = l.host_id AND h.valid_to IS NULL
        LEFT JOIN entity_mentions r ON r.source = 'registrations' AND r.record_key = l.registration_id
        WHERE l.host_id IN (
            SELECT host_id FROM listings_active_with_registration WHERE registration_community_council = 'Girdwood')
    """).fetchall():
        h = hosts[host_id]
        h['name'] = host_name or ''
        if parcel_id in owner_group_of_parcel:
            h['groups'].add(owner_group_of_parcel[parcel_id])
        h['registrants'] |= set(registrant_entities.get(registrant_key, []))
    for host_id, h in sorted(hosts.items()):
        key = (f'AIRBNB HOST {host_id}', '')
        if key in already:
            continue
        example[key] = (h['name'], '')
        name = plain(h['name'])
        firsts = [p.split()[0] for p in SPLIT.split(name) if p.split()]
        candidates = sorted(set(h['registrants']) | {e for g in h['groups'] for e in group_entities[g]})
        same_name = registrant_entities.get(' '.join(sorted(set(name.split()))))
        by_first = [[p for p in people(candidates) if person_first[p] == f] for f in firsts]
        sharing = [e for e in candidates if kind_of_entity.get(e) == 'company' and words(name) & entity_words[e]]
        if same_name and len(name.split()) > 1:
            decide(key, same_name, 'host name is the name of a registrant entity')
        elif firsts and all(len(m) == 1 for m in by_first):
            decide(key, list(dict.fromkeys(m[0] for m in by_first)),
                   'host first names are the first names of people who own or register its listings')
        elif len(sharing) == 1:
            decide(key, sharing, 'host name shares a word with a company that owns or registers its listings')
        elif len(h['groups']) >= 2:
            business = len(name.split()) > 1 and not SPLIT.search(name)
            entity = new_entity('company' if business else 'person',
                                h['name'] if business else f"Airbnb host {h['name']} ({host_id})",
                                f"host listing for {len(h['groups'])} owner groups")
            decide(key, [entity], 'host listing for two or more owner groups: a manager')

    out = Path(entities_dir)
    for file, rows, header in [
        ('entities.csv', entities, ['entity_id', 'kind', 'name', 'note']),
        ('decisions.csv', decisions, ['decided_on', 'decided_by', 'name_key', 'address_key', 'verdict', 'entity_id',
                                      'example_name', 'example_address', 'note']),
        ('relations.csv', relations, ['decided_on', 'decided_by', 'entity_id', 'relation', 'other_entity_id', 'verdict',
                                      'note']),
    ]:
        with open(out / file, 'a', newline='') as f:
            csv.DictWriter(f, header, lineterminator='\n').writerows(rows)
    print(f'{len(entities)} entities, {len(decisions)} decisions, {len(relations)} relations; '
          f'{len(left_for_review)} owner groups left for review')
    for seed, size, surnames, unparsed in left_for_review:
        print(f'  left: {example[seed][0]} | {example[seed][1]} '
              f'({size} keys, {surnames} surnames, {unparsed} names not parsed)')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
