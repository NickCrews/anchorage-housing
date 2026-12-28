/**
 * How much of each kind of link is made, and by what: a reviewer or a rule.
 * `linkage_coverage` counts it now; `linkage_history` keeps each day's last count.
 */

import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { integer, varchar } from 'drizzle-orm/pg-core';

import { ID_PREFIXES, linkedNames, nameFacts, nameLinks, nameMentionsResolved, orgRelations } from './nameViews.ts';
import { listingLodgings, listingNonDwellings, registrationNonDwellings } from './lodgingViews.ts';
import { aliased, cte, defineView, select, selectDistinct, sqlText, unionAll, withCtes } from './query.ts';
import { curatedListingRegistrations, curatedOrgs, curatedPeople, dwellingLinks, linkageHistory } from './schema.ts';
import { listings, registrations } from './views.ts';

/** From what, to what. */
export const LINKS = [
  'listing_dwelling',
  'listing_registration',
  'registration_dwelling',
  'owner_name',
  'registrant_name',
  'host_name',
  'cohost_name',
  'person_voter',
  'company_filing',
  'org_people',
] as const;
export type LinkKind = (typeof LINKS)[number];

type State = 'reviewed' | 'by_rule' | 'conflict' | 'unlinked' | 'not_applicable';

const state = (is: State): SQL => sql.raw(`'${is}'`);

/**
 * One row per kind of link and scope. scope 'str' counts active listings, and
 * the registrations, names, people and organizations behind active short-term
 * rentals; 'all' counts every one. not_applicable is what has nothing to
 * link to: a hotel's listing has no dwelling, 'Airbnb' names nobody.
 *
 * listing_dwelling       a listing to a dwelling whose parcel is known
 * listing_registration   a listing to a registration on file: the one it shows
 *                        (by_rule), unless a reviewer said it is another's, or
 *                        one a reviewer found
 * registration_dwelling  a registration to a dwelling whose parcel is known
 * owner_name, registrant_name, host_name, cohost_name
 *                        a name in the source to a person or organization
 * person_voter           a person to a voter. Some are not registered in Alaska.
 * company_filing         a company to its filing at the State
 * org_people             a company or trust to a person behind it
 */
export const linkageCoverage = defineView(
  'linkage_coverage',
  {
    link: varchar('link'),
    scope: varchar('scope'),
    reviewed: integer('reviewed'),
    byRule: integer('by_rule'),
    conflict: integer('conflict'),
    unlinked: integer('unlinked'),
    notApplicable: integer('not_applicable'),
  },
  () => {
    const l = aliased(listings, 'l');
    const r = aliased(registrations, 'r');
    const g = aliased(listingLodgings, 'g');
    const nl = aliased(listingNonDwellings, 'nl');
    const nr = aliased(registrationNonDwellings, 'nr');
    const d = aliased(dwellingLinks, 'd');
    const c = aliased(curatedListingRegistrations, 'c');
    const m = aliased(nameMentionsResolved, 'm');
    const n = aliased(linkedNames, 'n');
    const k = aliased(nameLinks, 'k');
    const f = aliased(nameFacts, 'f');
    const p = aliased(curatedPeople, 'p');
    const q = aliased(curatedOrgs, 'q');
    const o = aliased(orgRelations, 'o');

    const placed = cte(
      'placed',
      select(
        {
          source: d.source,
          sourceId: d.sourceId,
          state: sql`CASE WHEN count(${d.parcelId}) = 0 THEN ${state('unlinked')}
            WHEN bool_or(${d.rule} = 'reviewed') THEN ${state('reviewed')} ELSE ${state('by_rule')} END`,
        },
        sql`FROM ${d} GROUP BY ${d.source}, ${d.sourceId}`,
      ),
    );
    const lodged = cte('lodged', selectDistinct({ listingId: g.listingId }, sql`FROM ${g}`));
    const found = cte('found', selectDistinct({ listingId: c.listingId }, sql`FROM ${c} WHERE ${c.verdict} = 'is'`));
    const rejected = cte(
      'rejected',
      selectDistinct({ listingId: c.listingId, registrationId: c.registrationId }, sql`FROM ${c} WHERE ${c.verdict} = 'is_not'`),
    );
    const str = cte('str', selectDistinct({ linkedId: k.linkedId }, sql`FROM ${k} WHERE ${k.strActive}`));
    const known = cte(
      'known',
      unionAll(
        select({ linkedId: f.linkedId }, sql`FROM ${f} WHERE ${f.verdict} <> 'is_not'`),
        select({ linkedId: p.personId }, sql`FROM ${p}`),
        select({ linkedId: q.orgId }, sql`FROM ${q}`),
        select({ linkedId: o.orgId }, sql`FROM ${o}`),
      ),
    );
    const peopled = cte(
      'peopled',
      selectDistinct({ orgId: o.orgId }, sql`FROM ${o} WHERE starts_with(${o.linkedId}, 'psn')`),
    );

    const item = (link: LinkKind, isActive: SQLWrapper, is: SQL, from: SQL) =>
      select({ link: sql.raw(`'${link}'`), isActive: sql`${isActive}`, state: is }, from);
    const isStr = sql`${n.linkedId} IN (SELECT ${str.linkedId} FROM ${str})`;
    const fromTheState = (prefix: string) => sql`CASE WHEN NOT starts_with(${n.linkedId}, ${prefix}) THEN ${state('unlinked')}
      WHEN ${n.linkedId} IN (SELECT ${known.linkedId} FROM ${known}) THEN ${state('reviewed')} ELSE ${state('by_rule')} END`;
    const items = cte(
      'items',
      unionAll(
        item(
          'listing_dwelling',
          l.isActive,
          sql`CASE WHEN ${nl.listingId} IS NOT NULL THEN ${state('not_applicable')} ELSE coalesce(${placed.state}, ${state('unlinked')}) END`,
          sql`FROM ${l}
            LEFT JOIN ${placed} ON ${placed.source} = 'listing' AND ${placed.sourceId} = ${l.listingId}::VARCHAR
            LEFT JOIN ${nl} ON ${nl.listingId} = ${l.listingId}
            WHERE ${l.validTo} IS NULL`,
        ),
        item(
          'listing_registration',
          l.isActive,
          sql`CASE WHEN ${found.listingId} IS NOT NULL THEN ${state('reviewed')}
            WHEN ${r.registrationId} IS NOT NULL AND ${rejected.listingId} IS NULL THEN ${state('by_rule')}
            WHEN ${lodged.listingId} IS NOT NULL THEN ${state('not_applicable')} ELSE ${state('unlinked')} END`,
          sql`FROM ${l}
            LEFT JOIN ${r} ON ${r.registrationId} = ${l.registrationId}
            LEFT JOIN ${rejected} ON ${rejected.listingId} = ${l.listingId} AND ${rejected.registrationId} = ${l.registrationId}
            LEFT JOIN ${found} ON ${found.listingId} = ${l.listingId}
            LEFT JOIN ${lodged} ON ${lodged.listingId} = ${l.listingId}
            WHERE ${l.validTo} IS NULL`,
        ),
        item(
          'registration_dwelling',
          r.isActive,
          sql`CASE WHEN ${nr.registrationId} IS NOT NULL THEN ${state('not_applicable')} ELSE coalesce(${placed.state}, ${state('unlinked')}) END`,
          sql`FROM ${r}
            LEFT JOIN ${placed} ON ${placed.source} = 'registration' AND ${placed.sourceId} = ${r.registrationId}
            LEFT JOIN ${nr} ON ${nr.registrationId} = ${r.registrationId}`,
        ),
        ...(['owner', 'registrant', 'host', 'cohost'] as const).map((role) =>
          item(
            `${role}_name`,
            m.strActive,
            sql`CASE WHEN ${m.status} = 'ignored' THEN ${state('not_applicable')}
              WHEN ${m.status} <> 'linked' THEN ${m.status}
              WHEN starts_with(${m.rule}, 'reviewed') THEN ${state('reviewed')} ELSE ${state('by_rule')} END`,
            sql`FROM ${m} WHERE ${m.role} = ${role}`,
          ),
        ),
        item('person_voter', isStr, fromTheState(ID_PREFIXES.voter), sql`FROM ${n} WHERE ${n.kind} = 'person'`),
        item('company_filing', isStr, fromTheState(ID_PREFIXES.filing), sql`FROM ${n} WHERE ${n.kind} = 'company'`),
        item(
          'org_people',
          isStr,
          sql`CASE WHEN ${n.linkedId} IN (SELECT ${peopled.orgId} FROM ${peopled}) THEN ${state('reviewed')} ELSE ${state('unlinked')} END`,
          sql`FROM ${n} WHERE ${n.kind} IN ('company', 'trust')`,
        ),
      ),
    );
    const count = (is: State) => sql`count(*) FILTER (WHERE ${items.state} = ${state(is)})::INTEGER`;
    const counted = (scope: 'str' | 'all') =>
      select(
        {
          link: items.link,
          scope: sql`${scope}`,
          reviewed: count('reviewed'),
          byRule: count('by_rule'),
          conflict: count('conflict'),
          unlinked: count('unlinked'),
          notApplicable: count('not_applicable'),
        },
        sql`FROM ${items} ${scope === 'str' ? sql`WHERE ${items.isActive}` : sql``} GROUP BY ${items.link}`,
      );
    return withCtes([placed, lodged, found, rejected, str, known, peopled, items], unionAll(counted('str'), counted('all')));
  },
  {
    comment:
      'How many of each kind of link are made by a reviewer, by_rule, in conflict, unlinked or not_applicable. scope str: behind active short-term rentals; all: every one.',
  },
);

/** Keep today's count of `linkage_coverage` in `linkage_history`, over an earlier one of the day. */
export function recordCoverageSql(day: string): string {
  const { day: dayColumn } = linkageHistory;
  return [
    sql`DELETE FROM ${linkageHistory} WHERE ${sql.identifier(dayColumn.name)} = ${day}::DATE`,
    sql`INSERT INTO ${linkageHistory} BY NAME SELECT ${day}::DATE AS ${sql.identifier(dayColumn.name)}, * FROM ${linkageCoverage}`,
  ]
    .map((statement) => `${sqlText(statement)};`)
    .join('\n');
}
