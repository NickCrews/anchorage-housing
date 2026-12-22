import { sql } from 'drizzle-orm';
import { boolean, integer, varchar } from 'drizzle-orm/pg-core';

import { day, hugeint, id } from './columnTypes.ts';
import { aliased, columnsOf, cte, defineView, select, struct, structField, unionAll, withCtes, subquery } from './query.ts';
import { airbnbHostObservations, airbnbListingObservations, airbnbScrapeRuns } from './schema.ts';

const RETIREMENT_GRACE_DAYS = 5;

const scrapeDates = subquery(
  'dates',
  unionAll(
    select({ scrapeDate: sql`max(${airbnbListingObservations.scrapeDate})` }, sql`FROM ${airbnbListingObservations}`),
    select(
      { scrapeDate: sql`max(${airbnbScrapeRuns.scrapeDate})` },
      sql`FROM ${airbnbScrapeRuns} WHERE ${airbnbScrapeRuns.listingsSeen} IS NOT NULL`,
    ),
  ),
);

export const latestScrapeDate = defineView(
  'latest_scrape_date',
  { scrapeDate: day('scrape_date') },
  select({ scrapeDate: sql`max(${scrapeDates.scrapeDate})` }, sql`FROM ${scrapeDates}`),
);

const o = aliased(airbnbHostObservations, 'o');

const impliedHostingStart = sql`(${o.scrapeDate} - to_months(12 * ${o.timeAsHostYears} + ${o.timeAsHostMonths}))::DATE`;

export const hostActivity = defineView(
  'host_activity',
  {
    hostId: id('host_id'),
    firstSeenDate: day('first_seen_date'),
    lastSeenDate: day('last_seen_date'),
    profileSeenDate: day('profile_seen_date'),
    hostingStartedOn: day('hosting_started_on'),
    hostingStartSpreadDays: integer('hosting_start_spread_days'),
    yearsHosting: integer('years_hosting'),
    isActive: boolean('is_active'),
  },
  select(
    {
      hostId: o.hostId,
      firstSeenDate: sql`min(${o.scrapeDate})`,
      lastSeenDate: sql`max(${o.scrapeDate})`,
      profileSeenDate: sql`max(${o.scrapeDate}) FILTER (WHERE ${o.profileReadOk})`,
      hostingStartedOn: sql`min(${impliedHostingStart}) FILTER (WHERE ${o.profileReadOk})`,
      hostingStartSpreadDays: sql`date_diff(
        'day',
        min(${impliedHostingStart}) FILTER (WHERE ${o.profileReadOk}),
        max(${impliedHostingStart}) FILTER (WHERE ${o.profileReadOk})
      )::INTEGER`,
      yearsHosting: sql`arg_max(${o.timeAsHostYears}, ${o.scrapeDate})
        FILTER (WHERE ${o.profileReadOk} AND ${o.timeAsHostYears} IS NOT NULL)`,
      isActive: sql`max(${o.scrapeDate}) >= (
        SELECT ${latestScrapeDate.scrapeDate} FROM ${latestScrapeDate}
      ) - INTERVAL ${RETIREMENT_GRACE_DAYS} DAY`,
    },
    sql`FROM ${o} GROUP BY ${o.hostId}`,
  ),
);

const observed = cte(
  'observed',
  select(
    {
      hostId: o.hostId,
      scrapeDate: o.scrapeDate,
      profile: sql<{ name: string | null; about: string | null }>`CASE WHEN ${o.profileReadOk} THEN ${struct({ name: o.name, about: o.about })} END`,
    },
    sql`FROM ${o}`,
  ),
);

const carried = cte(
  'carried',
  select(
    {
      hostId: observed.hostId,
      scrapeDate: observed.scrapeDate,
      profile: sql<{ name: string | null; about: string | null }>`last_value(${observed.profile} IGNORE NULLS) OVER (
        PARTITION BY ${observed.hostId} ORDER BY ${observed.scrapeDate}
      )`,
    },
    sql`FROM ${observed}`,
  ),
);

const marked = cte(
  'marked',
  select(
    {
      ...columnsOf(carried),
      // Wrapped so "no card read yet" (a NULL profile) differs from lag()'s
      // NULL on the first row.
      opensVersion: sql`CASE WHEN ${struct({ p: carried.profile })}
        IS DISTINCT FROM lag(${struct({ p: carried.profile })}) OVER (
          PARTITION BY ${carried.hostId} ORDER BY ${carried.scrapeDate}
        ) THEN 1 ELSE 0 END`,
    },
    sql`FROM ${carried}`,
  ),
);

const numbered = cte(
  'numbered',
  select(
    {
      ...columnsOf(marked),
      versionNo: sql`sum(${marked.opensVersion}) OVER (PARTITION BY ${marked.hostId} ORDER BY ${marked.scrapeDate})`,
    },
    sql`FROM ${marked}`,
  ),
);

const aggregated = cte(
  'aggregated',
  select(
    {
      hostId: numbered.hostId,
      versionNo: numbered.versionNo,
      validFrom: sql`min(${numbered.scrapeDate})`,
      versionLastSeenDate: sql`max(${numbered.scrapeDate})`,
      profile: sql<{ name: string | null; about: string | null }>`any_value(${numbered.profile})`,
    },
    sql`FROM ${numbered} GROUP BY ${numbered.hostId}, ${numbered.versionNo}`,
  ),
);

export const hostVersions = defineView(
  'host_versions',
  {
    hostId: id('host_id'),
    versionNo: hugeint('version_no'),
    validFrom: day('valid_from'),
    versionLastSeenDate: day('version_last_seen_date'),
    name: varchar('name'),
    about: varchar('about'),
    validTo: day('valid_to'),
  },
  withCtes(
    [observed, carried, marked, numbered, aggregated],
    select(
      {
        hostId: aggregated.hostId,
        versionNo: aggregated.versionNo,
        validFrom: aggregated.validFrom,
        versionLastSeenDate: aggregated.versionLastSeenDate,
        name: structField(aggregated.profile, 'name'),
        about: structField(aggregated.profile, 'about'),
        validTo: sql`lead(${aggregated.validFrom}) OVER (PARTITION BY ${aggregated.hostId} ORDER BY ${aggregated.versionNo})`,
      },
      sql`FROM ${aggregated}`,
    ),
  ),
);

const v = aliased(hostVersions, 'v');
const a = aliased(hostActivity, 'a');

export const hosts = defineView(
  'hosts',
  {
    hostId: id('host_id'),
    name: varchar('name'),
    about: varchar('about'),
    hostingStartedOn: day('hosting_started_on'),
    hostingStartedYear: integer('hosting_started_year'),
    yearsHosting: integer('years_hosting'),
    hostingStartSpreadDays: integer('hosting_start_spread_days'),
    profileSeenDate: day('profile_seen_date'),
    firstSeenDate: day('first_seen_date'),
    lastSeenDate: day('last_seen_date'),
    versionNo: hugeint('version_no'),
    versionLastSeenDate: day('version_last_seen_date'),
    validFrom: day('valid_from'),
    validTo: day('valid_to'),
    isActive: boolean('is_active'),
  },
  select(
    {
      hostId: v.hostId,
      name: v.name,
      about: v.about,
      hostingStartedOn: a.hostingStartedOn,
      hostingStartedYear: sql`year(${a.hostingStartedOn})::INTEGER`,
      yearsHosting: a.yearsHosting,
      hostingStartSpreadDays: a.hostingStartSpreadDays,
      profileSeenDate: a.profileSeenDate,
      firstSeenDate: a.firstSeenDate,
      lastSeenDate: a.lastSeenDate,
      versionNo: v.versionNo,
      versionLastSeenDate: v.versionLastSeenDate,
      validFrom: v.validFrom,
      validTo: v.validTo,
      isActive: sql`${v.validTo} IS NULL AND ${a.isActive}`,
    },
    sql`FROM ${v} JOIN ${a} ON ${a.hostId} = ${v.hostId}`,
  ),
);
