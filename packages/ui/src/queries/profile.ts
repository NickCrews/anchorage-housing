/** What a record's page and the badges that link to it read, from the `records_*` tables. */
import { MODEL_COLUMNS, type Model } from '@anchorage-housing/booking-model/assumptions';
import { sqlList, sqlLiteral } from '@anchorage-housing/utils/sql';

import { isPersonOrOrg, RECORDS, type RecordType } from '../records/types';
import type { Query } from './database';

type Row = Record<string, unknown>;

export const recordsTable = (type: RecordType) => `records_${RECORDS[type].plural}`;

export const recordSql = (type: RecordType, id: string): Query<Row> => `SELECT * FROM ${recordsTable(type)} WHERE id = ${sqlLiteral(id)}`;

/**
 * Where a link to a record that no longer has that id leads. A dwelling's id is
 * made from what identified it: a listing or registration, which is in another
 * one now, or a unit of a parcel. A person or company can turn out to be one
 * the State has on file, whose id they then take.
 */
export function movedSql(type: RecordType, id: string): Query<{ type: RecordType; id: string }> | null {
  if (isPersonOrOrg(type)) {
    return `SELECT CASE WHEN starts_with(linked_id, 'psn') THEN 'person' ELSE 'company' END AS type, linked_id AS id FROM curated_former_ids WHERE former_id = ${sqlLiteral(id)}`;
  }
  if (type !== 'dwelling') return null;
  const [, from, key] = /^dwl(listing|registration|parcel)([A-Z0-9]+)/.exec(id) ?? [];
  if (!from) return null;
  return from === 'parcel'
    ? `SELECT 'parcel' AS type, id FROM records_parcels WHERE id = ${sqlLiteral(key!)}`
    : `SELECT 'dwelling' AS type, dwelling_ids[1] AS id FROM records_${from}s WHERE id = ${sqlLiteral(key!)} AND len(dwelling_ids) > 0`;
}

export interface Label {
  /** The record's name, as its dialog is titled. */
  label: string;
  /** The badge's main text: an address, a name or a registration id. */
  badge: string;
  /** A short fact after it: '2 bd', '4 units', '12 listings'. */
  detail: string | null;
  /** Whether a listing, registration or host is active; true for the types that always are. */
  active: boolean;
  /** A person or organization's kind, which picks its icon. */
  kind: string | null;
  /** Who is behind the record: a company or trust's owners, trustees and managers, in that order, or the person or company that a host, filing or voter record stands for. Empty for the rest. */
  members: string[];
  /** What each of `members` is to a company or trust: 'owner', 'trustee' or 'manager'. Empty for the rest. */
  member_roles: string[];
  /** Where each of those roles is from, such as a State filing. */
  member_notes: string[];
}

/** The labels of records, by `type:id` as `records_labels` has the type. */
export const labelsSql = (keys: string[]): Query<Label & { key: string }> => `
  SELECT type || ':' || id AS key, label, badge, detail, active, kind, members, member_roles, member_notes
  FROM records_labels WHERE type || ':' || id IN ${sqlList(keys)}`;

/** Each name in the sources taken for a person or company, the records it is on, and why. */
export const evidenceSql = (id: string): Query<Row> => `
  SELECT source, name, coalesce(note, '') AS note, decided_by, max(decided_on) AS decided_on, list(DISTINCT record_key ORDER BY record_key) AS keys
  FROM records_evidence WHERE linked_id = ${sqlLiteral(id)} GROUP BY ALL ORDER BY source, name`;

/** What a listing is estimated to have earned each month. */
export const listingEarningsSql = (id: string, model: Model): Query<{ month: number; low: number; value: number; high: number; isPast: boolean }> => `
  SELECT month, coalesce(revenue_low, 0) AS low, coalesce(${MODEL_COLUMNS[model].revenue}, 0) AS value, coalesce(revenue_high, 0) AS high, is_past AS "isPast"
  FROM est_listing_months WHERE listing_id = TRY_CAST(${sqlLiteral(id)} AS BIGINT) ORDER BY month`;

/** True for a row whose `column` is one of `ids`. */
export const isIn = (column: string, ids: readonly string[]) => (ids.length ? `coalesce(${column} IN ${sqlList(ids)}, false)` : 'false');

/** Parcel ids, as SQL to go inside `IN (…)`. */
export const PARCELS = {
  /** The parcels these records are on. */
  of: (type: 'dwelling' | 'registration', ids: readonly string[]) => `SELECT parcel_id FROM records_places WHERE type = '${type}' AND ${isIn('id', ids)}`,
  one: (id: string | null) => (id === null ? 'NULL' : sqlLiteral(id)),
};

/** Dwellings, listings or registrations by where they are: a condition on their `records_*` table, from one on `records_places`. */
export const placedWhere = (type: RecordType, where: string) => `id IN (SELECT id FROM records_places WHERE type = '${type}' AND ${where})`;

/** Conditions on `records_places` for what else is in `dwellings`, and what else is on `parcels`, one of `PARCELS`. */
export function nearby(dwellings: readonly string[], parcels: string): { sameDwelling: string; sameParcel: string } {
  const sameDwelling = isIn('dwelling_id', dwellings);
  return { sameDwelling, sameParcel: `parcel_id IN (${parcels}) AND NOT ${sameDwelling}` };
}

/** How many rows each group of linked records has. */
export const cardCountsSql = (cards: readonly { type: RecordType; where: string }[]): Query<{ type: RecordType; n: number }> =>
  cards.map(({ type, where }) => `SELECT '${type}' AS type, count(*)::INTEGER AS n FROM ${recordsTable(type)} WHERE ${where}`).join(' UNION ALL ');
