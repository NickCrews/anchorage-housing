"""Usage: python variants.py DB"""
import duckdb, sys
from pathlib import Path
c = duckdb.connect(sys.argv[1] if len(sys.argv) > 1 else 'anchorage_housing.duckdb', read_only=True)
c.execute(open(Path(__file__).with_name('owner_keys.sql')).read())
rows = c.sql("select parcel_id, name_key, mail_key from owner_records").fetchall()
person = lambda n: not __import__('re').search(r'\b(LLC|INC|CORP|COMPANY|LP|LTD|TRUST|ASSOC|ASSN|MUNICIPALITY|STATE OF)\b', n)
from collections import defaultdict
names_at = defaultdict(set)
for _, nk, mk in rows:
    if mk: names_at[mk].add(nk)
# mail drop: an address shared by 8+ distinct personal names with different surnames
def is_drop(mk):
    surn = {n.split()[0] for n in names_at[mk] if person(n)}
    return len(surn) >= 8
drops = {mk for mk in names_at if is_drop(mk)}
print("mail drops detected:", len(drops), sorted(drops)[:12])
def groups(use_mail, skip):
    parent = {}
    def find(x):
        while parent.setdefault(x, x) != x:
            parent[x] = parent[parent[x]]; x = parent[x]
        return x
    for pid, nk, mk in rows:
        a = find('P'+pid); b = find('N'+nk)
        if a != b: parent[a] = b
        if use_mail and mk and mk not in skip:
            a = find('P'+pid); b = find('M'+mk)
            if a != b: parent[a] = b
    return {pid: find('P'+pid) for pid, _, _ in rows}
gird = [r[0] for r in c.sql("select distinct parcel_id from registrations where is_active and community_council='Girdwood' and parcel_id is not null").fetchall()]
for label, g in [('name only', groups(False, set())), ('name + any mail', groups(True, set())), ('name + mail, minus drops', groups(True, drops))]:
    size = defaultdict(int)
    for v in g.values(): size[v] += 1
    owners = {g[p] for p in gird if p in g}
    multi = sum(1 for o in owners if size[o] >= 2); five = sum(1 for o in owners if size[o] >= 5)
    print(f"{label:28s} groups={len(set(g.values())):6d} girdwood_owners={len(owners)} with2+parcels={multi} with5+={five} max={max(size[o] for o in owners)}")
