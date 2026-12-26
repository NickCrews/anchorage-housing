import type { Statement } from '@anchorage-housing/booking-model/estimates';

/** The latest name of each host. */
export const HOST_NAMES_SQL = `
     SELECT host_id, name
     FROM hosts
     QUALIFY row_number() OVER (PARTITION BY host_id ORDER BY valid_from DESC) = 1`;

/**
 * The statement for `est_listing_managers`: each listing's host and co-hosts,
 * all equal evidence of managing it. An account keeps one `manager` across the
 * listings it hosts and co-hosts; one that only co-hosts is known by its
 * profile id instead. Either way it is the path of the Airbnb profile.
 * It reads `est_listings`.
 */
export const LISTING_MANAGERS: Statement = {
  name: 'est_listing_managers',
  sql: `CREATE OR REPLACE TABLE est_listing_managers AS
   WITH host_names AS (${HOST_NAMES_SQL}),
   managers AS (
     SELECT listing_id, host_id, NULL::BIGINT AS host_profile_id, NULL::VARCHAR AS name FROM est_listings WHERE host_id IS NOT NULL
     UNION ALL
     SELECT listing_id, host_id, host_profile_id, name FROM listing_cohosts
   )
   SELECT
     m.listing_id,
     coalesce('show/' || m.host_id, 'profile/' || m.host_profile_id) AS manager,
     any_value(coalesce(h.name, m.name)) AS name
   FROM managers m LEFT JOIN host_names h USING (host_id)
   GROUP BY ALL`,
};
