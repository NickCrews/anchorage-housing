/** Why two records are linked: the links between them, through others when no source links them directly. */
import { sqlLiteral } from '@anchorage-housing/utils/sql';

import { labelType, type LinkTarget } from '../records/types';
import type { Query } from './database';

/**
 * The types of record between two that no source links directly, nearest route
 * first. `[]` is a direct link. Each pair is listed once, and read backwards
 * for the other direction.
 */
const ROUTES: Partial<Record<`${LinkTarget}-${LinkTarget}`, LinkTarget[][]>> = {
  'listing-registration': [[], ['dwelling'], ['dwelling', 'parcel', 'dwelling'], ['dwelling', 'parcel']],
  'listing-dwelling': [[], ['dwelling', 'parcel']],
  'listing-parcel': [['dwelling'], ['registration']],
  'listing-listing': [['dwelling'], ['dwelling', 'parcel', 'dwelling']],
  'listing-host': [[]],
  'listing-person_or_org': [[], ['dwelling', 'parcel'], ['host']],
  'registration-dwelling': [[], ['dwelling', 'parcel'], ['parcel']],
  'registration-parcel': [[], ['dwelling']],
  'registration-registration': [['dwelling'], ['dwelling', 'parcel', 'dwelling'], ['dwelling', 'parcel'], ['parcel', 'dwelling'], ['parcel']],
  'registration-person_or_org': [[]],
  'dwelling-dwelling': [['parcel']],
  'dwelling-parcel': [[]],
  'dwelling-host': [['listing']],
  'dwelling-person_or_org': [['parcel'], ['listing'], ['listing', 'host']],
  'parcel-person_or_org': [[]],
  'parcel-filing': [[]],
  'host-person_or_org': [[]],
  'person_or_org-person_or_org': [[]],
  'person_or_org-filing': [[]],
  'person_or_org-voter': [[]],
};
const routesBetween = (from: LinkTarget, to: LinkTarget): LinkTarget[][] =>
  ROUTES[`${from}-${to}`] ?? ROUTES[`${to}-${from}`]?.map((route) => [...route].reverse()) ?? [];

/** Two people or companies can be linked more than once, as a member and a manager. */
const DIRECT_LINKS = 3;
const COLUMNS = ['a_type', 'a_id', 'b_type', 'b_id', 'basis', 'detail', 'note', 'decided_by', 'decided_on'] as const;
export type Link = Record<(typeof COLUMNS)[number], unknown>;

type Row = Record<string, unknown>;
interface Linked {
  type: LinkTarget;
  id: string;
}

/** One row per way the two records are linked, with the columns of each link in turn. */
export function linksSql(from: Linked, to: Linked): Query<Row> {
  // The links hold people and companies as one type.
  const [start, end] = [labelType(from.type), labelType(to.type)];
  const routes = routesBetween(start, end);
  const longest = Math.max(...routes.map((r) => r.length)) + 1;
  const ways = routes.map((between, route) => {
    const types = [start, ...between, end];
    const steps = types.slice(1).map((_, i) => i);
    const columns = Array.from({ length: longest }, (_, i) => COLUMNS.map((c) => `${steps.includes(i) ? `s${i}.${c}` : 'NULL'} AS ${c}_${i}`).join(', '));
    const joins = steps.map((i) => (i === 0 ? 'ends s0' : `JOIN ends s${i} ON s${i}.near_id = s${i - 1}.far_id`)).join(' ');
    const typed = steps.map((i) => `s${i}.near_type = '${types[i]}' AND s${i}.far_type = '${types[i + 1]}'`);
    const last = steps.length - 1;
    return `(SELECT ${route} AS route, ${steps.length} AS steps, ${columns.join(', ')} FROM ${joins}
      WHERE ${typed.join(' AND ')} AND s0.near_id = ${sqlLiteral(from.id)} AND s${last}.far_id = ${sqlLiteral(to.id)} LIMIT ${between.length === 0 ? DIRECT_LINKS : 1})`;
  });
  return `WITH ends AS (
      SELECT a_type AS near_type, a_id AS near_id, b_type AS far_type, b_id AS far_id, * FROM records_links
      UNION ALL SELECT b_type, b_id, a_type, a_id, * FROM records_links)
    ${ways.join(' UNION ALL ')} ORDER BY route`;
}

/** The links of one way, from the first record to the second. */
export const linksOf = (row: Row): Link[] => Array.from({ length: Number(row.steps) }, (_, i) => Object.fromEntries(COLUMNS.map((c) => [c, row[`${c}_${i}`]])) as Link);
