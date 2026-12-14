"""Prototypes A and B. Usage: python prototypes.py DB [OUT_DIR]"""
from pathlib import Path
import duckdb, sys
c = duckdb.connect(sys.argv[1] if len(sys.argv) > 1 else 'anchorage_housing.duckdb', read_only=True)
c.execute(open(Path(__file__).with_name('owner_keys.sql')).read())

# ---- Prototype A: owner groups = components over shared name_key or mail_key
rows = c.sql("select parcel_id, name_key, mail_key from owner_records").fetchall()
parent = {}
def find(x):
    while parent.setdefault(x, x) != x:
        parent[x] = parent[parent[x]]; x = parent[x]
    return x
def union(a, b):
    ra, rb = find(a), find(b)
    if ra != rb: parent[ra] = rb
# mail drops: an address shared by personal names with 8+ distinct surnames
import re
from collections import defaultdict
names_at = defaultdict(set)
for _, nk, mk in rows:
    if mk: names_at[mk].add(nk)
person = lambda n: not re.search(r'\b(LLC|INC|CORP|COMPANY|LP|LTD|TRUST|ASSOC|ASSN|MUNICIPALITY|STATE OF)\b', n)
drop = {mk for mk, ns in names_at.items() if len({n.split()[0] for n in ns if person(n)}) >= 8}
for pid, nk, mk in rows:
    union('P:'+pid, 'N:'+nk)
    if mk and mk not in drop: union('P:'+pid, 'M:'+mk)
c.execute("create temp table parcel_owner_group(parcel_id varchar, owner_group varchar)")
c.executemany("insert into parcel_owner_group values (?,?)", [(pid, find('P:'+pid)) for pid,_,_ in rows])

c.execute("""
create temp table owner_groups as
select g.owner_group,
  -- a readable label: the most common name in the group
  mode(o.name_key) as label,
  count(*) parcels, sum(coalesce(o.total_living_units,0)) living_units,
  count(distinct o.name_key) names, list(distinct o.name_key) all_names,
  count(*) filter (where o.has_homeowner_exemption) exempt_parcels,
  -- primary residence: the parcel(s) with a homeowner exemption
  list(distinct o.parcel_address) filter (where o.has_homeowner_exemption) exempt_addresses,
  mode(o.owner_city || ', ' || o.owner_state) mailing_place,
  bool_or(regexp_matches(o.name_key, '\\b(LLC|INC|CORP|CORPORATION|COMPANY|LP|LTD|LIMITED LIABILITY)\\b')) has_company_name,
  bool_or(regexp_matches(o.name_key, '\\b(TRUST|TRST|TR)\\b')) has_trust_name
from parcel_owner_group g join owner_records o using (parcel_id) group by 1""")

print("== A: scale"); c.sql("""select count(*) owner_groups, count(*) filter (where names>1) multi_name,
  max(parcels) biggest, (select count(distinct name_key) from owner_records) name_keys from owner_groups""").show()

# ---- Prototype B: STR role graph: listing -> host, registration -> registrant, parcel -> owner group
c.execute("""
create temp table str_roles as
select l.listing_id, l.host_id, l.host_name, r.registration_id, r.business_name registrant,
  r.community_council council, r.parcel_id, g.owner_group, og.label owner
from listings_active_with_host l
left join registrations r using (registration_id)
left join parcel_owner_group g on g.parcel_id = r.parcel_id
left join owner_groups og using (owner_group)""")
c.execute("""
create temp table host_profile as
select host_id, any_value(host_name) host_name, count(*) listings,
  count(distinct owner_group) owner_groups_served,
  count(*) filter (where owner_group is null) listings_owner_unknown
from str_roles group by 1""")
print("== B: hosts by number of distinct owner groups they list for")
c.sql("""select case when owner_groups_served>=5 then '5+' else owner_groups_served::varchar end served,
  count(*) hosts, sum(listings) listings from host_profile group by 1 order by 1""").show()

out = sys.argv[2] if len(sys.argv) > 2 else None
c.execute(f"""
create temp table girdwood as
with g_str as (
  select distinct owner_group, parcel_id, host_id from str_roles where council = 'Girdwood' and owner_group is not null
  union
  select distinct g.owner_group, r.parcel_id, null from registrations r join parcel_owner_group g using (parcel_id)
  where r.is_active and r.community_council='Girdwood')
select og.label owner, og.names name_variants, og.all_names[:4] names,
  count(distinct s.parcel_id) girdwood_str_parcels,
  og.parcels anchorage_parcels, og.living_units anchorage_living_units,
  og.mailing_place,
  og.exempt_addresses[1] homeowner_exemption_at,
  case when og.has_company_name then 'company' when og.has_trust_name then 'trust' else 'person' end name_kind,
  string_agg(distinct h.host_name || ' (' || h.owner_groups_served || ' owners)', '; ') filter (where h.owner_groups_served>1) managed_by,
  string_agg(distinct h.host_name, '; ') filter (where h.owner_groups_served<=1) self_hosted_as
from g_str s join owner_groups og using (owner_group)
left join host_profile h on h.host_id = s.host_id
group by all order by anchorage_parcels desc, girdwood_str_parcels desc""")
print("== Girdwood STR owners")
c.sql("select * exclude(names) from girdwood limit 25").show(max_width=260)
c.sql("""select count(*) owners, count(*) filter (where homeowner_exemption_at is not null) with_exemption,
  count(*) filter (where mailing_place not like '%, AK') out_of_state,
  count(*) filter (where managed_by is not null) managed, count(*) filter (where anchorage_parcels>=5) five_plus
  from girdwood""").show()
print("== Girdwood managers")
c.sql("""select h.host_name, h.listings, h.owner_groups_served, count(distinct s.owner_group) girdwood_owner_groups
 from str_roles s join host_profile h using(host_id) where s.council='Girdwood' and h.owner_groups_served>1
 group by all order by girdwood_owner_groups desc limit 12""").show()
if out:
    c.sql("select * from girdwood").write_csv(out + '/girdwood_owners.csv')
    c.sql("select * from owner_groups order by parcels desc limit 2000").write_csv(out + '/owner_groups_top.csv')
