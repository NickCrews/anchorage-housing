/** Pieces the chapters' queries share. Months are `YYYY-MM-DD`, of the first day. */

/** A chapter's cross-filter table (`table.ts`), and SQL for the rows of it the reader's filters keep. */
export interface Selection {
  table: string;
  predicate: string;
}

/**
 * SQL restricting `alias.listing_id` to the listings the chapter's filters
 * keep, for charts that query other tables.
 */
export const selectedListingsSql = ({ table, predicate }: Selection, alias: string) =>
  `${alias}.listing_id IN (SELECT listing_id::BIGINT FROM ${table}${predicate === 'true' ? '' : ` WHERE ${predicate}`})`;

/**
 * Listing-months joined to their listings for one month, alias `m` for the
 * month and `l` for the listing. `where` narrows it, e.g. to a chapter's
 * selected listings.
 */
export const listingMonthsSql = (month: string, where = 'true') => `
  SELECT m.*, l.* EXCLUDE (listing_id)
  FROM est_listing_months m
  JOIN est_listings l USING (listing_id)
  WHERE m.month = DATE '${month}' AND ${where}
`;

/** The bedrooms of `est_listings l`, as the site groups them. */
export const BEDROOMS_SQL = `CASE
      WHEN l.bedrooms ILIKE 'studio%' THEN 'Studio'
      WHEN l.bedroom_count IS NULL THEN 'Not listed'
      WHEN l.bedroom_count >= 5 THEN '5+'
      ELSE l.bedroom_count::VARCHAR
    END`;
