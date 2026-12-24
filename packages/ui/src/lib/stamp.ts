/** The tables rebuilt when the reader changes what the estimates assume. */
const ESTIMATED = /\b(est_nights|est_night_states|est_late_bookings|est_listing_months|est_listing_frehm|est_listing_use|records_listings|records_dwellings)\b/;

/**
 * `sql`, marked with the version of the estimates it reads. Results are kept
 * by a query's text, so a query of rebuilt tables needs a new one.
 */
export const stamped = (sql: string, version: number): string => (version > 0 && ESTIMATED.test(sql) ? `/* estimates ${version} */ ${sql}` : sql);
