/**
 * The views, recreated on every `connect`. Everything downstream reads these
 * rather than the tables in `schema.ts`.
 *
 * `listings` is derived from `airbnb_listing_observations`: `listingVersions`
 * rebuilds `valid_from`/`valid_to` with gaps-and-islands, and
 * `listingActivity` derives first/last/page-seen dates. Deriving keeps those
 * dates consistent with the observations (including for relisted listings)
 * and lets a version-logic bug be fixed by editing a view rather than
 * backfilling the only copy of the archive. `hosts` is built from
 * `airbnb_host_observations` the same way.
 *
 * `licenses` has one row per visible license with its latest page read,
 * `registrations` one row per STR Certificate number on a Short-Term Rentals
 * license, and `listingsActiveWithRegistration` joins Airbnb listings to it
 * on the registration id. `licenses` and `registrations` take parcel
 * attributes from `property_parcels` on `parcel_id`. Cleaning (the `'None'`
 * business name, the no-match placeholder coordinate) happens in the views,
 * so the raw tables can always be re-derived.
 *
 * Each view is a Drizzle `pgView` built with the query builder, so its
 * columns and their types are inferred from its query, and a query reading
 * it is checked against them: `qb.select().from(listings)` returns
 * `listings`' columns, and a renamed or retyped column is a type error in
 * every query that reads it. DuckDB syntax the Postgres dialect has no notion
 * of is a `sql` fragment inside the built query (see `sql.ts`). A selection
 * key is its column's SQL name in camelCase, which `views.test.ts` checks.
 *
 * The views are not in drizzle-kit's schema: `viewsSql()` renders them, in
 * `VIEWS` order, to the script `connect` runs on every open, which applies a
 * change without a migration.
 */

import {
  and,
  desc,
  eq,
  getTableColumns,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  max,
  min,
  notInArray,
  or,
  sql,
  type SQL,
  type SQLWrapper,
} from 'drizzle-orm';
import { getViewConfig, type PgView } from 'drizzle-orm/pg-core';

import {
  airbnbCalendarStatus,
  airbnbHostObservations,
  airbnbListingFirstReviews,
  airbnbListingObservations,
  airbnbListingPhotos,
  airbnbScrapeRuns,
  muniAddressGeocodes,
  muniLicenseHiddenReads,
  muniLicensePageReads,
  muniLicenseScrapeRuns,
  muniStrRegistrationObservations,
  propertyParcelScrapeRuns,
  propertyParcels,
  type LicenseIssuance,
  type LicenseLocation,
} from './schema.ts';
import {
  columnsOf,
  cte,
  filter,
  like,
  omit,
  qb,
  qualify,
  rename,
  struct,
  structEntry,
  fieldName,
  toSql,
  view,
  type Field,
  type FieldData,
} from './sql.ts';

/**
 * Days a listing may be absent from search before `listings.is_active` goes
 * false. Search occasionally omits a listing for a day.
 */
export const RETIREMENT_GRACE_DAYS = 5;

/**
 * The registration layer's `GeocodedAddress` for an address the Muni's
 * geocoder could not match, which comes with a placeholder coordinate
 * (-150.20935, 61.153442).
 */
export const NO_MATCH_GEOCODED_ADDRESS = 'Incomplete address provided. No Match.';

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

const GRACE = sql.raw(`INTERVAL ${RETIREMENT_GRACE_DAYS} DAY`);

/** `any_value(field)`, typed and decoded as `field`. */
function anyValue<F extends Field, N extends string>(field: F, name: N) {
  return like(field, sql`any_value(${field})`).as(name);
}

/** `last_value(value IGNORE NULLS)` over `window`, typed and decoded as `value`. */
function carryForward<F extends Field, N extends string>(value: F, window: SQL, name: N) {
  return like(value, sql`last_value(${value} IGNORE NULLS) OVER (${window})`).as(name);
}

/** 1 on a row whose `key` differs from the previous row's in `window`, else 0. */
function opensVersion(key: SQLWrapper, window: SQL) {
  return sql<number>`CASE WHEN ${key} IS DISTINCT FROM lag(${key}) OVER (${window}) THEN 1 ELSE 0 END`.as(
    'opens_version',
  );
}

// --------------------------------------------------------------------------
// Airbnb listings

const o = airbnbListingObservations;

/**
 * The date retirement is measured from: the latest run that completed its
 * writes. Observations alone would stop advancing on a day with no listings;
 * `airbnb_scrape_runs` alone would include failed runs, whose counts are NULL.
 */
export const latestScrapeDate = view('latest_scrape_date', (qb) => {
  const latest = qualify(
    qb
      .select({ scrapeDate: max(o.scrapeDate).as('scrape_date') })
      .from(o)
      .unionAll(
        qb
          .select({ scrapeDate: max(airbnbScrapeRuns.scrapeDate).as('scrape_date') })
          .from(airbnbScrapeRuns)
          .where(isNotNull(airbnbScrapeRuns.listingsSeen)),
      )
      .as('latest'),
  );
  return qb.select({ scrapeDate: like(o.scrapeDate, sql`max(${latest.scrapeDate})`).as('scrape_date') }).from(latest);
});

/** `(SELECT scrape_date FROM latest_scrape_date)`. */
const LATEST_SCRAPE_DATE = sql`(${qb.select({ scrapeDate: latestScrapeDate.scrapeDate }).from(latestScrapeDate)})`;

/** Whether `lastSeen` falls within the retirement grace window of the latest scrape. */
function seenWithinGrace(lastSeen: SQLWrapper) {
  return sql<boolean>`${lastSeen} >= ${LATEST_SCRAPE_DATE} - ${GRACE}`.as('is_active');
}

/**
 * Per listing: first and last seen, last successful page read, and whether
 * it is active. A listing is active if seen within `RETIREMENT_GRACE_DAYS`
 * of the latest scrape, because search occasionally omits a listing for a
 * day.
 */
export const listingActivity = view('listing_activity', (qb) =>
  qb
    .select({
      listingId: o.listingId,
      firstSeenDate: min(o.scrapeDate).as('first_seen_date'),
      lastSeenDate: max(o.scrapeDate).as('last_seen_date'),
      pageSeenDate: filter(max(o.scrapeDate), o.pageFetchOk).as('page_seen_date'),
      isActive: seenWithinGrace(max(o.scrapeDate)),
    })
    .from(o)
    .groupBy(o.listingId),
);

/**
 * The listing-page fields, as one struct. Carrying the whole struct keeps
 * "read the page, no registration id" (a struct holding a NULL) distinct from
 * "page not read" (a NULL struct).
 */
const PAGE_ATTRS = struct({
  location_is_exact: o.locationIsExact,
  location_exact_address: o.locationExactAddress,
  location_subtitle: o.locationSubtitle,
  location_verified: o.locationVerified,
  registration_id: o.registrationId,
  // False, not NULL, on rows from before registration_text was stored, so
  // they key the same as later rows; listingVersions makes it NULL on
  // versions with no such later row.
  claims_exempt: sql`coalesce(${o.registrationId} IS NULL AND trim(${o.registrationText}) ILIKE 'exempt', false)`,
  host_id: o.hostId,
  listing_type: o.listingType,
  building_type: o.buildingType,
  guest_capacity: o.guestCapacity,
  beds: o.beds,
  bedrooms: o.bedrooms,
  bathrooms: o.bathrooms,
});

/**
 * SCD2 versions. A version runs from the first day an attribute set was
 * observed until the next distinct set appears.
 *
 * The version key excludes values that change most days (rating, review
 * count, price hint, the price quote) and `url`, which is derived from
 * `listing_id`. Coordinates are rounded to 6dp so float noise doesn't open a
 * version. `page` holds the listing-page fields, so a listing changing
 * hands, converting from a whole home to a private room, changing its
 * building type, or changing its guest, bed, bedroom or bathroom count opens
 * a version. Photos are stored separately and never open one: hosts reorder
 * and replace photos far more often than the listing itself changes.
 */
export const listingVersions = view('listing_versions', (qb) => {
  const observed = cte('observed',
    qb
      .select({
        listingId: o.listingId,
        scrapeDate: o.scrapeDate,
        name: o.name,
        locationLat: o.locationLat,
        locationLng: o.locationLng,
        url: o.url,
        badges: o.badges,
        // NULL when the page fetch failed, so the carry-forward skips it.
        pageAttrs: sql`CASE WHEN ${o.pageFetchOk} THEN ${PAGE_ATTRS} END`.as('page_attrs'),
        // Whether claims_exempt was read rather than defaulted; outside the
        // version key.
        registrationTextRead: sql<boolean | null>`CASE WHEN ${o.pageFetchOk} THEN ${o.registrationText} IS NOT NULL END`.as(
          'registration_text_read',
        ),
      })
      .from(o),
  );
  const byObservation = sql`PARTITION BY ${observed.listingId} ORDER BY ${observed.scrapeDate}`;
  const carried = cte('carried',
    qb
      .select({
        ...omit(columnsOf(observed), 'pageAttrs', 'registrationTextRead'),
        pageAttrs: carryForward(observed.pageAttrs, byObservation, 'page_attrs'),
        registrationTextRead: carryForward(observed.registrationTextRead, byObservation, 'registration_text_read'),
      })
      .from(observed),
  );
  const versionKey = struct({
    name: carried.name,
    lat: sql`round(${carried.locationLat}, 6)`,
    lng: sql`round(${carried.locationLng}, 6)`,
    badges: sql`list_sort(${carried.badges})`,
    page: carried.pageAttrs,
  });
  const marked = cte('marked',
    qb
      .select({
        ...columnsOf(carried),
        opensVersion: opensVersion(versionKey, sql`PARTITION BY ${carried.listingId} ORDER BY ${carried.scrapeDate}`),
      })
      .from(carried),
  );
  const numbered = cte('numbered',
    qb
      .select({
        ...columnsOf(marked),
        versionNo: sql<bigint>`sum(${marked.opensVersion}) OVER (PARTITION BY ${marked.listingId} ORDER BY ${marked.scrapeDate})`.as(
          'version_no',
        ),
      })
      .from(marked),
  );
  // Every row in a group has the same version key, so any_value is exact.
  const aggregated = cte('aggregated',
    qb
      .select({
        listingId: numbered.listingId,
        versionNo: numbered.versionNo,
        validFrom: min(numbered.scrapeDate).as('valid_from'),
        versionLastSeenDate: max(numbered.scrapeDate).as('version_last_seen_date'),
        name: anyValue(numbered.name, 'name'),
        locationLat: anyValue(numbered.locationLat, 'location_lat'),
        locationLng: anyValue(numbered.locationLng, 'location_lng'),
        url: anyValue(numbered.url, 'url'),
        badges: anyValue(numbered.badges, 'badges'),
        pageAttrs: anyValue(numbered.pageAttrs, 'page_attrs'),
        registrationTextRead: sql<boolean | null>`bool_or(${numbered.registrationTextRead})`.as('registration_text_read'),
      })
      .from(numbered)
      .groupBy(numbered.listingId, numbered.versionNo),
  );
  const page = aggregated.pageAttrs;
  return qb
    .with(observed, carried, marked, numbered, aggregated)
    .select({
      ...omit(columnsOf(aggregated), 'pageAttrs', 'registrationTextRead'),
      locationIsExact: structEntry(page, o.locationIsExact),
      locationExactAddress: structEntry(page, o.locationExactAddress),
      locationSubtitle: structEntry(page, o.locationSubtitle),
      locationVerified: structEntry(page, o.locationVerified),
      registrationId: structEntry(page, o.registrationId),
      claimsExempt: sql<boolean | null>`CASE WHEN ${aggregated.registrationTextRead} THEN struct_extract(${page}, 'claims_exempt') END`.as(
        'claims_exempt',
      ),
      hostId: structEntry(page, o.hostId),
      listingType: structEntry(page, o.listingType),
      buildingType: structEntry(page, o.buildingType),
      guestCapacity: structEntry(page, o.guestCapacity),
      beds: structEntry(page, o.beds),
      bedrooms: structEntry(page, o.bedrooms),
      bathrooms: structEntry(page, o.bathrooms),
      validTo: like(
        aggregated.validFrom,
        sql`lead(${aggregated.validFrom}) OVER (PARTITION BY ${aggregated.listingId} ORDER BY ${aggregated.versionNo})`,
      ).as('valid_to'),
    })
    .from(aggregated);
});

/** The listing dimension every downstream query reads: one row per listing version. */
export const listings = view('listings', (qb) => {
  const v = listingVersions;
  const a = listingActivity;
  const r = airbnbListingFirstReviews;
  return qb
    .select({
      listingId: v.listingId,
      name: v.name,
      listingType: v.listingType,
      buildingType: v.buildingType,
      guestCapacity: v.guestCapacity,
      beds: v.beds,
      bedrooms: v.bedrooms,
      bathrooms: v.bathrooms,
      locationLat: v.locationLat,
      locationLng: v.locationLng,
      url: v.url,
      badges: v.badges,
      locationIsExact: v.locationIsExact,
      locationExactAddress: v.locationExactAddress,
      locationSubtitle: v.locationSubtitle,
      locationVerified: v.locationVerified,
      registrationId: v.registrationId,
      claimsExempt: v.claimsExempt,
      hostId: v.hostId,
      pageSeenDate: a.pageSeenDate,
      firstSeenDate: a.firstSeenDate,
      lastSeenDate: a.lastSeenDate,
      firstReviewDate: r.firstReviewDate,
      // The earlier of the first review and first_seen_date: the room was
      // listed on or before this date. An estimate, not the true listing
      // date: it can only be too late, never too early. A room with no
      // reviews from before this project saw it gets first_seen_date and
      // looks newer than it may be. `least` skips NULLs, so a listing with no
      // reviews, or not yet resolved, gets first_seen_date.
      firstAvailableDateEst: like(r.firstReviewDate, sql`least(${r.firstReviewDate}, ${a.firstSeenDate})`).as(
        'first_available_date_est',
      ),
      versionNo: v.versionNo,
      versionLastSeenDate: v.versionLastSeenDate,
      validFrom: v.validFrom,
      validTo: v.validTo,
      isActive: sql<boolean | null>`${v.validTo} IS NULL AND ${a.isActive}`.as('is_active'),
    })
    .from(v)
    .innerJoin(a, eq(a.listingId, v.listingId))
    .leftJoin(r, eq(r.listingId, v.listingId));
});

/** The current version of each active listing. */
export const listingsActive = view('listings_active', (qb) =>
  qb.select().from(listings).where(eq(listings.isActive, true)),
);

/** Each listing's most recent photo set. */
export const listingPhotosCurrent = view('listing_photos_current', (qb) => {
  const p = airbnbListingPhotos;
  return qb
    .selectDistinctOn([p.listingId], {
      listingId: p.listingId,
      photoUrls: p.photoUrls,
      photoCount: sql<number>`len(${p.photoUrls})::INTEGER`.as('photo_count'),
      photosValidFrom: rename(p.validFrom, 'photos_valid_from'),
    })
    .from(p)
    .orderBy(p.listingId, desc(p.validFrom));
});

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
export const calendarCurrent = view('calendar_current', (qb) => {
  const c = airbnbCalendarStatus;
  const a = listingActivity;
  return qb
    .select(getTableColumns(c))
    .from(c)
    .innerJoin(a, eq(a.listingId, c.listingId))
    .where(and(eq(c.isCurrent, true), or(eq(a.isActive, true), lte(c.nightDate, a.lastSeenDate))));
});

// --------------------------------------------------------------------------
// Airbnb hosts

const h = airbnbHostObservations;

/**
 * The start date one `timeAsHost` reading implies. Airbnb reports whole
 * months, so this lands up to a month after the true start depending on the
 * day of the month it was read. `hostActivity` takes the minimum over all
 * readings, which is why the start date is an aggregate rather than part of
 * the host version key.
 */
const IMPLIED_HOSTING_START = sql`(${h.scrapeDate} - to_months(12 * ${h.timeAsHostYears} + ${h.timeAsHostMonths}))::DATE`;

/**
 * Per host: first and last seen, last card read, and whether active, on the
 * same rule as `listingActivity`. `hosting_started_on` is the earliest start
 * date any reading implies, and `hosting_start_spread_days` how far the
 * readings disagree. Month rounding alone keeps the spread under about a
 * month; the `host_start_date_stable` check warns beyond that.
 */
export const hostActivity = view('host_activity', (qb) => {
  const earliestStart = like(h.scrapeDate, sql`min(${IMPLIED_HOSTING_START}) FILTER (WHERE ${h.profileReadOk})`);
  const latestStart = sql`max(${IMPLIED_HOSTING_START}) FILTER (WHERE ${h.profileReadOk})`;
  return qb
    .select({
      hostId: h.hostId,
      firstSeenDate: min(h.scrapeDate).as('first_seen_date'),
      lastSeenDate: max(h.scrapeDate).as('last_seen_date'),
      profileSeenDate: filter(max(h.scrapeDate), h.profileReadOk).as('profile_seen_date'),
      hostingStartedOn: earliestStart.as('hosting_started_on'),
      hostingStartSpreadDays: sql<number | null>`date_diff('day', ${earliestStart}, ${latestStart})::INTEGER`.as(
        'hosting_start_spread_days',
      ),
      // Whole years of `timeAsHost` at the latest reading.
      yearsHosting: like(
        h.timeAsHostYears,
        sql`arg_max(${h.timeAsHostYears}, ${h.scrapeDate}) FILTER (WHERE ${h.profileReadOk} AND ${h.timeAsHostYears} IS NOT NULL)`,
      ).as('years_hosting'),
      isActive: seenWithinGrace(max(h.scrapeDate)),
    })
    .from(h)
    .groupBy(h.hostId);
});

/**
 * Gaps-and-islands over (name, about), as in `listingVersions`. A day whose
 * card was not read contributes a NULL profile, which the carry-forward
 * skips, so a failed read neither blanks the host nor opens a version.
 * `timeAsHost` grows monthly, so it is summarized in `hostActivity` rather
 * than versioned.
 */
export const hostVersions = view('host_versions', (qb) => {
  const observed = cte('observed',
    qb
      .select({
        hostId: h.hostId,
        scrapeDate: h.scrapeDate,
        profile: sql`CASE WHEN ${h.profileReadOk} THEN ${struct({ name: h.name, about: h.about })} END`.as('profile'),
      })
      .from(h),
  );
  const carried = cte('carried',
    qb
      .select({
        hostId: observed.hostId,
        scrapeDate: observed.scrapeDate,
        profile: carryForward(observed.profile, sql`PARTITION BY ${observed.hostId} ORDER BY ${observed.scrapeDate}`, 'profile'),
      })
      .from(observed),
  );
  const marked = cte('marked',
    qb
      .select({
        ...columnsOf(carried),
        // Wrapped so "no card read yet" (a NULL profile) differs from lag()'s
        // NULL on the first row.
        opensVersion: opensVersion(
          struct({ p: carried.profile }),
          sql`PARTITION BY ${carried.hostId} ORDER BY ${carried.scrapeDate}`,
        ),
      })
      .from(carried),
  );
  const numbered = cte('numbered',
    qb
      .select({
        ...columnsOf(marked),
        versionNo: sql<bigint>`sum(${marked.opensVersion}) OVER (PARTITION BY ${marked.hostId} ORDER BY ${marked.scrapeDate})`.as(
          'version_no',
        ),
      })
      .from(marked),
  );
  const aggregated = cte('aggregated',
    qb
      .select({
        hostId: numbered.hostId,
        versionNo: numbered.versionNo,
        validFrom: min(numbered.scrapeDate).as('valid_from'),
        versionLastSeenDate: max(numbered.scrapeDate).as('version_last_seen_date'),
        profile: anyValue(numbered.profile, 'profile'),
      })
      .from(numbered)
      .groupBy(numbered.hostId, numbered.versionNo),
  );
  return qb
    .with(observed, carried, marked, numbered, aggregated)
    .select({
      ...omit(columnsOf(aggregated), 'profile'),
      name: structEntry(aggregated.profile, h.name),
      about: structEntry(aggregated.profile, h.about),
      validTo: like(
        aggregated.validFrom,
        sql`lead(${aggregated.validFrom}) OVER (PARTITION BY ${aggregated.hostId} ORDER BY ${aggregated.versionNo})`,
      ).as('valid_to'),
    })
    .from(aggregated);
});

/**
 * The host dimension. Join to `listings` on host_id; filter `is_active` for
 * one row per host.
 */
export const hosts = view('hosts', (qb) => {
  const v = hostVersions;
  const a = hostActivity;
  return qb
    .select({
      hostId: v.hostId,
      name: v.name,
      about: v.about,
      hostingStartedOn: a.hostingStartedOn,
      hostingStartedYear: sql<number | null>`year(${a.hostingStartedOn})::INTEGER`.as('hosting_started_year'),
      yearsHosting: a.yearsHosting,
      hostingStartSpreadDays: a.hostingStartSpreadDays,
      profileSeenDate: a.profileSeenDate,
      firstSeenDate: a.firstSeenDate,
      lastSeenDate: a.lastSeenDate,
      versionNo: v.versionNo,
      versionLastSeenDate: v.versionLastSeenDate,
      validFrom: v.validFrom,
      validTo: v.validTo,
      isActive: sql<boolean | null>`${v.validTo} IS NULL AND ${a.isActive}`.as('is_active'),
    })
    .from(v)
    .innerJoin(a, eq(a.hostId, v.hostId));
});

/**
 * Listings per host per completed run date. Counts only: no threshold
 * marking a commercial host is stored; that line is drawn downstream.
 *
 * - `listings_active`: listings held by the host that were live on
 *   scrape_date: the `listingActivity.is_active` rule evaluated as of that
 *   date.
 * - `listings_ever_seen`: distinct listings observed under the host on or
 *   before scrape_date, live or not.
 *
 * A row exists for every run date from the host's first observation on, so a
 * portfolio winding down reads as zeros rather than missing rows. A
 * listing's host is carried forward past failed page fetches as in
 * `listingVersions`, so the latest date agrees with `listings_active.host_id`.
 * A listing whose page was never read has no known host and is counted under
 * nobody.
 *
 * An Anchorage host listing portfolio: only the host's listings inside the
 * Municipality are counted, not the ones they hold elsewhere. That is a limit
 * of the data and not the question anyone is asking — a host running forty
 * dwellings from Palmer is a large operator with two listings here — but
 * nothing Airbnb publishes to us carries a host's total. See issue #34.
 */
export const hostListingPortfolios = view('host_listing_portfolios', (qb) => {
  const held = cte('held',
    qb
      .select({
        listingId: o.listingId,
        scrapeDate: o.scrapeDate,
        // A struct, so "read the page, no host" is not skipped over the way
        // "page not read" is.
        hostId: like(
          o.hostId,
          sql`struct_extract(last_value(CASE WHEN ${o.pageFetchOk} THEN ${struct({ host_id: o.hostId })} END IGNORE NULLS) OVER (PARTITION BY ${o.listingId} ORDER BY ${o.scrapeDate}), 'host_id')`,
        ).as('host_id'),
      })
      .from(o),
  );
  // Completed runs, by `latestScrapeDate`'s definition.
  const runDates = cte('run_dates',
    qb
      .select({ scrapeDate: o.scrapeDate })
      .from(o)
      .union(
        qb
          .select({ scrapeDate: airbnbScrapeRuns.scrapeDate })
          .from(airbnbScrapeRuns)
          .where(isNotNull(airbnbScrapeRuns.listingsSeen)),
      ),
  );
  // Each listing live on each run date, held by whoever its latest
  // observation on or before that date names.
  const live = cte('live',
    qb
      .selectDistinctOn([runDates.scrapeDate, held.listingId], {
        scrapeDate: runDates.scrapeDate,
        listingId: held.listingId,
        hostId: held.hostId,
      })
      .from(runDates)
      .innerJoin(held, sql`${held.scrapeDate} BETWEEN ${runDates.scrapeDate} - ${GRACE} AND ${runDates.scrapeDate}`)
      .orderBy(runDates.scrapeDate, held.listingId, desc(held.scrapeDate)),
  );
  const liveCounts = cte('live_counts',
    qb
      .select({
        hostId: live.hostId,
        scrapeDate: live.scrapeDate,
        listingsActive: sql<bigint>`count(*)`.as('listings_active'),
      })
      .from(live)
      .where(isNotNull(live.hostId))
      .groupBy(live.hostId, live.scrapeDate),
  );
  const firstHeld = cte('first_held',
    qb
      .select({
        hostId: held.hostId,
        listingId: held.listingId,
        scrapeDate: min(held.scrapeDate).as('scrape_date'),
      })
      .from(held)
      .where(isNotNull(held.hostId))
      .groupBy(held.hostId, held.listingId),
  );
  const newlySeen = cte('newly_seen',
    qb
      .select({
        hostId: firstHeld.hostId,
        scrapeDate: firstHeld.scrapeDate,
        listingsNew: sql<bigint>`count(*)`.as('listings_new'),
      })
      .from(firstHeld)
      .groupBy(firstHeld.hostId, firstHeld.scrapeDate),
  );
  const firstSeen = qualify(
    qb
      .select({ hostId: firstHeld.hostId, since: min(firstHeld.scrapeDate).as('since') })
      .from(firstHeld)
      .groupBy(firstHeld.hostId)
      .as('first_seen'),
  );
  const panel = cte('panel',
    qb
      .select({ hostId: firstSeen.hostId, scrapeDate: runDates.scrapeDate })
      .from(firstSeen)
      .innerJoin(runDates, gte(runDates.scrapeDate, firstSeen.since)),
  );
  return qb
    .with(held, runDates, live, liveCounts, firstHeld, newlySeen, panel)
    .select({
      hostId: panel.hostId,
      scrapeDate: panel.scrapeDate,
      listingsActive: sql<number>`coalesce(${liveCounts.listingsActive}, 0)::INTEGER`.as('listings_active'),
      listingsEverSeen: sql<number>`sum(coalesce(${newlySeen.listingsNew}, 0)) OVER (PARTITION BY ${panel.hostId} ORDER BY ${panel.scrapeDate})::INTEGER`.as(
        'listings_ever_seen',
      ),
    })
    .from(panel)
    .leftJoin(liveCounts, and(eq(liveCounts.hostId, panel.hostId), eq(liveCounts.scrapeDate, panel.scrapeDate)))
    .leftJoin(newlySeen, and(eq(newlySeen.hostId, panel.hostId), eq(newlySeen.scrapeDate, panel.scrapeDate)));
});

/**
 * `listingsActive` plus the owning host's profile and listing portfolio as of
 * the latest run, so "is this Girdwood listing part of a large one?" needs no
 * join. The host columns are NULL when the host is unknown.
 */
export const listingsActiveWithHost = view('listings_active_with_host', (qb) => {
  const l = listingsActive;
  const p = hostListingPortfolios;
  return qb
    .select({
      ...columnsOf(l),
      hostName: rename(hosts.name, 'host_name'),
      hostYearsHosting: rename(hosts.yearsHosting, 'host_years_hosting'),
      hostHostingStartedOn: rename(hosts.hostingStartedOn, 'host_hosting_started_on'),
      hostListingsActive: rename(p.listingsActive, 'host_listings_active'),
      hostListingsEverSeen: rename(p.listingsEverSeen, 'host_listings_ever_seen'),
    })
    .from(l)
    .leftJoin(hosts, and(eq(hosts.hostId, l.hostId), isNull(hosts.validTo)))
    .leftJoin(p, and(eq(p.hostId, l.hostId), eq(p.scrapeDate, LATEST_SCRAPE_DATE)));
});

// --------------------------------------------------------------------------
// The Municipality's licenses and registrations

/**
 * The latest license scrape that completed its writes. The registry is the
 * Short-Term Rentals licenses among the license pages, so this is the date
 * `registrations` is current to.
 */
export const latestRegistryDate = view('latest_registry_date', (qb) =>
  qb
    .select({ scrapeDate: max(muniLicenseScrapeRuns.scrapeDate).as('scrape_date') })
    .from(muniLicenseScrapeRuns)
    .where(isNull(muniLicenseScrapeRuns.errorSummary)),
);

/** `issuance`'s entry `key`, an issuance being a struct of `muni_license_page_reads.issuances`. */
function issuanceEntry<K extends keyof LicenseIssuance>(issuance: SQLWrapper, key: K) {
  return sql<LicenseIssuance[K]>`struct_extract(${issuance}, ${sql.raw(`'${key}'`)})`;
}

/** The values of the locations labelled `label`, in page order. */
function locationValues(locations: SQLWrapper, label: string) {
  return sql<string[] | null>`[l.value FOR l IN ${locations} IF l.label = ${sql.raw(`'${label}'`)}]`;
}

/** The parcel id when `locations` names exactly one parcel. */
function singleParcelId(locations: SQLWrapper) {
  return sql<string | null>`CASE WHEN len(${locationValues(locations, 'Property')}) = 1 THEN ${locationValues(locations, 'Property')}[1] END`.as(
    'parcel_id',
  );
}

/** Whether `issuanceStatus` makes a license active. */
function issuanceIsActive(issuanceStatus: SQLWrapper) {
  return sql<boolean>`coalesce(${inArray(issuanceStatus, [...ACTIVE_ISSUANCE_STATUSES])}, false)`.as('is_active');
}

/**
 * One row per license with a visible page, of any license type: the latest
 * page read of each id, without its scrape_date, plus the first and last
 * dates it was read visible. An id whose latest read found it hidden is left
 * out.
 *
 * - `is_active`: the license's most recent issuance (latest issued_date; the
 *   page lists newest first, so the first of a tie or of undated ones) has
 *   status Active or Issued. The page's own Application Status is Active on
 *   licenses whose only issuance expired, so it is not used.
 * - `address`: the Address location (a property record's address), else the
 *   first location that is not a parcel id, which is usually the text the
 *   licensee typed. `parcel_id`: the parcel id when the page names exactly
 *   one.
 * - `parcel_type` ('RESIDENTIAL', 'CONDO', ...) and `parcel_living_units`
 *   are property_parcels' parcel_type and total_living_units for parcel_id,
 *   NULL when the license names no single parcel or the parcel scrape has not
 *   seen it.
 * - `geocoded_*` and `community_council` are the Muni geocoder's match for
 *   the address (muni_address_geocodes), NULL when it has none or has not
 *   been asked yet.
 */
export const licenses = view('licenses', (qb) => {
  const p = muniLicensePageReads;
  const readDates = cte('read_dates',
    qb
      .select({
        cityviewLicenseId: p.cityviewLicenseId,
        firstReadDate: min(p.scrapeDate).as('first_read_date'),
        lastReadDate: max(p.scrapeDate).as('last_read_date'),
      })
      .from(p)
      .groupBy(p.cityviewLicenseId),
  );
  const hiddenDates = cte('hidden_dates',
    qb
      .select({
        cityviewLicenseId: muniLicenseHiddenReads.cityviewLicenseId,
        lastHiddenDate: max(muniLicenseHiddenReads.scrapeDate).as('last_hidden_date'),
      })
      .from(muniLicenseHiddenReads)
      .groupBy(muniLicenseHiddenReads.cityviewLicenseId),
  );
  const latest = cte('latest',
    qb
      .select(getTableColumns(p))
      .from(p)
      .innerJoin(
        readDates,
        and(eq(readDates.cityviewLicenseId, p.cityviewLicenseId), eq(readDates.lastReadDate, p.scrapeDate)),
      ),
  );
  const places = cte('places',
    qb
      .select({
        cityviewLicenseId: latest.cityviewLicenseId,
        address: sql<string | null>`coalesce(${locationValues(latest.locations, 'Address')}[1], [l.value FOR l IN ${latest.locations} IF l.label IS DISTINCT FROM 'Property'][1])`.as(
          'address',
        ),
        parcelId: singleParcelId(latest.locations),
      })
      .from(latest),
  );
  const unnested = qualify(
    qb
      .select({
        cityviewLicenseId: latest.cityviewLicenseId,
        issuance: sql`unnest(${latest.issuances})`.as('issuance'),
        position: sql<number>`generate_subscripts(${latest.issuances}, 1)`.as('position'),
      })
      .from(latest)
      .as('unnested'),
  );
  const latestIssuance = cte('latest_issuance',
    qb
      .selectDistinctOn([unnested.cityviewLicenseId], {
        cityviewLicenseId: unnested.cityviewLicenseId,
        issuanceStatus: issuanceEntry(unnested.issuance, 'status').as('issuance_status'),
      })
      .from(unnested)
      .orderBy(
        unnested.cityviewLicenseId,
        sql`${issuanceEntry(unnested.issuance, 'issued_date')} DESC NULLS LAST`,
        unnested.position,
      ),
  );
  const g = muniAddressGeocodes;
  const pp = propertyParcels;
  return qb
    .with(readDates, hiddenDates, latest, places, latestIssuance)
    .select({
      ...omit(columnsOf(latest), 'scrapeDate'),
      firstReadDate: readDates.firstReadDate,
      lastReadDate: readDates.lastReadDate,
      isActive: issuanceIsActive(latestIssuance.issuanceStatus),
      address: places.address,
      parcelId: places.parcelId,
      parcelType: pp.parcelType,
      parcelLivingUnits: rename(pp.totalLivingUnits, 'parcel_living_units'),
      geocodedAddress: rename(g.matchedAddress, 'geocoded_address'),
      geocodedLat: rename(g.lat, 'geocoded_lat'),
      geocodedLng: rename(g.lng, 'geocoded_lng'),
      communityCouncil: g.communityCouncil,
    })
    .from(latest)
    .innerJoin(readDates, eq(readDates.cityviewLicenseId, latest.cityviewLicenseId))
    .innerJoin(places, eq(places.cityviewLicenseId, latest.cityviewLicenseId))
    .leftJoin(hiddenDates, eq(hiddenDates.cityviewLicenseId, latest.cityviewLicenseId))
    .leftJoin(latestIssuance, eq(latestIssuance.cityviewLicenseId, latest.cityviewLicenseId))
    .leftJoin(g, eq(g.address, places.address))
    .leftJoin(pp, eq(pp.parcelId, places.parcelId))
    .where(or(isNull(hiddenDates.lastHiddenDate), lt(hiddenDates.lastHiddenDate, readDates.lastReadDate)));
});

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
 * A registration in the archive whose number no license in `licenses` shows
 * keeps its layer row: is_active is false, the license_* columns are NULL,
 * and first_seen_date and last_seen_date are its layer dates.
 */
export const registrations = view('registrations', (qb) => {
  const strLicenses = qualify(
    qb
      .select({
        ...columnsOf(licenses),
        issuance: sql`unnest(${licenses.issuances})`.as('issuance'),
        position: sql<number>`generate_subscripts(${licenses.issuances}, 1)`.as('position'),
      })
      .from(licenses)
      .where(eq(licenses.licenseType, SHORT_TERM_RENTALS))
      .as('str_licenses'),
  );
  const number = issuanceEntry(strLicenses.issuance, 'number');
  const certificates = cte('certificates',
    qb
      .selectDistinctOn([number], {
        ...omit(columnsOf(strLicenses), 'issuance'),
        // Filtered to non-NULL below.
        registrationId: like(muniStrRegistrationObservations.registrationId, number).as('registration_id'),
        issuanceStatus: issuanceEntry(strLicenses.issuance, 'status').as('issuance_status'),
        issuanceIssuedDate: like(
          muniStrRegistrationObservations.issuedDate,
          issuanceEntry(strLicenses.issuance, 'issued_date'),
        ).as('issuance_issued_date'),
        issuanceExpiresDate: like(
          muniStrRegistrationObservations.expiresDate,
          issuanceEntry(strLicenses.issuance, 'expires_date'),
        ).as('issuance_expires_date'),
      })
      .from(strLicenses)
      .where(and(sql`${issuanceEntry(strLicenses.issuance, 'type')} = ${STR_CERTIFICATE}`, isNotNull(number)))
      // A number on two licenses, or twice on one, takes the latest read and
      // then the most recent issuance.
      .orderBy(
        number,
        desc(strLicenses.lastReadDate),
        sql`${issuanceEntry(strLicenses.issuance, 'issued_date')} DESC NULLS LAST`,
        strLicenses.position,
        desc(strLicenses.cityviewLicenseId),
      ),
  );
  const p = muniLicensePageReads;
  const strReads = qualify(
    qb
      .select({ scrapeDate: p.scrapeDate, issuance: sql`unnest(${p.issuances})`.as('issuance') })
      .from(p)
      .where(eq(p.licenseType, SHORT_TERM_RENTALS))
      .as('str_reads'),
  );
  const readNumber = issuanceEntry(strReads.issuance, 'number');
  const sightings = cte('sightings',
    qb
      .select({
        registrationId: like(muniStrRegistrationObservations.registrationId, readNumber).as('registration_id'),
        firstSeenDate: min(strReads.scrapeDate).as('first_seen_date'),
        lastSeenDate: max(strReads.scrapeDate).as('last_seen_date'),
      })
      .from(strReads)
      .where(and(sql`${issuanceEntry(strReads.issuance, 'type')} = ${STR_CERTIFICATE}`, isNotNull(readNumber)))
      .groupBy(readNumber),
  );
  const m = muniStrRegistrationObservations;
  const archived = cte('archived',
    qb
      .selectDistinctOn([m.registrationId], {
        ...getTableColumns(m),
        // CityView's own row id for the license, read from its status_url.
        cityviewLicenseId: sql<number | null>`nullif(regexp_extract(${m.statusUrl}, '[?&]licenseId=(\\d+)', 1), '')::INTEGER`.as(
          'cityview_license_id',
        ),
      })
      .from(m)
      .orderBy(m.registrationId, desc(m.scrapeDate)),
  );
  const archivedDates = cte('archived_dates',
    qb
      .select({
        registrationId: m.registrationId,
        firstSeenDate: min(m.scrapeDate).as('first_seen_date'),
        lastSeenDate: max(m.scrapeDate).as('last_seen_date'),
      })
      .from(m)
      .groupBy(m.registrationId),
  );
  const airbnb = cte('airbnb',
    qb
      .select({
        registrationId: listingsActive.registrationId,
        listings: sql<number>`count(*)::INTEGER`.as('listings'),
      })
      .from(listingsActive)
      .where(isNotNull(listingsActive.registrationId))
      .groupBy(listingsActive.registrationId),
  );
  const c = certificates;
  const a = archived;
  const pp = propertyParcels;
  const licenseGeocoded = isNotNull(c.geocodedAddress);
  const fromLicenses = qb
    .select({
      registrationId: c.registrationId,
      licenseId: c.licenseId,
      cityviewLicenseId: c.cityviewLicenseId,
      status: rename(c.issuanceStatus, 'status'),
      submittedDate: a.submittedDate,
      issuedDate: rename(c.issuanceIssuedDate, 'issued_date'),
      expiresDate: rename(c.issuanceExpiresDate, 'expires_date'),
      businessName: c.businessName,
      registeredAddress: rename(c.address, 'registered_address'),
      // The license's geocode as a whole, or the archive's as a whole, so a
      // coordinate and its council always come from one geocoding.
      communityCouncil: like(
        c.communityCouncil,
        sql`CASE WHEN ${licenseGeocoded} THEN ${c.communityCouncil} ELSE ${a.communityCouncil} END`,
      ).as('community_council'),
      parcelType: pp.parcelType,
      layerParcelType: rename(a.parcelType, 'layer_parcel_type'),
      geocodedAddress: like(c.geocodedAddress, sql`coalesce(${c.geocodedAddress}, ${a.geocodedAddress})`).as(
        'geocoded_address',
      ),
      geocodedLat: like(
        c.geocodedLat,
        sql`CASE WHEN ${licenseGeocoded} THEN ${c.geocodedLat} ELSE ${a.geocodedLat} END`,
      ).as('geocoded_lat'),
      geocodedLng: like(
        c.geocodedLng,
        sql`CASE WHEN ${licenseGeocoded} THEN ${c.geocodedLng} ELSE ${a.geocodedLng} END`,
      ).as('geocoded_lng'),
      statusUrl: sql<string | null>`'https://www.muni.org/CityViewPortal/License/Status?licenseId=' || ${c.cityviewLicenseId} || '&category=B'`.as(
        'status_url',
      ),
      licenseReadDate: rename(c.lastReadDate, 'license_read_date'),
      licenseStatus: rename(c.status, 'license_status'),
      licenseType: c.licenseType,
      licenseDescription: rename(c.description, 'license_description'),
      licenseBusinessName: rename(c.businessName, 'license_business_name'),
      licenseLocations: rename(c.locations, 'license_locations'),
      licenseIssuances: rename(c.issuances, 'license_issuances'),
      firstSeenDate: sightings.firstSeenDate,
      lastSeenDate: sightings.lastSeenDate,
      isActive: issuanceIsActive(c.issuanceStatus),
    })
    .from(c)
    .innerJoin(sightings, eq(sightings.registrationId, c.registrationId))
    .leftJoin(a, eq(a.registrationId, c.registrationId))
    .leftJoin(pp, eq(pp.parcelId, c.parcelId));
  // Archived registrations no license in `licenses` shows. First in the
  // union, so its NULLs type the license columns as nullable.
  const archiveOnly = qb
    .select({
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
      parcelType: sql<string | null>`NULL`.as('parcel_type'),
      layerParcelType: rename(a.parcelType, 'layer_parcel_type'),
      geocodedAddress: a.geocodedAddress,
      geocodedLat: a.geocodedLat,
      geocodedLng: a.geocodedLng,
      statusUrl: a.statusUrl,
      licenseReadDate: sql<string | null>`NULL`.as('license_read_date'),
      licenseStatus: sql<string | null>`NULL`.as('license_status'),
      licenseType: sql<string | null>`NULL`.as('license_type'),
      licenseDescription: sql<string | null>`NULL`.as('license_description'),
      licenseBusinessName: sql<string | null>`NULL`.as('license_business_name'),
      licenseLocations: sql<LicenseLocation[] | null>`NULL`.as('license_locations'),
      licenseIssuances: sql<LicenseIssuance[] | null>`NULL`.as('license_issuances'),
      firstSeenDate: archivedDates.firstSeenDate,
      lastSeenDate: archivedDates.lastSeenDate,
      isActive: sql<boolean>`false`.as('is_active'),
    })
    .from(a)
    .innerJoin(archivedDates, eq(archivedDates.registrationId, a.registrationId))
    .where(notInArray(a.registrationId, qb.select({ registrationId: c.registrationId }).from(c)));
  const combined = cte('combined', archiveOnly.unionAll(fromLicenses));
  const r = combined;
  // NULL where the archive's geocoding found no match, instead of its
  // placeholder coordinate.
  const geocodeMatched = sql`${r.geocodedAddress} IS DISTINCT FROM ${NO_MATCH_GEOCODED_ADDRESS}`;
  return qb
    .with(certificates, sightings, archived, archivedDates, airbnb, combined)
    .select({
      registrationId: r.registrationId,
      licenseId: r.licenseId,
      cityviewLicenseId: r.cityviewLicenseId,
      status: r.status,
      submittedDate: r.submittedDate,
      issuedDate: r.issuedDate,
      expiresDate: r.expiresDate,
      businessName: like(r.businessName, sql`nullif(${r.businessName}, 'None')`).as('business_name'),
      registeredAddress: r.registeredAddress,
      communityCouncil: r.communityCouncil,
      parcelType: r.parcelType,
      layerParcelType: r.layerParcelType,
      geocodedAddress: r.geocodedAddress,
      geocodedLat: like(r.geocodedLat, sql`CASE WHEN ${geocodeMatched} THEN ${r.geocodedLat} END`).as('geocoded_lat'),
      geocodedLng: like(r.geocodedLng, sql`CASE WHEN ${geocodeMatched} THEN ${r.geocodedLng} END`).as('geocoded_lng'),
      statusUrl: r.statusUrl,
      licenseReadDate: r.licenseReadDate,
      licenseStatus: r.licenseStatus,
      licenseType: r.licenseType,
      licenseDescription: r.licenseDescription,
      licenseBusinessName: r.licenseBusinessName,
      // Parcel ids linked to property records. A parcel id typed as text has
      // no label and is not included (license 13990).
      licenseParcelIds: locationValues(r.licenseLocations, 'Property').as('license_parcel_ids'),
      licenseAddresses: locationValues(r.licenseLocations, 'Address').as('license_addresses'),
      // The parcel id when the license lists exactly one; join to
      // anchorage-property's parcels on it.
      parcelId: singleParcelId(r.licenseLocations),
      licenseIssuances: r.licenseIssuances,
      airbnbListingsActive: sql<number>`coalesce(${airbnb.listings}, 0)`.as('airbnb_listings_active'),
      firstSeenDate: r.firstSeenDate,
      lastSeenDate: r.lastSeenDate,
      isActive: r.isActive,
    })
    .from(r)
    .leftJoin(airbnb, eq(airbnb.registrationId, r.registrationId));
});

/** The registrations whose STR Certificate is Active or Issued. */
export const registrationsActive = view('registrations_active', (qb) =>
  qb.select().from(registrations).where(eq(registrations.isActive, true)),
);

/**
 * `listingsActive` plus the registration its page cites. The registration
 * columns are NULL when the listing shows no number, `claims_exempt` ones
 * included, or no license page read shows it: a typo, a number on a license
 * whose page is hidden, or one issued since the license scrape last read new
 * license ids.
 */
export const listingsActiveWithRegistration = view('listings_active_with_registration', (qb) => {
  const l = listingsActive;
  const r = registrations;
  return qb
    .select({
      ...columnsOf(l),
      registrationFound: sql<boolean>`${r.registrationId} IS NOT NULL`.as('registration_found'),
      registrationIsActive: rename(r.isActive, 'registration_is_active'),
      registrationBusinessName: rename(r.businessName, 'registration_business_name'),
      registrationAddress: rename(r.registeredAddress, 'registration_address'),
      registrationParcelId: rename(r.parcelId, 'registration_parcel_id'),
      registrationParcelType: rename(r.parcelType, 'registration_parcel_type'),
      registrationCommunityCouncil: rename(r.communityCouncil, 'registration_community_council'),
      registrationIssuedDate: rename(r.issuedDate, 'registration_issued_date'),
      registrationExpiresDate: rename(r.expiresDate, 'registration_expires_date'),
      registrationLicenseDescription: rename(r.licenseDescription, 'registration_license_description'),
      registrationAirbnbListingsActive: rename(r.airbnbListingsActive, 'registration_airbnb_listings_active'),
    })
    .from(l)
    .leftJoin(r, eq(r.registrationId, l.registrationId));
});

// --------------------------------------------------------------------------
// Freshness

/** The upstream sources `sourceFreshness` reports on. */
export type Source = 'airbnb' | 'muni_licenses' | 'property_parcels';

/**
 * One row per upstream source, always present, over its runs that completed
 * their writes (no error_summary): last_success_date is the latest
 * scrape_date and last_success_finished_at the latest run_finished_at, both
 * NULL when the source has no such run. A source whose workflow is failing
 * keeps its last good date while the others move on.
 */
export const sourceFreshness = view('source_freshness', (qb) => {
  const lastSuccess = (
    source: Source,
    runs: typeof airbnbScrapeRuns | typeof muniLicenseScrapeRuns | typeof propertyParcelScrapeRuns,
  ) =>
    qb
      .select({
        source: sql<Source>`${sql.raw(`'${source}'`)}`.as('source'),
        lastSuccessDate: max(runs.scrapeDate).as('last_success_date'),
        lastSuccessFinishedAt: max(runs.runFinishedAt).as('last_success_finished_at'),
      })
      .from(runs)
      .where(isNull(runs.errorSummary));
  return lastSuccess('airbnb', airbnbScrapeRuns)
    .unionAll(lastSuccess('muni_licenses', muniLicenseScrapeRuns))
    .unionAll(lastSuccess('property_parcels', propertyParcelScrapeRuns));
});

// --------------------------------------------------------------------------
// The script

/** Every view, in dependency order: each reads only tables and the views before it. */
export const VIEWS = [
  latestScrapeDate,
  listingActivity,
  listingVersions,
  listings,
  listingsActive,
  listingPhotosCurrent,
  calendarCurrent,
  hostActivity,
  hostVersions,
  hosts,
  hostListingPortfolios,
  listingsActiveWithHost,
  latestRegistryDate,
  licenses,
  registrations,
  registrationsActive,
  listingsActiveWithRegistration,
  sourceFreshness,
] as const;

/** The name of every view, as DuckDB knows it. */
export type ViewName = (typeof VIEWS)[number]['_']['name'];

/** A row of `view`, as `db.orm` returns it. */
export type ViewRow<V extends PgView> = { [K in keyof V['_']['selectedFields']]: FieldData<V['_']['selectedFields'][K]> };

/**
 * Comments stored in the database file, so readers of the published .duckdb
 * see a view's scope. `column` is a selection key of `view`.
 */
const COMMENTS: { view: PgView; column?: string; text: string }[] = [
  {
    view: hostListingPortfolios,
    text: "Listings per Airbnb host account per scrape date: the host's Anchorage listing portfolio. Counts only listings inside the Municipality, so a host with 2 here and 40 elsewhere reads as 2 — their true portfolio is not recoverable from this database. No threshold marking a commercial host is stored.",
  },
  {
    view: hostListingPortfolios,
    column: 'listingsActive',
    text: 'Listings held by this host that were live on scrape_date (seen within the retirement grace window ending that day).',
  },
  {
    view: hostListingPortfolios,
    column: 'listingsEverSeen',
    text: 'Distinct listings observed under this host on or before scrape_date, active or inactive.',
  },
  {
    view: listingsActiveWithHost,
    text: "listings_active plus the host's name, tenure, and host_listing_portfolios counts as of the latest run. NULL when the host is unknown. Portfolio counts cover only listings inside the Municipality.",
  },
  {
    view: latestRegistryDate,
    text: 'The latest license scrape that completed its writes (muni_license_scrape_runs with no error_summary).',
  },
  {
    view: licenses,
    text: "One row per CityView license with a visible page, of any type (Short-Term Rentals, Business, Alcohol): its latest page read, first_read_date and last_read_date. Licenses whose latest read found the id hidden are left out. is_active means the most recent issuance's status is Active or Issued. parcel_type (RESIDENTIAL, CONDO, ...) and parcel_living_units are property_parcels.parcel_type and total_living_units for parcel_id. geocoded_* and community_council are the Muni geocoder's match for address.",
  },
  {
    view: registrations,
    text: "One row per STR registration: each STR Certificate number on a Short-Term Rentals license page, plus registrations only the archived registration layer holds. is_active means the STR Certificate's status is Active or Issued; archive-only registrations are not active. geocoded_* and community_council are the license's geocode, else the archived layer's. parcel_type is property_parcels.parcel_type for the license's parcel (RESIDENTIAL, CONDO, ...). layer_parcel_type is the archived layer's ParcelType (Residential, Commercial). submitted_date comes from the archived layer.",
  },
  {
    view: listingsActiveWithRegistration,
    text: 'listings_active plus the Municipal registration matching registration_id. Registration columns are NULL when there is no match.',
  },
  {
    view: sourceFreshness,
    text: 'One row per upstream source (airbnb, muni_licenses, property_parcels): the latest date and finish time among its runs with no error_summary, NULL when it has none.',
  },
];

/**
 * Views under names this file no longer creates. `CREATE OR REPLACE VIEW`
 * cannot remove one, so a published database would carry a renamed view's old
 * name forever, still answering queries from a definition nothing maintains.
 * Everything is recreated straight after, so dropping these first is safe.
 */
const DROPPED_VIEWS = [
  // Renamed to host_listing_portfolios: a portfolio needs to say whose it is
  // and what it counts.
  'host_portfolios',
  // Replaced by licenses, which leaves out ids whose latest read is hidden.
  'license_pages_latest',
];

/** The SQL name of `view`'s field `key`. */
export function viewColumnName(view: PgView, key: string): string {
  const field = getViewConfig(view).selectedFields[key];
  if (field === undefined) throw new Error(`\`${getViewConfig(view).name}\` has no field \`${key}\``);
  return fieldName(field as Field);
}

function literal(text: string): string {
  return `'${text.replaceAll("'", "''")}'`;
}

/** The script `connect` runs: drop retired names, create every view, store the comments. */
export function viewsSql(): string {
  const statements = [
    ...DROPPED_VIEWS.map((name) => `DROP VIEW IF EXISTS ${name};`),
    ...VIEWS.map((view) => {
      const { name, query } = getViewConfig(view);
      return `CREATE OR REPLACE VIEW ${name} AS\n${toSql(query!)};`;
    }),
    ...COMMENTS.map(({ view, column, text }) => {
      const name = getViewConfig(view).name;
      return column === undefined
        ? `COMMENT ON VIEW ${name} IS ${literal(text)};`
        : `COMMENT ON COLUMN ${name}.${viewColumnName(view, column)} IS ${literal(text)};`;
    }),
  ];
  return statements.join('\n\n');
}
