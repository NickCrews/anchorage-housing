/**
 * The listing, host, registry, freshness and Facebook views. Everything
 * downstream reads the views rather than the tables in `schema.ts`.
 *
 * `listings` is derived from `airbnb_listing_observations`: `listing_versions`
 * rebuilds `valid_from`/`valid_to` with gaps-and-islands, and
 * `listing_activity` derives first/last/page-seen dates. Deriving keeps those
 * dates consistent with the observations (including for relisted listings)
 * and lets a version-logic bug be fixed by editing a view rather than
 * backfilling the only copy of the archive. `hosts` is built from
 * `airbnb_host_observations` the same way.
 *
 * `licenses` has one row per visible license with its latest page read,
 * `registrations` one row per STR Certificate number on a Short-Term Rentals
 * license, and `listings_active_with_registration` joins Airbnb listings to
 * it on the registration id. `licenses` and `registrations` take parcel
 * attributes from `property_parcels` on `parcel_id`. Cleaning (the `'None'`
 * business name, the no-match placeholder coordinate) happens in the views,
 * so the raw tables can always be re-derived.
 *
 * The database has the views its migrations create: see "Changing the
 * schema" in CONTRIBUTING.md.
 */

import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { boolean, doublePrecision, integer, varchar, type PgColumn, type PgTable } from 'drizzle-orm/pg-core';

import { day, hugeint, id, naiveTimestamp, varcharList } from './columnTypes.ts';
import {
  aliased,
  columnsOf,
  cte,
  defineView,
  omit,
  select,
  selectDistinct,
  struct,
  structField,
  subquery,
  union,
  unionAll,
  unnest,
  withCtes,
  withTypeOf,
} from './query.ts';
import {
  airbnbCalendarStatus,
  airbnbHostObservations,
  airbnbListingFirstReviews,
  airbnbListingObservations,
  airbnbListingPhotos,
  airbnbScrapeRuns,
  curatedListingRegistrations,
  facebookGroups,
  facebookImportRuns,
  facebookOfferPrices,
  facebookOffers,
  facebookPostOccurrences,
  hudScrapeRuns,
  licenseIssuances,
  licenseLocations,
  licenseSubmittals,
  muniAddressGeocodes,
  muniLicenseHiddenReads,
  muniLicensePageReads,
  muniLicenseScrapeRuns,
  muniPermitScrapeRuns,
  muniStrRegistrationObservations,
  propertyParcels,
  propertyParcelScrapeRuns,
  stateScrapeRuns,
  stateVoterListLoads,
  type LicenseIssuance,
  type LicenseLocation,
} from './schema.ts';

/**
 * In a parcel's `exemption_types_all` when its owner claims to live there:
 * part of both `OWNERS PRIMARY RESIDENCE` and `SENIOR SELF: PRIMARY RESI`,
 * either of which a parcel can have without the other.
 */
export const HOMEOWNER_EXEMPTION = 'PRIMARY RES';

/** Land uses with nothing to live in, unless the Muni appraises a building there. */
const BARE_LAND = '(?i)vacant|right of way|common element|unfinished';

/**
 * A parcel's living units. The Muni's records of some condos and single-family
 * houses carry the count of their whole development (80 on each of 70 houses),
 * and one of a mini-warehouse its storage units, so 3 or more on one of those
 * is read as 1. A house with 2 can have an apartment. Bare land with no
 * building carries the count of what stood, stands beside or is planned there,
 * and is read as 0.
 */
export function livingUnits(p: { totalLivingUnits: SQLWrapper; landUse: SQLWrapper; appraisedBuildingValue: SQLWrapper }): SQL {
  return sql`CASE WHEN regexp_matches(${p.landUse}, ${BARE_LAND}) AND coalesce(${p.appraisedBuildingValue}, 0) = 0 THEN 0
    WHEN ${p.totalLivingUnits} > 2 AND ${p.landUse} IN ('Condo (Fee simple)', 'Residential 1 Family', 'Mini - Warehouse') THEN 1
    ELSE ${p.totalLivingUnits} END`;
}

/**
 * Days a listing may be absent from search before `listings.is_active` goes
 * false. Search occasionally omits a listing for a day.
 */
export const RETIREMENT_GRACE_DAYS = 5;

// --------------------------------------------------------------------------
// Listings

/** Scrape dates of the Airbnb runs that completed their writes; the counts of the others are NULL. */
const completedRuns = sql`FROM ${airbnbScrapeRuns} WHERE ${airbnbScrapeRuns.listingsSeen} IS NOT NULL`;

/**
 * The date retirement is measured from: the latest run that completed its
 * writes. Observations alone would stop advancing on a day with no
 * listings; `airbnb_scrape_runs` alone would include failed runs, whose
 * counts are NULL.
 */
export const latestScrapeDate = defineView(
  'latest_scrape_date',
  {
    scrapeDate: day('scrape_date'),
  },
  () => {
    const latest = subquery(
      'latest',
      unionAll(
        select(
          { scrapeDate: sql`max(${airbnbListingObservations.scrapeDate})` },
          sql`FROM ${airbnbListingObservations}`,
        ),
        select({ scrapeDate: sql`max(${airbnbScrapeRuns.scrapeDate})` }, completedRuns),
      ),
    );
    return select({ scrapeDate: sql`max(${latest.scrapeDate})` }, sql`FROM ${latest}`);
  },
);

const latestScrape = sql`(SELECT ${latestScrapeDate.scrapeDate} FROM ${latestScrapeDate})`;

/** Whether the latest of a group's `scrapeDate`s is within the grace window of the latest scrape. */
const seenRecently = (scrapeDate: SQLWrapper): SQL =>
  sql`max(${scrapeDate}) >= ${latestScrape} - INTERVAL ${RETIREMENT_GRACE_DAYS} DAY`;

/**
 * Per listing: first and last seen, last successful page read, and whether
 * it is active. A listing is active if seen within RETIREMENT_GRACE_DAYS
 * of the latest scrape, because search occasionally omits a listing for a
 * day.
 */
export const listingActivity = defineView(
  'listing_activity',
  {
    listingId: id('listing_id'),
    firstSeenDate: day('first_seen_date'),
    lastSeenDate: day('last_seen_date'),
    pageSeenDate: day('page_seen_date'),
    isActive: boolean('is_active'),
  },
  () => {
    const o = aliased(airbnbListingObservations, 'o');
    return select(
      {
        listingId: o.listingId,
        firstSeenDate: sql`min(${o.scrapeDate})`,
        lastSeenDate: sql`max(${o.scrapeDate})`,
        pageSeenDate: sql`max(${o.scrapeDate}) FILTER (WHERE ${o.pageFetchOk})`,
        isActive: seenRecently(o.scrapeDate),
      },
      sql`FROM ${o} GROUP BY ${o.listingId}`,
    );
  },
);

/** SCD2 versions. A version runs from the first day an attribute set was observed until the next distinct set appears. */
export const listingVersions = defineView(
  'listing_versions',
  {
    listingId: id('listing_id'),
    versionNo: hugeint('version_no'),
    validFrom: day('valid_from'),
    versionLastSeenDate: day('version_last_seen_date'),
    name: varchar('name'),
    locationLat: doublePrecision('location_lat'),
    locationLng: doublePrecision('location_lng'),
    url: varchar('url'),
    badges: varcharList('badges'),
    locationIsExact: boolean('location_is_exact'),
    locationExactAddress: varchar('location_exact_address'),
    locationSubtitle: varchar('location_subtitle'),
    locationVerified: boolean('location_verified'),
    registrationId: varchar('registration_id'),
    claimsExempt: boolean('claims_exempt'),
    hostId: id('host_id'),
    listingType: varchar('listing_type'),
    buildingType: varchar('building_type'),
    guestCapacity: integer('guest_capacity'),
    beds: integer('beds'),
    bedrooms: varchar('bedrooms'),
    bathrooms: varchar('bathrooms'),
    validTo: day('valid_to'),
  },
  () => {
    const o = aliased(airbnbListingObservations, 'o');

    // The listing-page fields, so a listing changing hands, converting from an
    // entire home to a private room, changing its building type, or changing
    // its guest, bed, bedroom or bathroom count opens a version.
    const page = struct({
      locationIsExact: o.locationIsExact,
      locationExactAddress: o.locationExactAddress,
      locationSubtitle: o.locationSubtitle,
      locationVerified: o.locationVerified,
      registrationId: o.registrationId,
      // False, not NULL, on rows from before registration_text was stored, so
      // they key the same as later rows; claims_exempt below is NULL on
      // versions with no such later row.
      claimsExempt: sql`coalesce(${o.registrationId} IS NULL AND trim(${o.registrationText}) ILIKE 'exempt', false)`,
      hostId: o.hostId,
      listingType: o.listingType,
      buildingType: o.buildingType,
      guestCapacity: o.guestCapacity,
      beds: o.beds,
      bedrooms: o.bedrooms,
      bathrooms: o.bathrooms,
    });
    const observed = cte(
      'observed',
      select(
        {
          listingId: o.listingId,
          scrapeDate: o.scrapeDate,
          name: o.name,
          locationLat: o.locationLat,
          locationLng: o.locationLng,
          url: o.url,
          badges: o.badges,
          // NULL when the page fetch failed, so the carry-forward skips it.
          // Carrying the whole struct keeps "read the page, no registration
          // id" (a struct holding a NULL) distinct from "page not read"
          // (a NULL struct).
          page: withTypeOf(page, sql`CASE WHEN ${o.pageFetchOk} THEN ${page} END`),
          // Whether claims_exempt was read rather than defaulted; outside the
          // version key.
          registrationTextRead: sql`CASE WHEN ${o.pageFetchOk} THEN ${o.registrationText} IS NOT NULL END`,
        },
        sql`FROM ${o}`,
      ),
    );

    const lastRead = <E extends SQLWrapper>(value: E) =>
      withTypeOf(
        value,
        sql`last_value(${value} IGNORE NULLS) OVER (PARTITION BY ${observed.listingId} ORDER BY ${observed.scrapeDate})`,
      );
    const carried = cte(
      'carried',
      select(
        {
          ...columnsOf(observed),
          page: lastRead(observed.page),
          registrationTextRead: lastRead(observed.registrationTextRead),
        },
        sql`FROM ${observed}`,
      ),
    );

    // Attributes whose change opens a new version. Excludes values that
    // change most days (rating, review count, price hint and quote) and
    // `url`, which is derived from `listing_id`. Coordinates are rounded to
    // 6dp so float noise doesn't open a version. Photos are stored
    // separately and never open one: hosts reorder and replace photos far
    // more often than the listing itself changes.
    const versionKey = struct({
      name: carried.name,
      lat: sql`round(${carried.locationLat}, 6)`,
      lng: sql`round(${carried.locationLng}, 6)`,
      badges: sql`list_sort(${carried.badges})`,
      page: carried.page,
    });
    const keyed = cte('keyed', select({ ...columnsOf(carried), versionKey }, sql`FROM ${carried}`));

    const marked = cte(
      'marked',
      select(
        {
          ...columnsOf(keyed),
          opensVersion: sql`CASE WHEN ${keyed.versionKey} IS DISTINCT FROM lag(${keyed.versionKey}) OVER (
            PARTITION BY ${keyed.listingId} ORDER BY ${keyed.scrapeDate}
          ) THEN 1 ELSE 0 END`,
        },
        sql`FROM ${keyed}`,
      ),
    );

    const numbered = cte(
      'numbered',
      select(
        {
          ...columnsOf(marked),
          versionNo: sql`sum(${marked.opensVersion}) OVER (PARTITION BY ${marked.listingId} ORDER BY ${marked.scrapeDate})`,
        },
        sql`FROM ${marked}`,
      ),
    );

    // Every row in a group has the same version_key, so any_value is exact.
    const anyValue = <E extends SQLWrapper>(value: E) => withTypeOf(value, sql`any_value(${value})`);
    const v = cte(
      'aggregated',
      select(
        {
          listingId: numbered.listingId,
          versionNo: numbered.versionNo,
          validFrom: sql`min(${numbered.scrapeDate})`,
          versionLastSeenDate: sql`max(${numbered.scrapeDate})`,
          name: anyValue(numbered.name),
          locationLat: anyValue(numbered.locationLat),
          locationLng: anyValue(numbered.locationLng),
          url: anyValue(numbered.url),
          badges: anyValue(numbered.badges),
          page: anyValue(numbered.page),
          registrationTextRead: sql`bool_or(${numbered.registrationTextRead})`,
        },
        sql`FROM ${numbered} GROUP BY ${numbered.listingId}, ${numbered.versionNo}`,
      ),
    );

    return withCtes(
      [observed, carried, keyed, marked, numbered, v],
      select(
        {
          ...omit(columnsOf(v), 'page', 'registrationTextRead'),
          locationIsExact: structField(v.page, 'locationIsExact'),
          locationExactAddress: structField(v.page, 'locationExactAddress'),
          locationSubtitle: structField(v.page, 'locationSubtitle'),
          locationVerified: structField(v.page, 'locationVerified'),
          registrationId: structField(v.page, 'registrationId'),
          claimsExempt: sql`CASE WHEN ${v.registrationTextRead} THEN ${structField(v.page, 'claimsExempt')} END`,
          hostId: structField(v.page, 'hostId'),
          listingType: structField(v.page, 'listingType'),
          buildingType: structField(v.page, 'buildingType'),
          guestCapacity: structField(v.page, 'guestCapacity'),
          beds: structField(v.page, 'beds'),
          bedrooms: structField(v.page, 'bedrooms'),
          bathrooms: structField(v.page, 'bathrooms'),
          validTo: sql`lead(${v.validFrom}) OVER (PARTITION BY ${v.listingId} ORDER BY ${v.versionNo})`,
        },
        sql`FROM ${v}`,
      ),
    );
  },
);

const listingColumns = {
  listingId: id('listing_id'),
  name: varchar('name'),
  listingType: varchar('listing_type'),
  buildingType: varchar('building_type'),
  guestCapacity: integer('guest_capacity'),
  beds: integer('beds'),
  bedrooms: varchar('bedrooms'),
  bathrooms: varchar('bathrooms'),
  locationLat: doublePrecision('location_lat'),
  locationLng: doublePrecision('location_lng'),
  url: varchar('url'),
  badges: varcharList('badges'),
  locationIsExact: boolean('location_is_exact'),
  locationExactAddress: varchar('location_exact_address'),
  locationSubtitle: varchar('location_subtitle'),
  locationVerified: boolean('location_verified'),
  registrationId: varchar('registration_id'),
  claimsExempt: boolean('claims_exempt'),
  hostId: id('host_id'),
  pageSeenDate: day('page_seen_date'),
  firstSeenDate: day('first_seen_date'),
  lastSeenDate: day('last_seen_date'),
  firstReviewDate: day('first_review_date'),
  firstAvailableDateEst: day('first_available_date_est'),
  versionNo: hugeint('version_no'),
  versionLastSeenDate: day('version_last_seen_date'),
  validFrom: day('valid_from'),
  validTo: day('valid_to'),
  isActive: boolean('is_active'),
};

/** The dimension every downstream query reads. */
export const listings = defineView('listings', listingColumns, () => {
  const v = aliased(listingVersions, 'v');
  const a = aliased(listingActivity, 'a');
  const r = aliased(airbnbListingFirstReviews, 'r');
  return select(
    {
      ...columnsOf(v),
      pageSeenDate: a.pageSeenDate,
      firstSeenDate: a.firstSeenDate,
      lastSeenDate: a.lastSeenDate,
      firstReviewDate: r.firstReviewDate,
      // The earlier of the first review and first_seen_date: the room was
      // listed on or before this date. An estimate, not the true listing
      // date: it can only be too late, never too early. A room with no
      // reviews from before this project saw it gets first_seen_date and looks
      // newer than it may be. `least` skips NULLs, so a listing with no
      // reviews, or not yet resolved, gets first_seen_date.
      firstAvailableDateEst: sql`least(${r.firstReviewDate}, ${a.firstSeenDate})`,
      isActive: sql`${v.validTo} IS NULL AND ${a.isActive}`,
    },
    sql`FROM ${v}
      JOIN ${a} ON ${a.listingId} = ${v.listingId}
      LEFT JOIN ${r} ON ${r.listingId} = ${v.listingId}`,
  );
});

export const listingsActive = defineView('listings_active', listingColumns, () =>
  select(columnsOf(listings), sql`FROM ${listings} WHERE ${listings.isActive}`),
);

/** Each listing's most recent photo set. */
export const listingPhotosCurrent = defineView(
  'listing_photos_current',
  {
    listingId: id('listing_id'),
    photoUrls: varcharList('photo_urls'),
    photoCount: integer('photo_count'),
    photosValidFrom: day('photos_valid_from'),
  },
  () => {
    const p = aliased(airbnbListingPhotos, 'p');
    return select(
      {
        listingId: p.listingId,
        photoUrls: p.photoUrls,
        photoCount: sql`len(${p.photoUrls})::INTEGER`,
        photosValidFrom: p.validFrom,
      },
      sql`FROM ${p} QUALIFY row_number() OVER (PARTITION BY ${p.listingId} ORDER BY ${p.validFrom} DESC) = 1`,
    );
  },
);

/**
 * The current version of each night, minus the future nights of inactive
 * listings.
 *
 * An inactive listing's calendar is no longer fetched, so its future nights
 * stay is_current for up to twelve months. Nights up to its last_seen_date
 * are real observations and are kept.
 *
 * A (listing, night) with no row here is not a zero: the listing had not been
 * scraped yet, had retired, the night is past Airbnb's ~12-month window, or
 * its calendar was never read. Only the second is a fact about the rental,
 * and the missing row cannot say which applies.
 */
export const calendarCurrent = defineView(
  'calendar_current',
  {
    listingId: id('listing_id'),
    nightDate: day('night_date'),
    available: boolean('available'),
    minNights: integer('min_nights'),
    statusHash: varchar('status_hash'),
    validFrom: day('valid_from'),
    validTo: day('valid_to'),
    isCurrent: boolean('is_current'),
  },
  () => {
    const c = aliased(airbnbCalendarStatus, 'c');
    const a = aliased(listingActivity, 'a');
    return select(
      columnsOf(c),
      sql`FROM ${c} JOIN ${a} ON ${a.listingId} = ${c.listingId}
        WHERE ${c.isCurrent} AND (${a.isActive} OR ${c.nightDate} <= ${a.lastSeenDate})`,
    );
  },
);

// --------------------------------------------------------------------------
// Hosts

/**
 * Per host: first and last seen, last card read, and whether active, on
 * the same rule as `listing_activity`. `hosting_started_on` is the earliest
 * start date any reading implies, and `hosting_start_spread_days` how far
 * the readings disagree. Month rounding alone keeps the spread under about a
 * month; the `host_start_date_stable` check warns beyond that.
 */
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
  () => {
    const o = aliased(airbnbHostObservations, 'o');
    // The start date one `timeAsHost` reading implies. Airbnb reports whole
    // months, so this lands up to a month after the true start depending on
    // the day of the month it was read. The minimum over all readings is
    // taken, which is why the start date is an aggregate rather than part of
    // the host version key.
    const impliedStart = sql`(${o.scrapeDate} - to_months(12 * ${o.timeAsHostYears} + ${o.timeAsHostMonths}))::DATE`;
    const earliestStart = sql`min(${impliedStart}) FILTER (WHERE ${o.profileReadOk})`;
    const latestStart = sql`max(${impliedStart}) FILTER (WHERE ${o.profileReadOk})`;
    return select(
      {
        hostId: o.hostId,
        firstSeenDate: sql`min(${o.scrapeDate})`,
        lastSeenDate: sql`max(${o.scrapeDate})`,
        profileSeenDate: sql`max(${o.scrapeDate}) FILTER (WHERE ${o.profileReadOk})`,
        hostingStartedOn: earliestStart,
        hostingStartSpreadDays: sql`date_diff('day', ${earliestStart}, ${latestStart})::INTEGER`,
        // Whole years of `timeAsHost` at the latest reading.
        yearsHosting: sql`arg_max(${o.timeAsHostYears}, ${o.scrapeDate})
          FILTER (WHERE ${o.profileReadOk} AND ${o.timeAsHostYears} IS NOT NULL)`,
        isActive: seenRecently(o.scrapeDate),
      },
      sql`FROM ${o} GROUP BY ${o.hostId}`,
    );
  },
);

/**
 * Gaps-and-islands over (name, about), as in `listing_versions`. A day
 * whose card was not read contributes a NULL profile, which the carry-forward
 * skips, so a failed read neither blanks the host nor opens a version.
 * `timeAsHost` grows monthly, so it is summarized in `host_activity`
 * rather than versioned.
 */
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
  () => {
    const o = aliased(airbnbHostObservations, 'o');
    const profile = struct({ name: o.name, about: o.about });
    const observed = cte(
      'observed',
      select(
        {
          hostId: o.hostId,
          scrapeDate: o.scrapeDate,
          profile: withTypeOf(profile, sql`CASE WHEN ${o.profileReadOk} THEN ${profile} END`),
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
          profile: withTypeOf(
            observed.profile,
            sql`last_value(${observed.profile} IGNORE NULLS) OVER (
              PARTITION BY ${observed.hostId} ORDER BY ${observed.scrapeDate}
            )`,
          ),
        },
        sql`FROM ${observed}`,
      ),
    );

    // Wrapped so "no card read yet" (a NULL profile) differs from lag()'s
    // NULL on the first row.
    const wrapped = struct({ profile: carried.profile });
    const marked = cte(
      'marked',
      select(
        {
          ...columnsOf(carried),
          opensVersion: sql`CASE WHEN ${wrapped} IS DISTINCT FROM lag(${wrapped}) OVER (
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

    const v = cte(
      'aggregated',
      select(
        {
          hostId: numbered.hostId,
          versionNo: numbered.versionNo,
          validFrom: sql`min(${numbered.scrapeDate})`,
          versionLastSeenDate: sql`max(${numbered.scrapeDate})`,
          profile: withTypeOf(numbered.profile, sql`any_value(${numbered.profile})`),
        },
        sql`FROM ${numbered} GROUP BY ${numbered.hostId}, ${numbered.versionNo}`,
      ),
    );

    return withCtes(
      [observed, carried, marked, numbered, v],
      select(
        {
          ...omit(columnsOf(v), 'profile'),
          name: structField(v.profile, 'name'),
          about: structField(v.profile, 'about'),
          validTo: sql`lead(${v.validFrom}) OVER (PARTITION BY ${v.hostId} ORDER BY ${v.versionNo})`,
        },
        sql`FROM ${v}`,
      ),
    );
  },
);

/** The host dimension. Join to `listings` on host_id; filter `is_active` for one row per host. */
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
  () => {
    const v = aliased(hostVersions, 'v');
    const a = aliased(hostActivity, 'a');
    return select(
      {
        ...columnsOf(v),
        ...omit(columnsOf(a), 'hostId'),
        hostingStartedYear: sql`year(${a.hostingStartedOn})::INTEGER`,
        isActive: sql`${v.validTo} IS NULL AND ${a.isActive}`,
      },
      sql`FROM ${v} JOIN ${a} ON ${a.hostId} = ${v.hostId}`,
    );
  },
);

/** The date of each completed run, by `latest_scrape_date`'s definition. A CTE's query. */
const everyRunDate = () => {
  const o = aliased(airbnbListingObservations, 'o');
  return union(
    select({ scrapeDate: o.scrapeDate }, sql`FROM ${o}`),
    select({ scrapeDate: airbnbScrapeRuns.scrapeDate }, completedRuns),
  );
};

/**
 * Listings per host per completed run date. Counts only: no threshold
 * marking a commercial host is stored; that line is drawn downstream.
 *
 * Primary hosts only, so the whole archive is comparable. Portfolios with
 * co-hosted listings are in `host_profile_portfolios`.
 *
 * listings_active     listings held by the host that were active on
 *                     scrape_date: the `listing_activity.is_active` rule
 *                     evaluated as of that date.
 * listings_ever_seen  distinct listings observed under the host on or before
 *                     scrape_date, active or not.
 *
 * A row exists for every run date from the host's first observation on, so
 * a portfolio winding down reads as zeros rather than missing rows. A
 * listing's host is carried forward past failed page fetches as in
 * `listing_versions`, so the latest date agrees with
 * `listings_active.host_id`. A listing whose page was never read has no
 * known host and is counted under nobody.
 *
 * An Anchorage host listing portfolio: only the host's listings inside the
 * Muni are counted, not the ones they hold elsewhere. That is a
 * limit of the data and not the question anyone is asking: a host running
 * forty dwellings from Palmer is a large operator with two listings here, but
 * nothing Airbnb publishes to us carries a host's total. See issue #34.
 */
export const hostListingPortfolios = defineView(
  'host_listing_portfolios',
  {
    hostId: id('host_id'),
    scrapeDate: day('scrape_date'),
    listingsActive: integer('listings_active'),
    listingsEverSeen: integer('listings_ever_seen'),
  },
  () => {
    const o = aliased(airbnbListingObservations, 'o');
    // A struct, so "read the page, no host" is not skipped over the way
    // "page not read" is.
    const host = struct({ hostId: o.hostId });
    const lastHost = withTypeOf(
      host,
      sql`last_value(CASE WHEN ${o.pageFetchOk} THEN ${host} END IGNORE NULLS) OVER (
        PARTITION BY ${o.listingId} ORDER BY ${o.scrapeDate}
      )`,
    );
    const held = cte(
      'held',
      select(
        { listingId: o.listingId, scrapeDate: o.scrapeDate, hostId: structField(lastHost, 'hostId') },
        sql`FROM ${o}`,
      ),
    );

    const runDates = cte('run_dates', everyRunDate());

    // Each listing active on each run date, held by whoever its latest
    // observation on or before that date names.
    const active = cte(
      'active',
      select(
        { scrapeDate: runDates.scrapeDate, listingId: held.listingId, hostId: held.hostId },
        sql`FROM ${runDates}
          JOIN ${held}
            ON ${held.scrapeDate} BETWEEN ${runDates.scrapeDate} - INTERVAL ${RETIREMENT_GRACE_DAYS} DAY
              AND ${runDates.scrapeDate}
          QUALIFY row_number() OVER (
            PARTITION BY ${runDates.scrapeDate}, ${held.listingId} ORDER BY ${held.scrapeDate} DESC
          ) = 1`,
      ),
    );
    const activeCounts = cte(
      'active_counts',
      select(
        { hostId: active.hostId, scrapeDate: active.scrapeDate, listingsActive: sql`count(*)` },
        sql`FROM ${active} WHERE ${active.hostId} IS NOT NULL GROUP BY ${active.hostId}, ${active.scrapeDate}`,
      ),
    );

    const firstHeld = cte(
      'first_held',
      select(
        { hostId: held.hostId, listingId: held.listingId, scrapeDate: sql`min(${held.scrapeDate})` },
        sql`FROM ${held} WHERE ${held.hostId} IS NOT NULL GROUP BY ${held.hostId}, ${held.listingId}`,
      ),
    );
    const newlySeen = cte(
      'newly_seen',
      select(
        { hostId: firstHeld.hostId, scrapeDate: firstHeld.scrapeDate, listingsNew: sql`count(*)` },
        sql`FROM ${firstHeld} GROUP BY ${firstHeld.hostId}, ${firstHeld.scrapeDate}`,
      ),
    );

    const f = subquery(
      'f',
      select(
        { hostId: firstHeld.hostId, since: sql`min(${firstHeld.scrapeDate})` },
        sql`FROM ${firstHeld} GROUP BY ${firstHeld.hostId}`,
      ),
    );
    const panel = cte(
      'panel',
      select(
        { hostId: f.hostId, scrapeDate: runDates.scrapeDate },
        sql`FROM ${f} JOIN ${runDates} ON ${runDates.scrapeDate} >= ${f.since}`,
      ),
    );

    return withCtes(
      [held, runDates, active, activeCounts, firstHeld, newlySeen, panel],
      select(
        {
          hostId: panel.hostId,
          scrapeDate: panel.scrapeDate,
          listingsActive: sql`coalesce(${activeCounts.listingsActive}, 0)::INTEGER`,
          listingsEverSeen: sql`sum(coalesce(${newlySeen.listingsNew}, 0)) OVER (
            PARTITION BY ${panel.hostId} ORDER BY ${panel.scrapeDate}
          )::INTEGER`,
        },
        sql`FROM ${panel}
          LEFT JOIN ${activeCounts}
            ON ${activeCounts.hostId} = ${panel.hostId} AND ${activeCounts.scrapeDate} = ${panel.scrapeDate}
          LEFT JOIN ${newlySeen}
            ON ${newlySeen.hostId} = ${panel.hostId} AND ${newlySeen.scrapeDate} = ${panel.scrapeDate}`,
      ),
    );
  },
  {
    comment:
      "Listings per Airbnb host account per scrape date: the Anchorage listing portfolio it is the primary host of. host_profile_portfolios adds the listings it co-hosts, for the dates co-hosts were read. Counts only listings inside the Muni, so a host with 2 here and 40 elsewhere reads as 2 — their true portfolio is not recoverable from this database. No threshold marking a commercial host is stored.",
    columnComments: {
      listingsActive:
        'Listings held by this host that were active on scrape_date (seen within the retirement grace window ending that day).',
      listingsEverSeen: 'Distinct listings observed under this host on or before scrape_date, active or inactive.',
    },
  },
);

/**
 * Each listing's hosts as its latest page read since co-hosts were stored
 * named them. A CTE's query, for the two views below.
 */
const hostsLastRead = () => {
  const o = aliased(airbnbListingObservations, 'o');
  return select(
    {
      listingId: o.listingId,
      scrapeDate: o.scrapeDate,
      hostProfileId: o.hostProfileId,
      cohosts: o.cohosts,
    },
    sql`FROM ${o} WHERE ${o.cohosts} IS NOT NULL
      QUALIFY row_number() OVER (PARTITION BY ${o.listingId} ORDER BY ${o.scrapeDate} DESC) = 1`,
  );
};

/** The `host_id` each primary host's profile was last seen with. */
export const accountOfProfile = () => {
  const o = aliased(airbnbListingObservations, 'o');
  return select(
    { hostProfileId: o.hostProfileId, hostId: sql<bigint>`arg_max(${o.hostId}, ${o.scrapeDate})` },
    sql`FROM ${o} WHERE ${o.hostProfileId} IS NOT NULL AND ${o.hostId} IS NOT NULL GROUP BY ${o.hostProfileId}`,
  );
};

/** One row per listing and co-host. The primary host is `listings.host_id`. */
export const listingCohosts = defineView(
  'listing_cohosts',
  {
    listingId: id('listing_id'),
    cohostNo: integer('cohost_no'),
    hostProfileId: id('host_profile_id'),
    name: varchar('name'),
    hostId: id('host_id'),
    readDate: day('read_date'),
    isActive: boolean('is_active'),
  },
  () => {
    const read = cte('read', hostsLastRead());
    const account = cte('account', accountOfProfile());
    const each = cte(
      'each',
      select(
        {
          listingId: read.listingId,
          scrapeDate: read.scrapeDate,
          cohostNo: sql`generate_subscripts(${read.cohosts}, 1)::INTEGER`,
          cohost: unnest(read.cohosts),
        },
        sql`FROM ${read}`,
      ),
    );
    const a = aliased(listingActivity, 'a');
    return withCtes(
      [read, account, each],
      select(
        {
          listingId: each.listingId,
          cohostNo: each.cohostNo,
          hostProfileId: sql`${each.cohost}.host_profile_id`,
          name: sql`${each.cohost}.name`,
          hostId: account.hostId,
          readDate: each.scrapeDate,
          isActive: a.isActive,
        },
        sql`FROM ${each}
          JOIN ${a} ON ${a.listingId} = ${each.listingId}
          LEFT JOIN ${account} ON ${account.hostProfileId} = ${each.cohost}.host_profile_id`,
      ),
    );
  },
  {
    comment:
      "One row per listing and co-host, as the listing's page last named them. A listing with no row has no co-host, or its page has not been read since co-hosts were stored: airbnb_listing_observations.cohosts is [] for the first and NULL for the second.",
    columnComments: {
      cohostNo: "The co-host's place in Airbnb's order, from 1.",
      hostProfileId: 'airbnb.com/users/profile/<host_profile_id>. The same for a person on every listing they host or co-host.',
      hostId: 'Their host_id, when they are also the primary host of a listing we have read. NULL otherwise: Airbnb gives a co-host no account id.',
      readDate: 'When the page was last read.',
      isActive: 'Whether the listing is active.',
    },
  },
);

/**
 * Everyone who hosts or co-hosts, and how many active listings they do each
 * for. `host_listing_portfolios` counts only the listings an account is the
 * primary host of, so a manager whom owners add as a co-host is missing there.
 * `host_profile_portfolios` has these counts for each date.
 */
export const hostProfiles = defineView(
  'host_profiles',
  {
    hostProfileId: id('host_profile_id'),
    hostId: id('host_id'),
    name: varchar('name'),
    listingsHosted: integer('listings_hosted'),
    listingsCohosted: integer('listings_cohosted'),
    listingsManaged: integer('listings_managed'),
  },
  () => {
    const read = cte('read', hostsLastRead());
    const account = cte('account', accountOfProfile());
    const a = aliased(listingActivity, 'a');
    const c = aliased(listingCohosts, 'c');
    const h = aliased(hosts, 'h');
    const roles = cte(
      'roles',
      unionAll(
        select(
          {
            hostProfileId: read.hostProfileId,
            cohostName: sql<string>`NULL::VARCHAR`,
            readDate: read.scrapeDate,
            isActive: a.isActive,
            isCohost: sql<boolean>`false`,
          },
          sql`FROM ${read} JOIN ${a} ON ${a.listingId} = ${read.listingId} WHERE ${read.hostProfileId} IS NOT NULL`,
        ),
        select(
          {
            hostProfileId: c.hostProfileId,
            cohostName: c.name,
            readDate: c.readDate,
            isActive: c.isActive,
            isCohost: sql<boolean>`true`,
          },
          sql`FROM ${c}`,
        ),
      ),
    );
    const counts = cte(
      'counts',
      select(
        {
          hostProfileId: roles.hostProfileId,
          cohostName: sql`arg_max(${roles.cohostName}, ${roles.readDate})`,
          listingsHosted: sql`count(*) FILTER (WHERE ${roles.isActive} AND NOT ${roles.isCohost})::INTEGER`,
          listingsCohosted: sql`count(*) FILTER (WHERE ${roles.isActive} AND ${roles.isCohost})::INTEGER`,
        },
        sql`FROM ${roles} GROUP BY ${roles.hostProfileId}`,
      ),
    );
    return withCtes(
      [read, account, roles, counts],
      select(
        {
          hostProfileId: counts.hostProfileId,
          hostId: account.hostId,
          name: sql`coalesce(${h.name}, ${counts.cohostName})`,
          listingsHosted: counts.listingsHosted,
          listingsCohosted: counts.listingsCohosted,
          listingsManaged: sql`${counts.listingsHosted} + ${counts.listingsCohosted}`,
        },
        sql`FROM ${counts}
          LEFT JOIN ${account} ON ${account.hostProfileId} = ${counts.hostProfileId}
          LEFT JOIN ${h} ON ${h.hostId} = ${account.hostId} AND ${h.validTo} IS NULL`,
      ),
    );
  },
  {
    comment:
      'One row per Airbnb host or co-host of a listing whose page was read since co-hosts were stored. Counts cover only listings inside the Muni. Nobody is both host and co-host of one listing, and both are equal evidence of managing it, so listings_managed is the person\'s Anchorage listing portfolio; adding it across people counts a listing once for each.',
    columnComments: {
      hostId: 'NULL for someone who only co-hosts.',
      listingsHosted: 'Active listings they are the primary host of.',
      listingsCohosted: 'Active listings they co-host.',
      listingsManaged: 'listings_hosted + listings_cohosted.',
    },
  },
);

/**
 * `host_profiles`' counts as of each completed run date, from the first that
 * read co-hosts. A listing's host and co-hosts are carried forward past pages
 * not read, and a person has a row for every date from their first, so one who
 * gives up their last listing reads as zeros.
 */
export const hostProfilePortfolios = defineView(
  'host_profile_portfolios',
  {
    hostProfileId: id('host_profile_id'),
    scrapeDate: day('scrape_date'),
    listingsHosted: integer('listings_hosted'),
    listingsCohosted: integer('listings_cohosted'),
    listingsManaged: integer('listings_managed'),
  },
  () => {
    const o = aliased(airbnbListingObservations, 'o');
    const read = struct({ hostProfileId: o.hostProfileId, cohosts: o.cohosts });
    const lastRead = withTypeOf(
      read,
      sql`last_value(CASE WHEN ${o.cohosts} IS NOT NULL THEN ${read} END IGNORE NULLS) OVER (
        PARTITION BY ${o.listingId} ORDER BY ${o.scrapeDate}
      )`,
    );
    const held = cte(
      'held',
      select(
        {
          listingId: o.listingId,
          scrapeDate: o.scrapeDate,
          hostProfileId: structField(lastRead, 'hostProfileId'),
          cohosts: structField(lastRead, 'cohosts'),
        },
        sql`FROM ${o}`,
      ),
    );
    const runDates = cte('run_dates', everyRunDate());
    const active = cte(
      'active',
      select(
        { scrapeDate: runDates.scrapeDate, hostProfileId: held.hostProfileId, cohosts: held.cohosts },
        sql`FROM ${runDates}
          JOIN ${held}
            ON ${held.scrapeDate} BETWEEN ${runDates.scrapeDate} - INTERVAL ${RETIREMENT_GRACE_DAYS} DAY
              AND ${runDates.scrapeDate}
          QUALIFY row_number() OVER (
            PARTITION BY ${runDates.scrapeDate}, ${held.listingId} ORDER BY ${held.scrapeDate} DESC
          ) = 1`,
      ),
    );
    const cohosting = subquery(
      'cohosting',
      select({ scrapeDate: active.scrapeDate, cohost: unnest(active.cohosts) }, sql`FROM ${active}`),
    );
    const roles = cte(
      'roles',
      unionAll(
        select(
          { hostProfileId: active.hostProfileId, scrapeDate: active.scrapeDate, isCohost: sql<boolean>`false` },
          sql`FROM ${active} WHERE ${active.hostProfileId} IS NOT NULL`,
        ),
        select(
          {
            hostProfileId: sql<bigint>`${cohosting.cohost}.host_profile_id`,
            scrapeDate: cohosting.scrapeDate,
            isCohost: sql<boolean>`true`,
          },
          sql`FROM ${cohosting}`,
        ),
      ),
    );
    const first = subquery(
      'first',
      select(
        { hostProfileId: roles.hostProfileId, since: sql`min(${roles.scrapeDate})` },
        sql`FROM ${roles} GROUP BY ${roles.hostProfileId}`,
      ),
    );
    return withCtes(
      [held, runDates, active, roles],
      select(
        {
          hostProfileId: first.hostProfileId,
          scrapeDate: runDates.scrapeDate,
          listingsHosted: sql`count(*) FILTER (WHERE NOT ${roles.isCohost})::INTEGER`,
          listingsCohosted: sql`count(*) FILTER (WHERE ${roles.isCohost})::INTEGER`,
          listingsManaged: sql`count(${roles.isCohost})::INTEGER`,
        },
        sql`FROM ${first}
          JOIN ${runDates} ON ${runDates.scrapeDate} >= ${first.since}
          LEFT JOIN ${roles}
            ON ${roles.hostProfileId} = ${first.hostProfileId} AND ${roles.scrapeDate} = ${runDates.scrapeDate}
          GROUP BY ${first.hostProfileId}, ${runDates.scrapeDate}`,
      ),
    );
  },
  {
    comment:
      "Active listings per host or co-host per scrape date: their Anchorage listing portfolio, starting when co-hosts were first read. Counts only listings inside the Muni. Adding listings_managed across people counts a listing once for each of its host and co-hosts.",
    columnComments: {
      listingsHosted: 'Active listings they were the primary host of.',
      listingsCohosted: 'Active listings they co-hosted.',
      listingsManaged: 'listings_hosted + listings_cohosted.',
    },
  },
);

/**
 * `listings_active` plus the owning host's profile and listing portfolio as of
 * the latest run, so "is this Girdwood listing part of a large one?" needs no
 * join. The host columns are NULL when the host is unknown.
 */
export const listingsActiveWithHost = defineView(
  'listings_active_with_host',
  {
    ...listingColumns,
    hostName: varchar('host_name'),
    hostYearsHosting: integer('host_years_hosting'),
    hostHostingStartedOn: day('host_hosting_started_on'),
    hostListingsActive: integer('host_listings_active'),
    hostListingsEverSeen: integer('host_listings_ever_seen'),
    mostListingsManaged: integer('most_listings_managed'),
  },
  () => {
    const l = aliased(listingsActive, 'l');
    const h = aliased(hosts, 'h');
    const p = aliased(hostListingPortfolios, 'p');
    const c = aliased(listingCohosts, 'c');
    const hp = aliased(hostProfiles, 'hp');
    const byHost = subquery(
      'by_host',
      select(
        { hostId: hp.hostId, listingsManaged: sql<number>`max(${hp.listingsManaged})` },
        sql`FROM ${hp} WHERE ${hp.hostId} IS NOT NULL GROUP BY ${hp.hostId}`,
      ),
    );
    const byCohost = subquery(
      'by_cohost',
      select(
        { listingId: c.listingId, listingsManaged: sql<number>`max(${hp.listingsManaged})` },
        sql`FROM ${c} JOIN ${hp} ON ${hp.hostProfileId} = ${c.hostProfileId} GROUP BY ${c.listingId}`,
      ),
    );
    return select(
      {
        ...columnsOf(l),
        hostName: h.name,
        hostYearsHosting: h.yearsHosting,
        hostHostingStartedOn: h.hostingStartedOn,
        hostListingsActive: p.listingsActive,
        hostListingsEverSeen: p.listingsEverSeen,
        mostListingsManaged: sql`greatest(${p.listingsActive}, ${byHost.listingsManaged}, ${byCohost.listingsManaged})::INTEGER`,
      },
      sql`FROM ${l}
        LEFT JOIN ${h} ON ${h.hostId} = ${l.hostId} AND ${h.validTo} IS NULL
        LEFT JOIN ${p} ON ${p.hostId} = ${l.hostId} AND ${p.scrapeDate} = ${latestScrape}
        LEFT JOIN ${byHost} ON ${byHost.hostId} = ${l.hostId}
        LEFT JOIN ${byCohost} ON ${byCohost.listingId} = ${l.listingId}`,
    );
  },
  {
    comment:
      "listings_active plus the host's name, tenure, and host_listing_portfolios counts as of the latest run. NULL when the host is unknown. Portfolio counts cover only listings inside the Muni.",
    columnComments: {
      hostListingsActive: 'Active listings the host is the primary host of.',
      mostListingsManaged:
        'Active listings, hosted and co-hosted, of whichever of its host and co-hosts has the most: the size of the largest operation behind the listing.',
    },
  },
);

// --------------------------------------------------------------------------
// Licenses and registrations

/** The license type whose STR Certificates are registrations. */
export const SHORT_TERM_RENTALS = 'Short-Term Rentals';

/** The issuance type whose number is a `registration_id`. */
export const STR_CERTIFICATE = 'STR Certificate';

/**
 * Issuance statuses that make a license active. A Short-Term Rentals
 * license's STR Certificate reads `Active`; a new Business License reads
 * `Issued`. `Expired` and `Pending` are not active.
 */
export const ACTIVE_ISSUANCE_STATUSES = ['Active', 'Issued'] as const;

/**
 * The registration layer's `GeocodedAddress` for an address the Muni's
 * geocoder could not match, which comes with a placeholder coordinate
 * (-150.20935, 61.153442).
 */
export const NO_MATCH_GEOCODED_ADDRESS = 'Incomplete address provided. No Match.';

const hasActiveStatus = (issuanceStatus: SQLWrapper): SQL =>
  sql`coalesce(${issuanceStatus} IN ${[...ACTIVE_ISSUANCE_STATUSES]}, false)`;

const locationField = (key: keyof LicenseLocation): SQL => sql`loc.${sql.identifier(key)}`;

/** The values of a license's locations whose label is `label`, as a list. */
const locationValues = (locations: SQLWrapper, label: string): SQL =>
  sql`[${locationField('value')} FOR loc IN ${locations} IF ${locationField('label')} = ${label}]`;

/** The parcel id when the license names exactly one, else NULL. */
const onlyParcelId = (locations: SQLWrapper): SQL => {
  const parcelIds = locationValues(locations, 'Property');
  return sql`CASE WHEN len(${parcelIds}) = 1 THEN ${parcelIds}[1] END`;
};

/**
 * The latest license scrape that completed its writes. The registry is the
 * Short-Term Rentals licenses among the license pages, so this is the date
 * `registrations` is current to.
 */
export const latestRegistryDate = defineView(
  'latest_registry_date',
  {
    scrapeDate: day('scrape_date'),
  },
  () => {
    const r = aliased(muniLicenseScrapeRuns, 'r');
    return select({ scrapeDate: sql`max(${r.scrapeDate})` }, sql`FROM ${r} WHERE ${r.errorSummary} IS NULL`);
  },
  {
    comment:
      'The latest license scrape that completed its writes (muni_license_scrape_runs with no error_summary).',
  },
);

/**
 * One row per license with a visible page, of any license type: the latest
 * page read of each id, without its scrape_date, plus the first and last
 * dates it was read visible. An id whose latest read found it hidden is left
 * out.
 *
 * is_active: the license's most recent issuance (latest issued_date; the
 * page lists newest first, so the first of a tie or of undated ones) has
 * status Active or Issued. The page's own Application Status is Active on
 * licenses whose only issuance expired, so it is not used.
 *
 * address: the Address location (a property record's address), else the
 * first location that is not a parcel id, which is usually the text the
 * licensee typed. parcel_id: the parcel id when the page names exactly one.
 * parcel_type ('RESIDENTIAL', 'CONDO', ...) and parcel_living_units are
 * property_parcels' parcel_type and total_living_units for parcel_id, NULL
 * when the license names no single parcel or the parcel scrape has not seen
 * it.
 * geocoded_* and community_council are the Muni geocoder's match for the
 * address (muni_address_geocodes), NULL when it has none or has not been
 * asked yet.
 */
export const licenses = defineView(
  'licenses',
  {
    cityviewLicenseId: integer('cityview_license_id'),
    licenseId: varchar('license_id'),
    businessName: varchar('business_name'),
    licenseType: varchar('license_type'),
    status: varchar('status'),
    description: varchar('description'),
    locations: licenseLocations('locations'),
    issuances: licenseIssuances('issuances'),
    submittals: licenseSubmittals('submittals'),
    firstReadDate: day('first_read_date'),
    lastReadDate: day('last_read_date'),
    isActive: boolean('is_active'),
    address: varchar('address'),
    parcelId: varchar('parcel_id'),
    parcelType: varchar('parcel_type'),
    parcelLivingUnits: integer('parcel_living_units'),
    geocodedAddress: varchar('geocoded_address'),
    geocodedLat: doublePrecision('geocoded_lat'),
    geocodedLng: doublePrecision('geocoded_lng'),
    communityCouncil: varchar('community_council'),
  },
  () => {
    const p = aliased(muniLicensePageReads, 'p');
    const readDates = cte(
      'read_dates',
      select(
        {
          cityviewLicenseId: p.cityviewLicenseId,
          firstReadDate: sql`min(${p.scrapeDate})`,
          lastReadDate: sql`max(${p.scrapeDate})`,
        },
        sql`FROM ${p} GROUP BY ${p.cityviewLicenseId}`,
      ),
    );
    const h = aliased(muniLicenseHiddenReads, 'h');
    const hiddenDates = cte(
      'hidden_dates',
      select(
        { cityviewLicenseId: h.cityviewLicenseId, lastHiddenDate: sql`max(${h.scrapeDate})` },
        sql`FROM ${h} GROUP BY ${h.cityviewLicenseId}`,
      ),
    );
    const latest = cte(
      'latest',
      select(
        omit(columnsOf(p), 'scrapeDate'),
        sql`FROM ${p} JOIN ${readDates}
          ON ${readDates.cityviewLicenseId} = ${p.cityviewLicenseId} AND ${readDates.lastReadDate} = ${p.scrapeDate}`,
      ),
    );
    const places = cte(
      'places',
      select(
        {
          cityviewLicenseId: latest.cityviewLicenseId,
          address: sql`coalesce(
            ${locationValues(latest.locations, 'Address')}[1],
            [${locationField('value')} FOR loc IN ${latest.locations}
              IF ${locationField('label')} IS DISTINCT FROM 'Property'][1]
          )`,
          parcelId: onlyParcelId(latest.locations),
        },
        sql`FROM ${latest}`,
      ),
    );
    const issued = subquery(
      'issued',
      select(
        {
          cityviewLicenseId: latest.cityviewLicenseId,
          issuance: unnest(latest.issuances),
          position: sql`generate_subscripts(${latest.issuances}, 1)`,
        },
        sql`FROM ${latest}`,
      ),
    );
    const latestIssuance = cte(
      'latest_issuance',
      select(
        { cityviewLicenseId: issued.cityviewLicenseId, issuanceStatus: structField(issued.issuance, 'status') },
        sql`FROM ${issued} QUALIFY row_number() OVER (
          PARTITION BY ${issued.cityviewLicenseId}
          ORDER BY ${structField(issued.issuance, 'issued_date')} DESC NULLS LAST, ${issued.position}
        ) = 1`,
      ),
    );
    const g = aliased(muniAddressGeocodes, 'g');
    const pp = aliased(propertyParcels, 'pp');
    return withCtes(
      [readDates, hiddenDates, latest, places, latestIssuance],
      select(
        {
          ...columnsOf(latest),
          firstReadDate: readDates.firstReadDate,
          lastReadDate: readDates.lastReadDate,
          isActive: hasActiveStatus(latestIssuance.issuanceStatus),
          address: places.address,
          parcelId: places.parcelId,
          parcelType: pp.parcelType,
          parcelLivingUnits: livingUnits(pp),
          geocodedAddress: g.matchedAddress,
          geocodedLat: g.lat,
          geocodedLng: g.lng,
          communityCouncil: g.communityCouncil,
        },
        sql`FROM ${latest}
          JOIN ${readDates} ON ${readDates.cityviewLicenseId} = ${latest.cityviewLicenseId}
          JOIN ${places} ON ${places.cityviewLicenseId} = ${latest.cityviewLicenseId}
          LEFT JOIN ${hiddenDates} ON ${hiddenDates.cityviewLicenseId} = ${latest.cityviewLicenseId}
          LEFT JOIN ${latestIssuance} ON ${latestIssuance.cityviewLicenseId} = ${latest.cityviewLicenseId}
          LEFT JOIN ${g} ON ${g.address} = ${places.address}
          LEFT JOIN ${pp} ON ${pp.parcelId} = ${places.parcelId}
          WHERE ${hiddenDates.lastHiddenDate} IS NULL OR ${hiddenDates.lastHiddenDate} < ${readDates.lastReadDate}`,
      ),
    );
  },
  {
    comment:
      "One row per CityView license with a visible page, of any type (Short-Term Rentals, Business, Alcohol): its latest page read, first_read_date and last_read_date. Licenses whose latest read found the id hidden are left out. is_active means the most recent issuance's status is Active or Issued. parcel_type (RESIDENTIAL, CONDO, ...) and parcel_living_units are property_parcels.parcel_type and total_living_units for parcel_id. geocoded_* and community_council are the Muni geocoder's match for address.",
  },
);

const registrationColumns = {
  registrationId: varchar('registration_id'),
  licenseId: varchar('license_id'),
  cityviewLicenseId: integer('cityview_license_id'),
  status: varchar('status'),
  submittedDate: day('submitted_date'),
  issuedDate: day('issued_date'),
  expiresDate: day('expires_date'),
  businessName: varchar('business_name'),
  registeredAddress: varchar('registered_address'),
  communityCouncil: varchar('community_council'),
  parcelType: varchar('parcel_type'),
  layerParcelType: varchar('layer_parcel_type'),
  geocodedAddress: varchar('geocoded_address'),
  geocodedLat: doublePrecision('geocoded_lat'),
  geocodedLng: doublePrecision('geocoded_lng'),
  statusUrl: varchar('status_url'),
  licenseReadDate: day('license_read_date'),
  licenseStatus: varchar('license_status'),
  licenseType: varchar('license_type'),
  licenseDescription: varchar('license_description'),
  licenseBusinessName: varchar('license_business_name'),
  licenseParcelIds: varcharList('license_parcel_ids'),
  licenseAddresses: varcharList('license_addresses'),
  parcelId: varchar('parcel_id'),
  licenseIssuances: licenseIssuances('license_issuances'),
  airbnbListingsActive: integer('airbnb_listings_active'),
  firstSeenDate: day('first_seen_date'),
  lastSeenDate: day('last_seen_date'),
  isActive: boolean('is_active'),
};

/**
 * One row per registration: each STR Certificate number on a Short-Term
 * Rentals license in `licenses`, plus each registration only the archived
 * registration layer holds.
 *
 * From the license page: the ids, business_name, registered_address (the
 * license's address) and the license_* columns. From the STR Certificate
 * issuance: status, issued_date, expires_date, and is_active (its status is
 * Active or Issued). first_seen_date and last_seen_date are the first and
 * latest page reads that show the number.
 *
 * geocoded_* and community_council are the license's own geocode when the
 * geocoder matched its address, else the registration's latest row in the
 * archived layer. parcel_type is the license's parcel's appraisal grouping
 * in property_parcels ('RESIDENTIAL', 'CONDO', 'APARTMENT', 'COMMERCIAL',
 * ...). layer_parcel_type is the archived layer's ParcelType ('Residential',
 * 'Commercial'), a different vocabulary. submitted_date comes from the
 * archived layer alone. Each is NULL when its source has nothing.
 *
 * A registration in the archive whose number no license in `licenses`
 * shows keeps its layer row: is_active is false, the license_* columns are
 * NULL, and first_seen_date and last_seen_date are its layer dates.
 */
export const registrations = defineView(
  'registrations',
  registrationColumns,
  () => {
    /** An issuance that is an STR Certificate with a number. */
    const isCertificate = (issuance: SQL<LicenseIssuance>) =>
      sql`${structField(issuance, 'type')} = ${STR_CERTIFICATE} AND ${structField(issuance, 'number')} IS NOT NULL`;

    const l = aliased(licenses, 'l');
    const issued = subquery(
      'issued',
      select(
        {
          ...columnsOf(l),
          issuance: unnest(l.issuances),
          position: sql`generate_subscripts(${l.issuances}, 1)`,
        },
        sql`FROM ${l} WHERE ${l.licenseType} = ${SHORT_TERM_RENTALS}`,
      ),
    );
    const c = cte(
      'certificates',
      select(
        {
          ...omit(columnsOf(issued), 'issuance', 'position'),
          registrationId: structField(issued.issuance, 'number'),
          issuanceStatus: structField(issued.issuance, 'status'),
          issuanceIssuedDate: structField(issued.issuance, 'issued_date'),
          issuanceExpiresDate: structField(issued.issuance, 'expires_date'),
        },
        // A number on two licenses, or twice on one, takes the latest read and
        // then the most recent issuance.
        sql`FROM ${issued} WHERE ${isCertificate(issued.issuance)}
          QUALIFY row_number() OVER (
            PARTITION BY ${structField(issued.issuance, 'number')}
            ORDER BY ${issued.lastReadDate} DESC, ${structField(issued.issuance, 'issued_date')} DESC NULLS LAST,
              ${issued.position}, ${issued.cityviewLicenseId} DESC
          ) = 1`,
      ),
    );

    const p = aliased(muniLicensePageReads, 'p');
    const read = subquery(
      'read',
      select(
        { scrapeDate: p.scrapeDate, issuance: unnest(p.issuances) },
        sql`FROM ${p} WHERE ${p.licenseType} = ${SHORT_TERM_RENTALS}`,
      ),
    );
    const sightings = cte(
      'sightings',
      select(
        {
          registrationId: structField(read.issuance, 'number'),
          firstSeenDate: sql`min(${read.scrapeDate})`,
          lastSeenDate: sql`max(${read.scrapeDate})`,
        },
        sql`FROM ${read} WHERE ${isCertificate(read.issuance)} GROUP BY ${structField(read.issuance, 'number')}`,
      ),
    );

    const o = aliased(muniStrRegistrationObservations, 'o');
    const a = cte(
      'archived',
      select(
        {
          ...columnsOf(o),
          // CityView's own row id for the license, read from its page's URL.
          cityviewLicenseId: sql`nullif(regexp_extract(${o.statusUrl}, '[?&]licenseId=(\\d+)', 1), '')::INTEGER`,
        },
        sql`FROM ${o} QUALIFY row_number() OVER (PARTITION BY ${o.registrationId} ORDER BY ${o.scrapeDate} DESC) = 1`,
      ),
    );
    const archivedDates = cte(
      'archived_dates',
      select(
        {
          registrationId: o.registrationId,
          firstSeenDate: sql`min(${o.scrapeDate})`,
          lastSeenDate: sql`max(${o.scrapeDate})`,
        },
        sql`FROM ${o} GROUP BY ${o.registrationId}`,
      ),
    );

    const airbnb = cte(
      'airbnb',
      select(
        { registrationId: listingsActive.registrationId, listings: sql`count(*)::INTEGER` },
        sql`FROM ${listingsActive} WHERE ${listingsActive.registrationId} IS NOT NULL
          GROUP BY ${listingsActive.registrationId}`,
      ),
    );

    // The license's geocode as a whole, or the archive's as a whole, so
    // a coordinate and its council always come from one geocoding.
    const fromOneGeocoding = (license: SQLWrapper, archive: SQLWrapper) =>
      sql`CASE WHEN ${c.geocodedAddress} IS NOT NULL THEN ${license} ELSE ${archive} END`;
    const none = sql`NULL`;
    const pp = aliased(propertyParcels, 'pp');
    const r = cte(
      'combined',
      unionAll(
        select(
          {
            registrationId: c.registrationId,
            licenseId: c.licenseId,
            cityviewLicenseId: c.cityviewLicenseId,
            status: c.issuanceStatus,
            submittedDate: a.submittedDate,
            issuedDate: c.issuanceIssuedDate,
            expiresDate: c.issuanceExpiresDate,
            businessName: c.businessName,
            registeredAddress: c.address,
            communityCouncil: fromOneGeocoding(c.communityCouncil, a.communityCouncil),
            parcelType: pp.parcelType,
            layerParcelType: a.parcelType,
            geocodedAddress: sql`coalesce(${c.geocodedAddress}, ${a.geocodedAddress})`,
            geocodedLat: fromOneGeocoding(c.geocodedLat, a.geocodedLat),
            geocodedLng: fromOneGeocoding(c.geocodedLng, a.geocodedLng),
            statusUrl: sql`'https://www.muni.org/CityViewPortal/License/Status?licenseId='
              || ${c.cityviewLicenseId} || '&category=B'`,
            licenseReadDate: c.lastReadDate,
            licenseStatus: c.status,
            licenseType: c.licenseType,
            licenseDescription: c.description,
            licenseBusinessName: c.businessName,
            licenseLocations: c.locations,
            licenseIssuances: c.issuances,
            firstSeenDate: sightings.firstSeenDate,
            lastSeenDate: sightings.lastSeenDate,
            isActive: hasActiveStatus(c.issuanceStatus),
          },
          sql`FROM ${c}
            JOIN ${sightings} ON ${sightings.registrationId} = ${c.registrationId}
            LEFT JOIN ${a} ON ${a.registrationId} = ${c.registrationId}
            LEFT JOIN ${pp} ON ${pp.parcelId} = ${c.parcelId}`,
        ),
        select(
          {
            registrationId: a.registrationId,
            licenseId: a.licenseId,
            cityviewLicenseId: a.cityviewLicenseId,
            status: a.status,
            submittedDate: a.submittedDate,
            issuedDate: a.issuedDate,
            expiresDate: a.expiresDate,
            businessName: a.businessName,
            registeredAddress: a.registeredAddress,
            communityCouncil: a.communityCouncil,
            parcelType: none,
            layerParcelType: a.parcelType,
            geocodedAddress: a.geocodedAddress,
            geocodedLat: a.geocodedLat,
            geocodedLng: a.geocodedLng,
            statusUrl: a.statusUrl,
            licenseReadDate: none,
            licenseStatus: none,
            licenseType: none,
            licenseDescription: none,
            licenseBusinessName: none,
            licenseLocations: none,
            licenseIssuances: none,
            firstSeenDate: archivedDates.firstSeenDate,
            lastSeenDate: archivedDates.lastSeenDate,
            isActive: sql`false`,
          },
          sql`FROM ${a} JOIN ${archivedDates} ON ${archivedDates.registrationId} = ${a.registrationId}
            WHERE ${a.registrationId} NOT IN (SELECT ${c.registrationId} FROM ${c})`,
        ),
      ),
    );

    // NULL where the archive's geocoding found no match, instead of its
    // placeholder coordinate.
    const whereMatched = (coordinate: SQLWrapper) =>
      sql`CASE WHEN ${r.geocodedAddress} IS DISTINCT FROM ${NO_MATCH_GEOCODED_ADDRESS} THEN ${coordinate} END`;
    return withCtes(
      [c, sightings, a, archivedDates, airbnb, r],
      select(
        {
          ...omit(columnsOf(r), 'licenseLocations'),
          businessName: sql`nullif(${r.businessName}, 'None')`,
          geocodedLat: whereMatched(r.geocodedLat),
          geocodedLng: whereMatched(r.geocodedLng),
          // Parcel ids linked to property records. A parcel id typed as text has no
          // label and is not included (license 13990).
          licenseParcelIds: locationValues(r.licenseLocations, 'Property'),
          licenseAddresses: locationValues(r.licenseLocations, 'Address'),
          // Join to anchorage-property's parcels on it.
          parcelId: onlyParcelId(r.licenseLocations),
          airbnbListingsActive: sql`coalesce(${airbnb.listings}, 0)`,
        },
        sql`FROM ${r} LEFT JOIN ${airbnb} ON ${airbnb.registrationId} = ${r.registrationId}`,
      ),
    );
  },
  {
    comment:
      "One row per STR registration: each STR Certificate number on a Short-Term Rentals license page, plus registrations only the archived registration layer holds. is_active means the STR Certificate's status is Active or Issued; archive-only registrations are not active. geocoded_* and community_council are the license's geocode, else the archived layer's. parcel_type is property_parcels.parcel_type for the license's parcel (RESIDENTIAL, CONDO, ...). layer_parcel_type is the archived layer's ParcelType (Residential, Commercial). submitted_date comes from the archived layer.",
  },
);

export const registrationsActive = defineView('registrations_active', registrationColumns, () =>
  select(columnsOf(registrations), sql`FROM ${registrations} WHERE ${registrations.isActive}`),
);

/**
 * The registration that covers each listing whose page does not show it: the
 * host registered, but the listing shows nothing, `Exempt`, an id no
 * registration has, or the id of another dwelling. From the facts in
 * curated/dwellings/listing_registrations.csv.
 */
export const listingRegistrationMatches = defineView(
  'listing_registration_matches',
  {
    listingId: id('listing_id'),
    registrationId: varchar('registration_id'),
    decidedOn: day('decided_on'),
    decidedBy: varchar('decided_by'),
    note: varchar('note'),
  },
  () => {
    const c = aliased(curatedListingRegistrations, 'c');
    const l = aliased(listings, 'l');
    const r = aliased(registrations, 'r');
    return select(
      {
        listingId: c.listingId,
        registrationId: c.registrationId,
        decidedOn: c.decidedOn,
        decidedBy: c.decidedBy,
        note: c.note,
      },
      sql`FROM ${c}
        JOIN ${l} ON ${l.listingId} = ${c.listingId} AND ${l.validTo} IS NULL
        JOIN ${r} ON ${r.registrationId} = ${c.registrationId}
        WHERE ${c.verdict} = 'is' AND ${c.registrationId} IS DISTINCT FROM ${l.registrationId}`,
    );
  },
  {
    comment:
      'One row per listing whose page does not show its registration, but a person or agent found it (curated_listing_registrations), with who decided and why. The page may show nothing, an id not on file, or the id of another dwelling.',
  },
);

/**
 * `listings_active` plus the registration its page cites. The registration
 * columns are NULL when the listing shows no number, `claims_exempt` ones
 * included, or no license page read shows it: a typo, a number on a license
 * whose page is hidden, or one issued since the license scrape last read new
 * license ids. `matched_registration_id` is the registration a reviewer found
 * for a listing that does not show it; the other columns do not describe it.
 */
export const listingsActiveWithRegistration = defineView(
  'listings_active_with_registration',
  {
    ...listingColumns,
    registrationFound: boolean('registration_found'),
    registrationIsActive: boolean('registration_is_active'),
    registrationBusinessName: varchar('registration_business_name'),
    registrationAddress: varchar('registration_address'),
    registrationParcelId: varchar('registration_parcel_id'),
    registrationParcelType: varchar('registration_parcel_type'),
    registrationCommunityCouncil: varchar('registration_community_council'),
    registrationIssuedDate: day('registration_issued_date'),
    registrationExpiresDate: day('registration_expires_date'),
    registrationLicenseDescription: varchar('registration_license_description'),
    registrationAirbnbListingsActive: integer('registration_airbnb_listings_active'),
    matchedRegistrationId: varchar('matched_registration_id'),
  },
  () => {
    const l = aliased(listingsActive, 'l');
    const r = aliased(registrations, 'r');
    const m = aliased(listingRegistrationMatches, 'm');
    return select(
      {
        ...columnsOf(l),
        registrationFound: sql`${r.registrationId} IS NOT NULL`,
        registrationIsActive: r.isActive,
        registrationBusinessName: r.businessName,
        registrationAddress: r.registeredAddress,
        registrationParcelId: r.parcelId,
        registrationParcelType: r.parcelType,
        registrationCommunityCouncil: r.communityCouncil,
        registrationIssuedDate: r.issuedDate,
        registrationExpiresDate: r.expiresDate,
        registrationLicenseDescription: r.licenseDescription,
        registrationAirbnbListingsActive: r.airbnbListingsActive,
        matchedRegistrationId: m.registrationId,
      },
      sql`FROM ${l} LEFT JOIN ${r} ON ${r.registrationId} = ${l.registrationId}
        LEFT JOIN ${m} ON ${m.listingId} = ${l.listingId}`,
    );
  },
  {
    comment:
      'listings_active plus the Municipal registration matching registration_id. Registration columns are NULL when there is no match. matched_registration_id is the registration a reviewer found for a listing that does not show it (listing_registration_matches).',
  },
);

// --------------------------------------------------------------------------
// Freshness

type RunLog = PgTable & { runFinishedAt: PgColumn; errorSummary: PgColumn };

/** One source's row of `source_freshness`, `date` being a column of its run log `runs`. */
const freshness = (source: string, runs: RunLog, date: PgColumn) =>
  select(
    {
      source: sql`${source}`,
      lastSuccessDate: sql`max(${date})`,
      lastSuccessFinishedAt: sql`max(${runs.runFinishedAt})`,
    },
    sql`FROM ${runs} WHERE ${runs.errorSummary} IS NULL`,
  );

/**
 * When each upstream source was last read. One view over every source's run
 * log, so the site can show each source's date: a source whose workflow is
 * failing keeps its last good date while the others move on.
 *
 * One row per source, always present, over its runs that completed their
 * writes (no error_summary): last_success_date is the latest scrape_date
 * and last_success_finished_at the latest run_finished_at, both NULL when
 * the source has no such run.
 */
export const sourceFreshness = defineView(
  'source_freshness',
  {
    source: varchar('source'),
    lastSuccessDate: day('last_success_date'),
    lastSuccessFinishedAt: naiveTimestamp('last_success_finished_at'),
  },
  () =>
    unionAll(
      freshness('airbnb', airbnbScrapeRuns, airbnbScrapeRuns.scrapeDate),
      freshness('muni_licenses', muniLicenseScrapeRuns, muniLicenseScrapeRuns.scrapeDate),
      freshness('property_parcels', propertyParcelScrapeRuns, propertyParcelScrapeRuns.scrapeDate),
      freshness('state_business', stateScrapeRuns, stateScrapeRuns.scrapeDate),
      freshness('muni_permits', muniPermitScrapeRuns, muniPermitScrapeRuns.scrapeDate),
      // The voter list is as old as the Division's list, not its load.
      freshness('state_voters', stateVoterListLoads, stateVoterListLoads.listDate),
      freshness('facebook', facebookImportRuns, facebookImportRuns.importDate),
      freshness('hud', hudScrapeRuns, hudScrapeRuns.scrapeDate),
    ),
  {
    comment:
      "One row per upstream source (airbnb, facebook, hud, muni_licenses, muni_permits, property_parcels, state_business, state_voters): the latest date and finish time among its runs with no error_summary, NULL when it has none. For state_voters the date is the latest list's.",
  },
);

// --------------------------------------------------------------------------
// Facebook

/**
 * A unit designator without its style, so that a post's 'A1', '6F' and '4A'
 * equal the Muni's 'A-01', '6-F' and '4 BLDG A'. NULL for none.
 */
function unitKey(unit: SQLWrapper): SQL {
  return sql`nullif(regexp_replace(regexp_replace(upper(${unit}), 'BLDG|[^A-Z0-9]', '', 'g'), '(^|[A-Z])0+([0-9])', ${String.raw`\1\2`}, 'g'), '')`;
}

/**
 * Facebook offers with what is known about where they are. An offer's
 * address joins `muni_address_geocodes` on the text, and the geocoder's
 * street address (before the first comma, upper case) joins
 * `property_parcels.parcel_address`. Several parcels can share an address (the
 * units of a condo building), and `parcel_match` says how the offer's was
 * found:
 *
 * - `address`: only one parcel has the address.
 * - `unit`: several do, and one has the unit the offer names.
 * - `building`: several do and none could be singled out. `parcel_id` is NULL
 *   and the parcel columns are the building's medians, as its units are alike.
 *
 * `asking_monthly_rent` and `asking_sale_price` are the one amount asked, of all a post
 * states: the most repeated, as a rent is in the headline, the text and the
 * deposit, then the first. Amounts under 30% of the largest are left out first, as
 * fees and extras are. The largest itself is often several months' rent added up.
 *
 * Which offers to trust, and how to combine reposts, is the price model's
 * decision.
 */
export const facebookOffersLocated = defineView(
  'facebook_offers_located',
  {
    postOccurrenceId: varchar('post_occurrence_id'),
    offerIndex: integer('offer_index'),
    offerKind: varchar('offer_kind'),
    offerKindConfidence: doublePrecision('offer_kind_confidence'),
    buildingKind: varchar('building_kind'),
    buildingKindConfidence: doublePrecision('building_kind_confidence'),
    bedrooms: doublePrecision('bedrooms'),
    bedroomsConfidence: doublePrecision('bedrooms_confidence'),
    bathrooms: doublePrecision('bathrooms'),
    bathroomsConfidence: doublePrecision('bathrooms_confidence'),
    sqft: doublePrecision('sqft'),
    sqftConfidence: doublePrecision('sqft_confidence'),
    address: varchar('address'),
    addressConfidence: doublePrecision('address_confidence'),
    placeHint: varchar('place_hint'),
    furnished: boolean('furnished'),
    utilitiesIncluded: boolean('utilities_included'),
    surface: varchar('surface'),
    groupId: varchar('group_id'),
    groupName: varchar('group_name'),
    groupPlaceHint: varchar('group_place_hint'),
    marketplaceQuery: varchar('marketplace_query'),
    url: varchar('url'),
    postedAt: naiveTimestamp('posted_at'),
    fetchedAt: naiveTimestamp('fetched_at'),
    textKey: varchar('text_key'),
    normalizedTextKey: varchar('normalized_text_key'),
    housingProbability: doublePrecision('housing_probability'),
    photoCount: integer('photo_count'),
    geocodedAddress: varchar('geocoded_address'),
    geocodedLat: doublePrecision('geocoded_lat'),
    geocodedLng: doublePrecision('geocoded_lng'),
    communityCouncil: varchar('community_council'),
    parcelsAtAddress: id('parcels_at_address'),
    parcelMatch: varchar('parcel_match'),
    parcelId: varchar('parcel_id'),
    parcelType: varchar('parcel_type'),
    parcelAppraisedTotalValue: doublePrecision('parcel_appraised_total_value'),
    parcelAppraisedLandValue: doublePrecision('parcel_appraised_land_value'),
    parcelAppraisedBuildingValue: doublePrecision('parcel_appraised_building_value'),
    parcelTotalLivingUnits: integer('parcel_total_living_units'),
    parcelYearBuilt: integer('parcel_year_built'),
    askingMonthlyRent: doublePrecision('asking_monthly_rent'),
    askingSalePrice: doublePrecision('asking_sale_price'),
  },
  () => {
    const x = aliased(propertyParcels, 'x');
    const o = aliased(facebookOffers, 'o');
    const pr = aliased(facebookOfferPrices, 'pr');
    const p = aliased(facebookPostOccurrences, 'p');
    const g = aliased(facebookGroups, 'g');
    const ge = aliased(muniAddressGeocodes, 'ge');
    // Each geocoded address with its parcels.
    const placed = cte(
      'placed',
      selectDistinct(
        {
          address: ge.address,
          unit: unitKey(sql`coalesce(
            nullif(regexp_extract(${ge.address}, ${String.raw`(?i)(?:#|\b(?:unit|apt|apartment|ste|suite)\b\.?)\s*#?\s*([A-Z0-9-]+)`}, 1), ''),
            regexp_extract(${ge.matchedAddress}, '#([^,]+)', 1)
          )`),
          houseNumber: sql`split_part(${ge.matchedAddress}, ' ', 1)`,
          street: sql`upper(trim(split_part(${ge.matchedAddress}, ',', 1)))`,
        },
        sql`FROM ${ge} WHERE ${ge.matchedAddress} IS NOT NULL AND ${ge.address} IN (SELECT ${o.address} FROM ${o})`,
      ),
    );
    const candidates = cte(
      'candidates',
      select(
        {
          address: placed.address,
          parcelId: x.parcelId,
          parcelType: x.parcelType,
          appraisedTotalValue: x.appraisedTotalValue,
          appraisedLandValue: x.appraisedLandValue,
          appraisedBuildingValue: x.appraisedBuildingValue,
          totalLivingUnits: x.totalLivingUnits,
          yearBuilt: x.yearBuilt,
          atAddress: sql`count(*) OVER (PARTITION BY ${placed.address})`,
          // The unit alone, or after the house number: 'A' is '911-A' at 911 Nelchina St.
          hasUnit: sql`coalesce(${unitKey(x.condoUnitNumber)} IN (${placed.unit}, ${placed.houseNumber} || ${placed.unit}), false)`,
        },
        sql`FROM ${placed} JOIN ${x} ON upper(trim(${x.parcelAddress})) = ${placed.street}`,
      ),
    );
    const judged = cte(
      'judged',
      select(
        {
          ...columnsOf(candidates),
          parcelMatch: sql`CASE WHEN ${candidates.atAddress} = 1 THEN 'address'
            WHEN count(*) FILTER (WHERE ${candidates.hasUnit}) OVER (PARTITION BY ${candidates.address}) = 1 THEN 'unit'
            ELSE 'building' END`,
        },
        sql`FROM ${candidates}`,
      ),
    );
    const pa = cte(
      'offer_parcels',
      select(
        {
          address: judged.address,
          parcelsAtAddress: sql`any_value(${judged.atAddress})`,
          parcelMatch: judged.parcelMatch,
          parcelId: sql`CASE WHEN count(*) = 1 THEN any_value(${judged.parcelId}) END`,
          parcelType: sql`CASE WHEN count(DISTINCT ${judged.parcelType}) = 1 THEN any_value(${judged.parcelType}) END`,
          parcelAppraisedTotalValue: sql`median(${judged.appraisedTotalValue})`,
          parcelAppraisedLandValue: sql`median(${judged.appraisedLandValue})`,
          parcelAppraisedBuildingValue: sql`median(${judged.appraisedBuildingValue})`,
          parcelTotalLivingUnits: sql`median(${judged.totalLivingUnits})::INTEGER`,
          parcelYearBuilt: sql`median(${judged.yearBuilt})::INTEGER`,
        },
        sql`FROM ${judged} WHERE ${judged.parcelMatch} <> 'unit' OR ${judged.hasUnit}
          GROUP BY ${judged.address}, ${judged.parcelMatch}`,
      ),
    );
    // Each distinct amount asked in an offer.
    const am = cte(
      'amounts',
      select(
        {
          postOccurrenceId: pr.postOccurrenceId,
          offerIndex: pr.offerIndex,
          role: pr.role,
          amount: pr.amount,
          times: sql`count(*)`,
          firstIndex: sql`min(${pr.priceIndex})`,
          largest: sql`max(${pr.amount}) OVER (PARTITION BY ${pr.postOccurrenceId}, ${pr.offerIndex}, ${pr.role})`,
        },
        sql`FROM ${pr} WHERE ${pr.role} = 'sale' OR (${pr.role} = 'rent' AND ${pr.period} = 'month')
          GROUP BY ${pr.postOccurrenceId}, ${pr.offerIndex}, ${pr.role}, ${pr.amount}`,
      ),
    );
    const askedFor = (role: string) =>
      sql`first(${am.amount} ORDER BY ${am.times} DESC, ${am.firstIndex}) FILTER (WHERE ${am.role} = ${role})`;
    const asked = cte(
      'asked',
      select(
        {
          postOccurrenceId: am.postOccurrenceId,
          offerIndex: am.offerIndex,
          askingMonthlyRent: askedFor('rent'),
          askingSalePrice: askedFor('sale'),
        },
        sql`FROM ${am} WHERE ${am.amount} >= 0.3 * ${am.largest} GROUP BY ${am.postOccurrenceId}, ${am.offerIndex}`,
      ),
    );
    return withCtes(
      [placed, candidates, judged, pa, am, asked],
      select(
        {
          ...columnsOf(o),
          surface: p.surface,
          groupId: p.groupId,
          groupName: g.name,
          groupPlaceHint: g.placeHint,
          marketplaceQuery: p.marketplaceQuery,
          url: p.url,
          postedAt: p.postedAt,
          fetchedAt: p.fetchedAt,
          textKey: p.textKey,
          normalizedTextKey: p.normalizedTextKey,
          housingProbability: p.housingProbability,
          photoCount: p.photoCount,
          geocodedAddress: ge.matchedAddress,
          geocodedLat: ge.lat,
          geocodedLng: ge.lng,
          // Girdwood's council covers the whole town, which is far from the
          // others, so an offer that says no more than Girdwood is in it.
          communityCouncil: sql`CASE WHEN ${ge.matchedAddress} IS NOT NULL THEN ${ge.communityCouncil}
            WHEN lower(coalesce(${o.placeHint}, ${g.placeHint})) = 'girdwood' THEN 'Girdwood' END`,
          ...omit(columnsOf(pa), 'address'),
          askingMonthlyRent: asked.askingMonthlyRent,
          askingSalePrice: asked.askingSalePrice,
        },
        sql`FROM ${o}
          JOIN ${p} ON ${p.postOccurrenceId} = ${o.postOccurrenceId}
          LEFT JOIN ${g} ON ${g.groupId} = ${p.groupId}
          LEFT JOIN ${ge} ON ${ge.address} = ${o.address} AND ${ge.matchedAddress} IS NOT NULL
          LEFT JOIN ${pa} ON ${pa.address} = ${o.address}
          LEFT JOIN ${asked} ON ${asked.postOccurrenceId} = ${o.postOccurrenceId} AND ${asked.offerIndex} = ${o.offerIndex}`,
      ),
    );
  },
  {
    comment:
      'One row per Facebook offer, with its post, group, geocode, and the parcel at its geocoded address. parcel_match says how: address (the only parcel there), unit (the one with the unit the offer names), or building (one of several, so parcel_id is NULL and the parcel columns are their medians). community_council is Girdwood for an offer in Girdwood without a geocode. asking_monthly_rent and asking_sale_price are the one amount asked: of those in facebook_offer_prices at least 30% of the largest, the most repeated, then the first.',
  },
);
