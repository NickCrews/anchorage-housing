/**
 * Converts the layer's features to `state_business_licenses` rows, and the
 * scrape's writes. The tables are defined in `@anchorage-housing/db/schema`.
 */

import type { Database } from '@anchorage-housing/db/database';
import { stateBusinessLicenses, stateBusinessLicenseScrapeRuns } from '@anchorage-housing/db/schema';
import type { ArcgisFeature } from '@anchorage-housing/muni-gis-client/arcgis';
import type { IsoDate } from '@anchorage-housing/utils/dates';

export type LicenseRow = Required<typeof stateBusinessLicenses.$inferInsert>;

/** Every column, so a caller cannot leave one out by omission. */
export type RunRow = Required<typeof stateBusinessLicenseScrapeRuns.$inferInsert>;

/** The layer's field for each column, in the table's column order. */
const FIELDS = [
  ['licenseNumber', 'LicenseNumber'],
  ['owners', 'Owners'],
  ['businessName', 'BusinessName'],
  ['status', 'Status'],
  ['issueDate', 'IssueDate'],
  ['renewDate', 'RenewDate'],
  ['expireDate', 'ExpireDate'],
  ['physicalLine1', 'PhysicalLine1'],
  ['physicalLine2', 'PhysicalLine2'],
  ['physicalCity', 'PhysicalCity'],
  ['physicalState', 'PhysicalState'],
  ['physicalZip', 'PhysicalZipOut'],
  ['physicalCountry', 'PhysicalCountry'],
  ['mailingLine1', 'MailingLine1'],
  ['mailingLine2', 'MailingLine2'],
  ['mailingCity', 'MailingCity'],
  ['mailingState', 'MailingState'],
  ['mailingZip', 'MailingZipOut'],
  ['mailingCountry', 'MailingCountry'],
  ['communityName', 'CommunityName'],
] as const;

const DATE_FIELDS = new Set(['IssueDate', 'RenewDate', 'ExpireDate']);

/** The layer's fields this scrape reads; a missing one fails a check. */
export const LAYER_FIELDS: readonly string[] = FIELDS.map(([, field]) => field);

function text(value: unknown): string | null {
  if (typeof value !== 'string') return value == null ? null : String(value);
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/** Calendar dates in Alaska time, as `YYYY-MM-DD` (the en-CA format). */
const ALASKA_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Anchorage',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * An `esriFieldTypeDate` (epoch milliseconds) as its date in Alaska. Most are
 * Alaska midnight; some carry the time of day the record was entered, which
 * before 08:00 or 09:00 UTC falls on the previous Alaska day.
 */
function day(value: unknown): IsoDate | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return ALASKA_DATE.format(new Date(value));
}

/** A feature as a row. */
export function toRow(feature: ArcgisFeature, scrapeDate: IsoDate): LicenseRow {
  const row: Record<string, unknown> = {};
  for (const [column, field] of FIELDS) {
    const value = feature.attributes[field];
    row[column] = DATE_FIELDS.has(field) ? day(value) : text(value);
  }
  const lng = feature.geometry?.x;
  const lat = feature.geometry?.y;
  row.lat = typeof lat === 'number' && Number.isFinite(lat) ? lat : null;
  row.lng = typeof lng === 'number' && Number.isFinite(lng) ? lng : null;
  row.scrapeDate = scrapeDate;
  return row as LicenseRow;
}

/**
 * Replace every row of `state_business_licenses`. The table is dropped and
 * recreated from its own DDL rather than emptied, as `property_parcels` is,
 * so the primary-key index does not keep the deleted keys.
 */
export async function replaceLicenses(db: Database, rows: readonly LicenseRow[]): Promise<number> {
  const ddl = await db.value(
    'SELECT sql FROM duckdb_tables() ' +
      "WHERE database_name = current_database() AND schema_name = 'main' AND table_name = 'state_business_licenses'",
  );
  if (typeof ddl !== 'string') throw new Error('state_business_licenses does not exist');
  await db.run('DROP TABLE state_business_licenses');
  await db.run(ddl);
  await db.appendRows(stateBusinessLicenses, rows);
  return db.count('SELECT count(*) FROM state_business_licenses');
}

export async function logRun(db: Database, run: RunRow): Promise<void> {
  await db.orm.insert(stateBusinessLicenseScrapeRuns).values(run);
}
