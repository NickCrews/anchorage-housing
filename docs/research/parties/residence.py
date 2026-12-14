"""Usage: python residence.py DB"""
import duckdb, runpy, sys
from pathlib import Path
sys.argv = sys.argv[:2]  # DB path only
ns = runpy.run_path(str(Path(__file__).with_name('prototypes.py')))  # rebuilds temp tables on its own connection
c = ns['c']
c.sql("""
with g as (select distinct r.parcel_id, pg.owner_group, r.registration_id from registrations r join parcel_owner_group pg using(parcel_id)
           where r.is_active and r.community_council='Girdwood'),
ex as (select pg.owner_group, o.parcel_id, o.parcel_address, o.centroid_lat, o.centroid_lon
       from owner_records o join parcel_owner_group pg using(parcel_id) where o.has_homeowner_exemption),
per as (
 select g.owner_group,
   bool_or(ex.parcel_id = g.parcel_id) lives_on_str_parcel,
   bool_or(ex.centroid_lat < 61.05 and ex.centroid_lon > -149.3) lives_in_girdwood,
   bool_or(ex.parcel_id is not null) lives_in_muni,
   any_value(o.owner_state) st
 from g left join ex using(owner_group) join owner_records o on o.parcel_id=g.parcel_id group by 1)
select count(*) owner_parties,
 count(*) filter (where lives_on_str_parcel) on_site,
 count(*) filter (where lives_in_girdwood and not lives_on_str_parcel) elsewhere_in_girdwood,
 count(*) filter (where lives_in_muni and not lives_in_girdwood) elsewhere_in_muni,
 count(*) filter (where not lives_in_muni and st='AK') no_exemption_mail_in_ak,
 count(*) filter (where not lives_in_muni and st<>'AK') no_exemption_mail_outside_ak
from per""").show()
c.sql("select count(*) regs, count(parcel_id) with_parcel from registrations where is_active and community_council='Girdwood'").show()
