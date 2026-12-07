/**
 * Converts an Alaska Housing Tracker workbook (alaska-housing-tracker.xlsx)
 * into a v1 export bundle. The workbook was written before the spec existed,
 * so this stands in for the upstream scraper until it writes bundles itself.
 *
 * What the workbook lacks, the bundle leaves NULL: author names, photo URLs,
 * Marketplace's structured price and bedroom fields. It records no fetch
 * passes, so each group and Marketplace query gets one window spanning its
 * posts with stop_reason 'unknown'. Rows the workbook migrated from its
 * Dec 5 baseline or sampled by hand are summaries, not fetched text, and have
 * no post ids, so they are left out. Its `cleaned_listings` tab is the
 * upstream's own parsing and is not carried over: this repo parses the raw
 * text itself.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Database } from '@anchorage-housing/db/database';
import { toSqlTimestamp } from '@anchorage-housing/utils/dates';
import { sqlLiteral } from '@anchorage-housing/utils/sql';

import type { Manifest } from './bundle.ts';

export interface FromWorkbookOptions {
  workbookPath: string;
  outDir: string;
  bundleId: string;
  /** When the workbook was exported; now when absent. */
  exportedAt?: Date;
}

export interface FromWorkbookStats {
  posts: number;
  groups: number;
  fetchWindows: number;
  /** Group posts whose group name matches no row of the groups tab; left out. */
  postsInUnknownGroups: number;
  /** Hand-made summary rows (legacy migration, membership samples); left out. */
  summaryRowsSkipped: number;
}

/** A workbook date: an Excel serial day number or ISO text, as `read_xlsx(all_varchar)` gives it. */
function workbookDate(column: string): string {
  return `coalesce(try_cast(${column} AS DATE), DATE '1899-12-30' + try_cast(try_cast(${column} AS DOUBLE) AS INTEGER))`;
}

/** Letters and digits only, lower case: matches 'Sitka, Alaska, housing leads' to 'Sitka Alaska housing leads'. */
function nameKey(column: string): string {
  return `lower(regexp_replace(${column}, '[^A-Za-z0-9]', '', 'g'))`;
}

/** A Facebook id from the workbook: digits, without the '.0' a float column leaves. */
function facebookId(column: string): string {
  return `nullif(regexp_extract(${column}, '^([0-9]+)(\\.0+)?$', 1), '')`;
}

export async function bundleFromWorkbook(options: FromWorkbookOptions): Promise<FromWorkbookStats> {
  const { workbookPath, outDir, bundleId } = options;
  const exportedAt = toSqlTimestamp(options.exportedAt ?? new Date());
  await mkdir(outDir, { recursive: true });
  const db = await Database.open(':memory:');
  try {
    await db.run('INSTALL excel; LOAD excel;');
    const workbook = sqlLiteral(workbookPath);
    await db.run(
      `CREATE TEMP TABLE wb_raw AS SELECT * FROM read_xlsx(${workbook}, sheet = 'raw_data', all_varchar = true)`,
    );
    // Summaries written by hand before the scraper ran: no ids, not verbatim.
    const summaryRows = `(capture_method LIKE 'Legacy migration%' OR capture_method LIKE 'Facebook group sample%')`;
    const summaryRowsSkipped = await db.count(`SELECT count(*) FROM wb_raw WHERE ${summaryRows}`);
    await db.run(`DELETE FROM wb_raw WHERE ${summaryRows}`);
    await db.run(
      `CREATE TEMP TABLE wb_groups AS SELECT * FROM read_xlsx(${workbook}, sheet = 'groups', all_varchar = true)`,
    );

    await db.run(`
      CREATE TEMP TABLE out_groups AS
      SELECT
        regexp_extract(group_url, 'groups/([0-9]+)', 1) AS group_id,
        group_name AS name,
        'https://www.facebook.com/groups/' || regexp_extract(group_url, 'groups/([0-9]+)', 1) || '/' AS url,
        CASE lower(visibility) WHEN 'closed' THEN 'private' WHEN 'private' THEN 'private'
          WHEN 'open' THEN 'public' WHEN 'public' THEN 'public' END AS visibility,
        try_cast(try_cast(member_count AS DOUBLE) AS INTEGER) AS member_count,
        community_id AS place_hint,
        ${workbookDate('checked_date')}::TIMESTAMP AS checked_at,
        ${nameKey('group_name')} AS name_key
      FROM wb_groups
      WHERE regexp_matches(coalesce(group_url, ''), 'groups/[0-9]+')`);

    await db.run(`
      CREATE TEMP TABLE converted_posts AS
      SELECT
        'tracker:' || r.raw_id AS post_occurrence_id,
        CASE r.source_type WHEN 'facebook_group' THEN 'group' ELSE 'marketplace' END AS surface,
        CASE WHEN r.source_type = 'facebook_group' THEN g.group_id END AS group_id,
        CASE WHEN r.source_type <> 'facebook_group' THEN
          coalesce(nullif(regexp_extract(r.source_name, '— *(.+)$', 1), ''), lower(regexp_replace(r.source_name, '\\s+', '-', 'g')))
        END AS marketplace_query,
        CASE WHEN r.source_type = 'facebook_group' THEN
          coalesce(${facebookId('r.source_post_id')}, ${facebookId('r.post_id_or_listing_id')}) END AS source_post_id,
        CASE WHEN r.source_type <> 'facebook_group' THEN
          coalesce(${facebookId('r.source_listing_id')}, ${facebookId('r.post_id_or_listing_id')}) END AS source_listing_id,
        r.source_url AS url_shown,
        try_strptime(r.posted_date_as_shown, '%Y-%m-%d')::TIMESTAMP AS posted_at,
        r.posted_date_as_shown AS posted_at_text,
        ${workbookDate('r.captured_date')}::TIMESTAMP AS fetched_at,
        ${facebookId('r.seller_id')} AS author_id,
        NULL::VARCHAR AS author_name,
        r.raw_title_as_shown AS title,
        r.raw_body_as_shown AS body,
        r.raw_price_text AS price_text,
        r.raw_location_text AS location_text,
        NULL::DOUBLE AS listing_price,
        NULL::DOUBLE AS listing_bedrooms,
        NULL::DOUBLE AS listing_bathrooms,
        CASE WHEN r.source_type <> 'facebook_group' THEN try_cast(r.sqft_numeric AS DOUBLE) END AS listing_sqft,
        CASE WHEN r.source_type <> 'facebook_group' THEN nullif(trim(r.address_raw), '') END AS listing_address,
        NULL::VARCHAR[] AS photo_urls
      FROM wb_raw r
      LEFT JOIN out_groups g ON g.name_key = ${nameKey('r.source_name')}
      WHERE r.source_type <> 'facebook_group' OR g.group_id IS NOT NULL`);
    // A few early rows link to the group rather than the post; Facebook's
    // post URL is built from the two ids.
    await db.run(`
      CREATE TEMP TABLE out_posts AS
      SELECT * EXCLUDE (url_shown),
        CASE WHEN surface = 'group' AND NOT contains(coalesce(url_shown, ''), source_post_id)
          THEN 'https://www.facebook.com/groups/' || group_id || '/posts/' || source_post_id || '/'
          ELSE url_shown END AS url
      FROM converted_posts`);

    const postsInUnknownGroups = await db.count(
      `SELECT count(*) FROM wb_raw r WHERE r.source_type = 'facebook_group'
       AND ${nameKey('r.source_name')} NOT IN (SELECT name_key FROM out_groups)`,
    );

    // The workbook records no fetch passes: one window per group or query,
    // spanning its posts, honestly marked 'unknown'.
    await db.run(`
      CREATE TEMP TABLE out_fetch_windows AS
      SELECT group_id, marketplace_query,
        min(posted_at) AS window_start,
        max(fetched_at) AS window_end,
        NULL::INTEGER AS pages_fetched,
        count(*)::INTEGER AS posts_returned,
        'unknown' AS stop_reason
      FROM out_posts
      WHERE posted_at IS NOT NULL
      GROUP BY group_id, marketplace_query`);

    const copy = async (table: string, file: string, columns = '*'): Promise<void> => {
      await db.run(
        `COPY (SELECT ${columns} FROM ${table}) TO ${sqlLiteral(join(outDir, file))} (FORMAT parquet)`,
      );
    };
    await copy('out_posts', 'posts.parquet');
    await copy('out_groups', 'groups.parquet', '* EXCLUDE (name_key)');
    await copy('out_fetch_windows', 'fetch_windows.parquet');

    const manifest: Manifest = {
      spec_version: 1,
      bundle_id: bundleId,
      exported_at: exportedAt.replace(' ', 'T'),
      scraper_name: 'alaska-housing-tracker workbook, converted by @anchorage-housing/facebook-export fromWorkbook',
      scraper_version: 'workbook raw_data tab',
      notes:
        'Converted from a workbook. Fetch windows are reconstructed from post dates, one per group or query, ' +
        "with stop_reason 'unknown'. Author names, photo URLs and Marketplace's structured price and bedrooms are not in the workbook.",
    };
    await writeFile(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

    return {
      posts: await db.count('SELECT count(*) FROM out_posts'),
      groups: await db.count('SELECT count(*) FROM out_groups'),
      fetchWindows: await db.count('SELECT count(*) FROM out_fetch_windows'),
      postsInUnknownGroups,
      summaryRowsSkipped,
    };
  } finally {
    db.close();
  }
}
