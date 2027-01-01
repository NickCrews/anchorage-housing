/** Builds every table the pages read, in a database that has the published one attached. */
import type { Assumptions } from '@anchorage-housing/booking-model/assumptions';
import { SETUP_SQL } from '@anchorage-housing/registration-problems/sql';

import type { SiteDatabase } from './database.ts';
import { buildEstimates, exposeDatabase } from './expose.ts';
import { prepareNames, prepareReview } from './names.ts';
import { prepareGroupsRead } from './offers.ts';
import { prepareOwners } from './owners.ts';
import { prepareRecords } from './records.ts';
import { prepareStock, PUBLISHED_STOCK } from './stock.ts';

export async function buildSite(db: SiteDatabase, assumptions: Assumptions): Promise<void> {
  await exposeDatabase(db);
  await buildEstimates(db, assumptions);
  await prepareNames(db);
  await prepareReview(db);
  await prepareRecords(db, assumptions);
  await prepareOwners(db);
  await prepareGroupsRead(db);
  await prepareStock(db);
  for (const statement of SETUP_SQL) await db.run(statement);
}

/** Views the pages read, besides the tables built above. */
const VIEWS = [
  'airbnb_calendar_status',
  'airbnb_listing_first_reviews',
  'airbnb_listing_observations',
  'airbnb_review_reads',
  'airbnb_reviews',
  'airbnb_scrape_runs',
  'calendar_current',
  'curated_cohost_links',
  'curated_dwellings',
  'curated_former_ids',
  'curated_host_links',
  'curated_ignored_names',
  'curated_listing_dwellings',
  'curated_listing_registrations',
  'curated_lodging_decisions',
  'curated_mail_drops',
  'curated_name_links',
  'curated_name_load_runs',
  'curated_org_relations',
  'curated_orgs',
  'curated_people',
  'curated_registration_dwellings',
  'dwelling_links',
  'dwelling_listings',
  'dwelling_resolve_runs',
  'facebook_offers_located',
  'former_state_entities',
  'former_state_voters',
  'hosts',
  'hud_fair_market_rents',
  'linkage_history',
  'listing_photos_current',
  'listing_registration_matches',
  'listings',
  'listings_active',
  'listings_active_with_host',
  'mail_drop_proposals',
  'muni_address_geocodes',
  'name_facts',
  'name_facts_unmatched',
  'name_link_stats',
  'name_links',
  'org_relations',
  'owner_groups',
  'parcel_shapes',
  'property_parcels',
  'registrations',
  'registrations_active',
  'source_freshness',
  'state_entities',
  'state_voters',
];

/**
 * The only `who_` tables the pages read. The others are steps towards them that
 * match owners to voters without a reviewer, so they are not published.
 */
const WHO = ['who_dwellings', 'who_listings', 'who_people'];

/** The names of the tables and views to publish, once `buildSite` has run. */
export async function publishedNames(db: SiteDatabase): Promise<string[]> {
  const built = await db.rows<{ name: string }>('SELECT table_name AS name FROM duckdb_tables() WHERE database_name = current_database() ORDER BY 1');
  // `dwellings` is only read by the build, and as a common word in queries it would be loaded for nothing.
  const read = built.map((t) => t.name).filter((name) => name !== 'dwellings' && (!name.startsWith('who_') || WHO.includes(name)) && (!name.startsWith('stock_') || PUBLISHED_STOCK.includes(name)));
  return [...read, ...VIEWS];
}
