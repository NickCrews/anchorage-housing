/**
 * The tables, as Drizzle definitions. `drizzle-kit generate` turns a change
 * here into a migration in `../drizzle`, which `connect` applies.
 *
 * Each table name starts with its source: `airbnb_`, `muni_str_` for the
 * Municipal Clerk's STR registration layer, `muni_license_` for the Muni's
 * CityView license pages, `muni_address_` for the Muni's geocoder, and
 * `muni_permit_` for Development Services' permit activity reports,
 * `property_` for anchorage-property's parcel database, and `hud_` for
 * HUD's Fair Market Rents. Views
 * are named for what they derive (`listings`, `registrations`) and carry no
 * prefix.
 *
 * Airbnb:
 *
 * - `airbnb_listing_observations`: append-only, one row per (listing, scrape
 *   date) with everything read that day from search and the listing page.
 *   The only stored facts about a listing.
 * - `airbnb_calendar_status`: SCD2 on (listing_id, night_date). A night that
 *   leaves Airbnb's ~12-month calendar window is no longer observed, so its
 *   last value stays as the realized available / not-available state.
 * - `airbnb_listing_first_reviews`: one row per listing whose earliest review
 *   date has been resolved. Keyed by `listing_id` rather than a column on
 *   `airbnb_listing_observations`, because it is resolved once: as a daily
 *   column it would be NULL on every row but one per listing.
 * - `airbnb_reviews`: one row per review read, with when it was posted and how
 *   long the stay was. No text, rating or reviewer: a review is kept as evidence
 *   that a stay ended.
 * - `airbnb_review_reads`: one row per (listing, scrape date) its reviews were
 *   read, with how many it had.
 * - `airbnb_listing_photos`: each listing's photo gallery, one row per
 *   distinct set, written only when its photos or cover photo differ from the
 *   listing's previous set.
 * - `airbnb_host_observations`: append-only, one row per (host, scrape date)
 *   for every host of a listing observed that day: the host card from
 *   the listing page.
 * - `airbnb_scrape_runs`: one row per Airbnb scrape.
 *
 * `airbnb_calendar_status` is stored change-only because a daily snapshot
 * would be ~950k rows/day, and `airbnb_listing_photos` because a gallery of
 * ~20 URLs on every daily row would grow the published database by hundreds
 * of MB a year. Listings are ~2600 rows/day, so they are stored daily and
 * `listings` is a view (see `views.ts`).
 *
 * Listing-page fields share the row with the search fields so that
 * `location_is_exact` is readable next to `location_lat`/`location_lng`
 * without a join. A day whose page fetch failed stores `page_fetch_ok =
 * false` and NULLs; the views carry the last successful read forward.
 *
 * The Muni, stored as published:
 *
 * - `muni_str_registration_observations`: append-only, one row per
 *   (registration, registry run) from the Clerk's ArcGIS layer. The layer
 *   lists only active registrations, so a registration's absence from a run
 *   is the only record that it lapsed.
 * - `muni_str_registry_runs`: one row per registry run, which read the
 *   registration layer and then a batch of license pages.
 *
 * The layer answers only with a token, so these two tables are an archive
 * that nothing writes. `registrations` takes the layer's geocoding from it
 * for a license whose own address has no match.
 *
 * - `muni_license_page_reads`: one row per visible CityView license page
 *   read, of any license type. Pages are read on a rolling schedule, not
 *   every run.
 * - `muni_license_hidden_reads`: one row per read of a hidden license id.
 * - `muni_license_scrape_runs`: one row per license scrape.
 *
 * Together the two read tables are the scrape's state: which ids have been
 * read, when, and what they were.
 *
 * - `muni_address_geocodes`: one row per license address the Muni's geocoder
 *   was asked about, with its community council. The license scrape writes it
 *   after its page reads, and `licenses` joins it on the address.
 *
 * anchorage-property, which archives the Muni's parcels with their history:
 *
 * - `property_parcels`: one row per parcel, the current state of
 *   anchorage-property's `parcels_current`, replaced whole by each parcel
 *   scrape. History stays in anchorage-property; `licenses` and
 *   `registrations` join it on `parcel_id`.
 * - `property_parcel_scrape_runs`: one row per parcel scrape.
 *
 * The State of Alaska's Division of Corporations, Business and Professional
 * Licensing, from its database downloads, each replaced whole by every scrape:
 *
 * - `state_business_licenses`: one row per active state business license.
 * - `state_entities`: one row per registered corporation, LLC, partnership,
 *   nonprofit or business name.
 * - `state_entity_officials`: one row per official or registered agent of an
 *   entity.
 * - `state_scrape_runs`: one row per scrape.
 *
 * Development Services' monthly building permit activity reports:
 *
 * - `muni_permit_reports`: one row per report file read, keyed by its URL.
 * - `muni_permits`: one row per line of a report, every permit processed in
 *   its month. A month's rows are replaced when the Muni uploads its report
 *   again.
 * - `muni_permit_scrape_runs`: one row per permit scrape.
 *
 * The State of Alaska's Division of Elections:
 *
 * - `state_voters`: one row per registered voter in the statewide voter
 *   list, the list last loaded, replaced whole by each load.
 * - `state_voter_list_loads`: one row per load.
 *
 * HUD's Fair Market Rents, from the HUD User API:
 *
 * - `hud_fair_market_rents`: one row per (fiscal year, Alaska borough or
 *   census area, bedrooms). A fiscal year's rows are replaced whenever that
 *   year is scraped again.
 * - `hud_scrape_runs`: one row per HUD scrape.
 *
 * This repo's own hand-maintained files under `curated/names/`, loaded whole by
 * `anchorage-housing names load` (see `nameViews.ts` and CONTRIBUTING):
 *
 * - `curated_people`, `curated_orgs`: people and organizations a reviewer
 *   recorded, or gave a name or kind to.
 * - `curated_name_links`, `curated_host_links`, `curated_cohost_links`: who an
 *   evidence key (a normalized name and address), a host or a co-host is.
 * - `curated_ignored_names`: names that name nobody.
 * - `curated_org_relations`: what a person or organization is to an
 *   organization, such as a member of a company.
 * - `curated_mail_drops`: mailing addresses shared by unrelated people and
 *   organizations.
 * - `curated_former_ids`: ids no longer used, and what took their place.
 * - `curated_name_load_runs`: one row per load.
 *
 * Derived, so that reading the published file needs no regexes:
 *
 * - `derived_name_keys`, `derived_address_keys`: the evidence key of every
 *   raw name and address the name views read (`nameViews.ts`). `connect`
 *   adds the ones missing; the views compute any still missing themselves,
 *   so a stale cache is slower, never wrong.
 *
 * Facebook housing posts, from the private export bundles described in
 * `packages/facebook-export`, cleaned and stripped of personal information
 * by the Facebook import. Each import replaces these tables whole, rebuilt
 * from every bundle in the private archive:
 *
 * - `facebook_post_occurrences`: one row per post occurrence (a post as seen in one
 *   group or Marketplace search), with hashes in place of the text and
 *   without the author.
 * - `facebook_offers`: what each post offers or asks for, as the parser read
 *   it, with the parser's confidence per field.
 * - `facebook_offer_prices`: every dollar amount in an offer, with its role.
 * - `facebook_offer_excerpts`: the short stretch of post text each value was
 *   read from, as evidence, with long digit runs masked.
 * - `facebook_post_classifications`: the parser's probability for each
 *   answer to each classification question.
 * - `facebook_groups`, `facebook_fetch_windows`: which groups and searches
 *   were read, over what dates, and how completely.
 * - `facebook_import_runs`: one row per Facebook import.
 *
 * Column order is the physical order: `appendRows` writes values in the
 * order the columns are declared here, and `connect` rejects a database
 * whose tables differ. Add a column at the end of its table.
 */

import {
  boolean,
  doublePrecision,
  integer,
  pgTable,
  primaryKey,
  varchar,
} from 'drizzle-orm/pg-core';

import { BUILDING_TYPES, LISTING_TYPES, STAY_LENGTHS } from '@anchorage-housing/utils/airbnbValues';

import { blob, day, id, naiveTimestamp, structList, varcharList } from './columnTypes.ts';

// --------------------------------------------------------------------------
// Airbnb

export interface AirbnbCohost {
  host_profile_id: bigint;
  /** A first name or a business name. */
  name: string | null;
}

const cohosts = (name: string) =>
  structList<AirbnbCohost>(name, 'STRUCT(host_profile_id BIGINT, name VARCHAR)[]');

export const airbnbListingObservations = pgTable(
  'airbnb_listing_observations',
  {
    listingId: id('listing_id').notNull(),
    scrapeDate: day('scrape_date').notNull(),

    // From the search response; present for every observed listing.
    name: varchar('name'),
    locationLat: doublePrecision('location_lat'),
    locationLng: doublePrecision('location_lng'),
    url: varchar('url'),
    badges: varcharList('badges'),

    // These change most days, so they are not part of the version key.
    ratingValue: doublePrecision('rating_value'),
    // From search. NULL on rows from after search stopped giving it.
    reviewCount: integer('review_count'),
    // The nightly rate of the stay search priced, else its total; and that
    // stay's nights, usually 5 when the search has no dates.
    priceHintPerNight: doublePrecision('price_hint_per_night'),
    priceNights: integer('price_nights'),

    // From the listing's own page, a separate request. `page_fetch_ok`
    // distinguishes "read the page, no registration id" from "page not read";
    // the columns below it are NULL when it is false.
    pageFetchOk: boolean('page_fetch_ok').notNull(),
    locationIsExact: boolean('location_is_exact'),
    locationExactAddress: varchar('location_exact_address'),
    locationSubtitle: varchar('location_subtitle'),
    locationVerified: boolean('location_verified'),
    registrationId: varchar('registration_id'),
    // The primary host's Airbnb user id (airbnb.com/users/show/<host_id>).
    hostId: id('host_id'),
    // LISTING_TYPES: airbnb-dlp's `roomType`.
    listingType: varchar('listing_type', { enum: LISTING_TYPES }),
    guestCapacity: integer('guest_capacity'),
    // Airbnb's bedCount; a bunk bed counts as 2.
    beds: integer('beds'),
    // Overview lines, verbatim: '2 bedrooms', 'Studio'; '1.5 baths',
    // 'Shared bathroom'.
    bedrooms: varchar('bedrooms'),
    bathrooms: varchar('bathrooms'),

    // The price of one bookable stay: quote_total for quote_nights nights
    // from quote_check_in, and quote_breakdown its price-detail lines, which
    // show discounts and fees. All four are NULL when the calendar had no
    // bookable stay or the quote failed; the total and breakdown alone are
    // NULL when Airbnb would not quote the stay. quote_total is the sum of
    // the breakdown's items, in dollars and cents: for a month, not the stay,
    // when Airbnb prices a long stay by the month ("Average monthly price").
    // The oldest rows hold the displayed total, rounded to the dollar.
    quoteCheckIn: day('quote_check_in'),
    quoteNights: integer('quote_nights'),
    quoteTotal: doublePrecision('quote_total'),
    quoteBreakdown: varcharList('quote_breakdown'),

    // From the listing page, and part of its version key: BUILDING_TYPES,
    // Airbnb's propertyType. NULL on rows from before it was read.
    buildingType: varchar('building_type', { enum: BUILDING_TYPES }),

    // From the listing page: the host's "Registration Details" text,
    // verbatim ('STR20260309', 'Exempt'); `registration_id` is parsed from
    // it. '' when the page shows none; NULL when the page was not read, and
    // on rows from before it was stored.
    registrationText: varchar('registration_text'),

    // From the listing page. The primary host's profile id
    // (airbnb.com/users/profile/<host_profile_id>), another number for the
    // person `host_id` names: the only id Airbnb gives for co-hosts, so it is
    // what matches one listing's co-host to another's host.
    hostProfileId: id('host_profile_id'),
    // In Airbnb's order; [] when the listing has none. NULL when the page was
    // not read, and on rows from before co-hosts were stored.
    cohosts: cohosts('cohosts'),
  },
  (t) => [primaryKey({ columns: [t.listingId, t.scrapeDate] })],
);

export const airbnbCalendarStatus = pgTable('airbnb_calendar_status', {
  listingId: id('listing_id').notNull(),
  nightDate: day('night_date').notNull(),
  available: boolean('available').notNull(),
  minNights: integer('min_nights'),
  statusHash: varchar('status_hash').notNull(),
  validFrom: day('valid_from').notNull(),
  validTo: day('valid_to'),
  isCurrent: boolean('is_current').notNull(),
});

/**
 * The first URL is the cover photo. A new row means the listing's photos or
 * its cover photo changed; the rest of the order is as first stored. A set is
 * current from valid_from until the listing's next row.
 */
export const airbnbListingPhotos = pgTable(
  'airbnb_listing_photos',
  {
    listingId: id('listing_id').notNull(),
    validFrom: day('valid_from').notNull(),
    photoUrls: varcharList('photo_urls').notNull(),
  },
  (t) => [primaryKey({ columns: [t.listingId, t.validFrom] })],
);

/** Pass counts are NULL on a failed run, which wrote nothing else. */
export const airbnbScrapeRuns = pgTable('airbnb_scrape_runs', {
  scrapeDate: day('scrape_date').notNull(),
  runStartedAt: naiveTimestamp('run_started_at').notNull(),
  runFinishedAt: naiveTimestamp('run_finished_at'),
  listingsSeen: integer('listings_seen'),
  listingsNew: integer('listings_new'),
  listingsChanged: integer('listings_changed'),
  listingsRetired: integer('listings_retired'),
  calendarFetchAttempted: integer('calendar_fetch_attempted'),
  calendarFetchFailed: integer('calendar_fetch_failed'),
  calendarNightsChanged: integer('calendar_nights_changed'),
  pageFetchAttempted: integer('page_fetch_attempted'),
  pageFetchFailed: integer('page_fetch_failed'),
  errorSummary: varchar('error_summary'),
  // After error_summary, matching the published database's column order.
  firstReviewFetchAttempted: integer('first_review_fetch_attempted'),
  firstReviewFetchFailed: integer('first_review_fetch_failed'),
  quoteFetchAttempted: integer('quote_fetch_attempted'),
  quoteFetchFailed: integer('quote_fetch_failed'),
  // Distinct hosts of a listing observed this run, and how many of them
  // had no host card read.
  hostProfileAttempted: integer('host_profile_attempted'),
  hostProfileFailed: integer('host_profile_failed'),
  // Listings whose newest reviews were requested, apart from those the
  // first-review counts cover.
  reviewFetchAttempted: integer('review_fetch_attempted'),
  reviewFetchFailed: integer('review_fetch_failed'),
});

/**
 * A row means the listing's reviews were read; a missing row means they have
 * not been yet. Failed fetches write no row and are retried next run. Stores
 * the date only: no review text or reviewer.
 */
export const airbnbListingFirstReviews = pgTable('airbnb_listing_first_reviews', {
  listingId: id('listing_id').primaryKey(),
  // UTC date of the listing's oldest review; NULL if it had no reviews.
  firstReviewDate: day('first_review_date'),
  // The scrape date of the run that read the reviews.
  resolvedDate: day('resolved_date').notNull(),
});

/**
 * A listing's reviews are complete back to its oldest one stored, which need
 * not be its first. A review Airbnb later removes stays.
 */
export const airbnbReviews = pgTable('airbnb_reviews', {
  reviewId: id('review_id').primaryKey(),
  listingId: id('listing_id').notNull(),
  // When the guest posted it, in UTC.
  createdAt: naiveTimestamp('created_at').notNull(),
  // Airbnb's label for the stay. NULL when it labels the kind of trip instead, or nothing.
  stayLength: varchar('stay_length', { enum: STAY_LENGTHS }),
});

/** A failed read writes no row. */
export const airbnbReviewReads = pgTable(
  'airbnb_review_reads',
  {
    listingId: id('listing_id').notNull(),
    scrapeDate: day('scrape_date').notNull(),
    // Airbnb's count of all the listing's reviews, however many were read.
    reviewCount: integer('review_count').notNull(),
  },
  (t) => [primaryKey({ columns: [t.listingId, t.scrapeDate] })],
);

/**
 * A host gets a row on every day one of their listings was observed,
 * including a day that listing's page failed, when the owner is known only
 * from the carried-forward host_id. `profile_read_ok` says whether any of the
 * host's listing pages yielded their card that day; the columns below it are
 * NULL when it is false.
 */
export const airbnbHostObservations = pgTable(
  'airbnb_host_observations',
  {
    hostId: id('host_id').notNull(),
    scrapeDate: day('scrape_date').notNull(),
    profileReadOk: boolean('profile_read_ok').notNull(),
    // A first name or a business name. Airbnb shows no surnames.
    name: varchar('name'),
    // The bio as the host wrote it. NULL on a read row means none.
    about: varchar('about'),
    // Airbnb's `timeAsHost` as of scrape_date. Airbnb publishes no start
    // date; `host_activity` derives one.
    timeAsHostYears: integer('time_as_host_years'),
    timeAsHostMonths: integer('time_as_host_months'),
  },
  (t) => [primaryKey({ columns: [t.hostId, t.scrapeDate] })],
);

// --------------------------------------------------------------------------
// Municipal STR registry

export const muniStrRegistrationObservations = pgTable(
  'muni_str_registration_observations',
  {
    // 'STR20260309'; Airbnb listings show it as registration_id.
    registrationId: varchar('registration_id').notNull(),
    scrapeDate: day('scrape_date').notNull(),
    // 'LC260500349', the license's own id. The license page labels it
    // "Licensee Number" and the layer calls it ApplicationNumber, but it
    // identifies the license, not the licensee: a business holding four
    // licenses has four. One per registration, like cityview_license_id.
    licenseId: varchar('license_id'),
    submittedDate: day('submitted_date'),
    issuedDate: day('issued_date'),
    expiresDate: day('expires_date'),
    // The address on the license. When the license is tied to a Muni property
    // record, this is that record's address in the Muni's parcel-address
    // style ('7730 MAYFAIR DR, Unit:APT 1, ANCHORAGE, AK 99502', or just
    // '311 MELODY PL' when the record has no city); otherwise it is the text
    // the registrant typed ('525 w 3rd Ave #501, anchorage AK 99501'). See
    // muni_license_page_reads.locations for which.
    registeredAddress: varchar('registered_address'),
    // The string 'None' when the registrant gave no business name.
    businessName: varchar('business_name'),
    status: varchar('status'),
    // The CityView license page; the licenseId in its URL is
    // cityview_license_id, which keys muni_license_page_reads.
    statusUrl: varchar('status_url'),
    // The council containing the geocoded coordinate; NULL exactly when geocoding
    // found no match.
    communityCouncil: varchar('community_council'),
    // 'Residential' or 'Commercial'. Can be NULL even when the license names
    // a parcel and the address geocoded (7821 MAYFAIR DR, Unit:APT C).
    parcelType: varchar('parcel_type'),
    // The Muni geocoder's (MOA_Multirole_Locator) reading of
    // registered_address, in its own style: '7821 Mayfair Dr, Apartment C,
    // Anchorage, Alaska, 99502'.
    // It rewrites typed text too ('#501' becomes 'Apartment 501', 'ROOM 4' is
    // dropped). An address with no city or zip gets
    // 'Incomplete address provided. No Match.' and a placeholder coordinate.
    geocodedAddress: varchar('geocoded_address'),
    // The geocoded coordinate, not a position the registrant gave.
    geocodedLat: doublePrecision('geocoded_lat'),
    geocodedLng: doublePrecision('geocoded_lng'),
    // The layer's PUBDATE, naive UTC.
    publishedAt: naiveTimestamp('published_at'),
  },
  (t) => [primaryKey({ columns: [t.registrationId, t.scrapeDate] })],
);

export interface LicenseLocation {
  label: string | null;
  value: string | null;
  link: string | null;
}

export interface LicenseIssuance {
  type: string | null;
  issued_date: string | null;
  expires_date: string | null;
  status: string | null;
  number: string | null;
}

export interface LicenseSubmittal {
  name: string | null;
  type: string | null;
  date: string | null;
  status: string | null;
}

export const licenseLocations = (name: string) =>
  structList<LicenseLocation>(name, 'STRUCT(label VARCHAR, value VARCHAR, link VARCHAR)[]');

export const licenseIssuances = (name: string) =>
  structList<LicenseIssuance>(
    name,
    'STRUCT(type VARCHAR, issued_date DATE, expires_date DATE, status VARCHAR, number VARCHAR)[]',
  );

export const licenseSubmittals = (name: string) =>
  structList<LicenseSubmittal>(name, 'STRUCT(name VARCHAR, type VARCHAR, date DATE, status VARCHAR)[]');

/** A failed read writes no row. Text is as the page shows it. */
export const muniLicensePageReads = pgTable(
  'muni_license_page_reads',
  {
    cityviewLicenseId: integer('cityview_license_id').notNull(),
    scrapeDate: day('scrape_date').notNull(),
    licenseId: varchar('license_id').notNull(),
    businessName: varchar('business_name'),
    // 'Short-Term Rentals'.
    licenseType: varchar('license_type'),
    status: varchar('status'),
    // The licensee's own description of the business.
    description: varchar('description'),
    // In page order. A value with a link is from the Muni's property records,
    // and the link is the portal's property search for it: label 'Property'
    // holds a parcel id, 'Address' the record's address. A value without a
    // link is text the registrant typed that matched no record, and usually
    // has no label. The label can be the portal's own lookup error
    // (license 13966).
    locations: licenseLocations('locations').notNull(),
    issuances: licenseIssuances('issuances').notNull(),
    // In page order; an empty list when the page says there are none. NULL on
    // the reads made by the registry run, which did not store them.
    submittals: licenseSubmittals('submittals'),
  },
  (t) => [primaryKey({ columns: [t.cityviewLicenseId, t.scrapeDate] })],
);

/**
 * A read of a hidden license id: the portal's "Invalid License" page, which
 * shows nothing about the license. A failed read writes no row.
 */
export const muniLicenseHiddenReads = pgTable(
  'muni_license_hidden_reads',
  {
    cityviewLicenseId: integer('cityview_license_id').notNull(),
    scrapeDate: day('scrape_date').notNull(),
  },
  (t) => [primaryKey({ columns: [t.cityviewLicenseId, t.scrapeDate] })],
);

/** Counts are NULL on a failed scrape, which wrote nothing else. */
export const muniLicenseScrapeRuns = pgTable('muni_license_scrape_runs', {
  scrapeDate: day('scrape_date').notNull(),
  runStartedAt: naiveTimestamp('run_started_at').notNull(),
  runFinishedAt: naiveTimestamp('run_finished_at'),
  // The highest id on the License Locator's first page: the newest visible license.
  newestCityviewLicenseId: integer('newest_cityview_license_id'),
  // Ids whose page the scrape tried to read; the next three add up to it.
  pagesAttempted: integer('pages_attempted'),
  // Visible pages read, stored in muni_license_page_reads.
  pagesRead: integer('pages_read'),
  // Hidden license ids read, stored in muni_license_hidden_reads.
  hiddenRead: integer('hidden_read'),
  pagesFailed: integer('pages_failed'),
  // Visible pages of licenses with no visible read before this scrape date.
  licensesNew: integer('licenses_new'),
  // Visible pages whose page or issuance statuses differ from the license's
  // previous visible read.
  licensesStatusChanged: integer('licenses_status_changed'),
  errorSummary: varchar('error_summary'),
});

/** Counts are NULL on a failed run, which wrote nothing else. Not written. */
export const muniStrRegistryRuns = pgTable('muni_str_registry_runs', {
  scrapeDate: day('scrape_date').notNull(),
  runStartedAt: naiveTimestamp('run_started_at').notNull(),
  runFinishedAt: naiveTimestamp('run_finished_at'),
  // The registration layer's editingInfo.dataLastEditDate, naive UTC.
  layerDataEditedAt: naiveTimestamp('layer_data_edited_at'),
  registrationsSeen: integer('registrations_seen'),
  registrationsNew: integer('registrations_new'),
  // In the previous run's layer but not this one's.
  registrationsLapsed: integer('registrations_lapsed'),
  licensePageAttempted: integer('license_page_attempted'),
  licensePageFailed: integer('license_page_failed'),
  errorSummary: varchar('error_summary'),
});

// --------------------------------------------------------------------------
// Muni GIS

/**
 * One row per address sent to the Muni's geocoder (`MOA_Multirole_Locator`):
 * a license page's address, or the address of a Facebook offer to rent or
 * sell a dwelling in the Muni. A row with no match is kept, so the address
 * is not asked about again until the license scrape's retry interval
 * passes; the next answer replaces the row. A failed request writes no row.
 */
export const muniAddressGeocodes = pgTable('muni_address_geocodes', {
  // Verbatim from the license page, so it joins to licenses.address, or
  // from the post, so it joins to facebook_offers.address. A Facebook
  // address is sent with ', Anchorage, AK' added.
  address: varchar('address').primaryKey(),
  // The scrape date of the license scrape, or the import date of the
  // Facebook import, that asked.
  geocodedDate: day('geocoded_date').notNull(),
  // The geocoder's address for the match, in its own style:
  // '525 W 3rd Ave, #501, Anchorage, AK, 99501'. NULL when it found no
  // candidate that places the address itself.
  matchedAddress: varchar('matched_address'),
  // The match's coordinate; NULL with matched_address.
  lat: doublePrecision('lat'),
  lng: doublePrecision('lng'),
  // The council containing the coordinate when it was geocoded; NULL with
  // matched_address, or when no council contains it.
  communityCouncil: varchar('community_council'),
  // The geocoder's best candidate, kept when it is not a match: score 90 to
  // 100, and its Addr_type ('PointAddress', 'Subaddress', or 'StreetName' for
  // the street alone). NULL when it had no candidate.
  score: doublePrecision('score'),
  matchType: varchar('match_type'),
});

// --------------------------------------------------------------------------
// anchorage-property

/**
 * One row per parcel: anchorage-property's `parcels_current` as of the last
 * parcel scrape, which deletes every row and inserts the snapshot. Values
 * are as anchorage-property publishes them.
 */
export const propertyParcels = pgTable('property_parcels', {
  // The Muni's 11-digit Parcel_ID, '07606227000': the parcel id a license
  // page's Property location holds.
  parcelId: varchar('parcel_id').primaryKey(),
  // The parcel record's site address: '257 ECHO RIDGE DR'.
  parcelAddress: varchar('parcel_address'),
  // The appraisal grouping, upper case: 'RESIDENTIAL', 'CONDO', 'VACANT
  // LAND', 'COMMERCIAL', 'APARTMENT', ... Not the archived registration
  // layer's 'Residential'/'Commercial'.
  // anchorage-property calls it property_type.
  parcelType: varchar('parcel_type'),
  totalLivingUnits: integer('total_living_units'),
  // Finer than parcel_type: 'Residential 1 Family', 'Condo (Fee simple)'.
  landUse: varchar('land_use'),
  // The zoning district code: 'R1', 'R2M', 'GR2'.
  zoningDistrict: varchar('zoning_district'),
  // The centroid of the parcel's polygon, EPSG:4326.
  centroidLat: doublePrecision('centroid_lat'),
  centroidLon: doublePrecision('centroid_lon'),
  // When anchorage-property last saw the parcel change, naive UTC.
  validFrom: naiveTimestamp('valid_from'),
  // The scrape_date of the parcel scrape that wrote the row.
  scrapeDate: day('scrape_date').notNull(),
  // The owner of record and their mailing address, as the Muni publishes
  // them: 'SMITH JOHN & JANE', '1234 MAIN ST', 'ANCHORAGE', 'AK', '99501'.
  // The mailing address is where tax notices go, not necessarily where the
  // owner lives.
  ownerName: varchar('owner_name'),
  ownerAddress: varchar('owner_address'),
  ownerCity: varchar('owner_city'),
  ownerState: varchar('owner_state'),
  ownerZip: varchar('owner_zip'),
  // Every exemption on the parcel, comma-separated: 'OWNERS PRIMARY
  // RESIDENCE, SENIOR CITIZEN'. Empty or NULL when there is none.
  exemptionTypesAll: varchar('exemption_types_all'),
  appraisedTotalValue: doublePrecision('appraised_total_value'),
  // The community council whose polygon holds the centroid, set by the
  // parcel scrape; NULL where no council's polygon does.
  communityCouncil: varchar('community_council'),
  // The parcel's outline as WKB, a POLYGON or MULTIPOLYGON in EPSG:4326.
  // Every condo unit in a building has the building lot's outline.
  geomWkb: blob('geom_wkb'),
  // A condo's unit as the Muni labels it: '201', 'A-01', '4 BLDG A'. NULL off condos.
  condoUnitNumber: varchar('condo_unit_number'),
  // The two parts of appraised_total_value. A condo unit's land is often 0.
  appraisedLandValue: doublePrecision('appraised_land_value'),
  appraisedBuildingValue: doublePrecision('appraised_building_value'),
  // When the parcel's oldest building was built; NULL without a building.
  yearBuilt: integer('year_built'),
  // The year of the appraisal, and so of the tax bill, that the values are for.
  appraisalYear: integer('appraisal_year'),
  // Square feet. NULL for a condo unit, whose lot is the whole building's.
  lotSize: doublePrecision('lot_size'),
  // The Muni's tax district, which sets the levies the parcel pays: '4' is Girdwood.
  taxDistrict: varchar('tax_district'),
  // appraised_total_value less every exemption. Can be below 0. NULL for a parcel with no appraisal.
  taxableValue: doublePrecision('taxable_value'),
  // The dollars taken off for the owner's primary residence, and for a senior,
  // a veteran with a disability, or the widow(er) of one or of a service member.
  homeownerExemption: doublePrecision('homeowner_exemption'),
  personalExemption: doublePrecision('personal_exemption'),
  // The date of the newest deed: when it last changed hands, or was moved into a trust or company.
  deedDate: day('deed_date'),
  // Appraised values one and two years before appraisal_year. 0 where the
  // parcel was new, or belonged to an institution that was exempt.
  landValuePrevious: doublePrecision('land_value_previous'),
  buildingValuePrevious: doublePrecision('building_value_previous'),
  totalValuePrevious: doublePrecision('total_value_previous'),
  landValuePrevious2: doublePrecision('land_value_previous_2'),
  buildingValuePrevious2: doublePrecision('building_value_previous_2'),
  totalValuePrevious2: doublePrecision('total_value_previous_2'),
});

/** Counts are NULL on a failed scrape, which left property_parcels as it was. */
export const propertyParcelScrapeRuns = pgTable('property_parcel_scrape_runs', {
  scrapeDate: day('scrape_date').notNull(),
  runStartedAt: naiveTimestamp('run_started_at').notNull(),
  runFinishedAt: naiveTimestamp('run_finished_at'),
  // Rows written to property_parcels.
  parcelsWritten: integer('parcels_written'),
  // The run_id of anchorage-property's newest successful ingest run in the
  // source, '2026-11-13-d1a8fba8': which day's parcels were copied.
  sourceIngestRun: varchar('source_ingest_run'),
  errorSummary: varchar('error_summary'),
});

// --------------------------------------------------------------------------
// State of Alaska Division of Corporations, Business and Professional Licensing

/**
 * One row per active state business license, from the Division's
 * `BusinessLicenseDownload` CSV, as of the last scrape, which replaces every
 * row. The file lists active licenses only, wherever the business is.
 * Text is as published, trimmed, blanks as NULL.
 */
export const stateBusinessLicenses = pgTable('state_business_licenses', {
  // The state business license number: '2189444'.
  licenseNumber: varchar('license_number').primaryKey(),
  // The licensee: a person ('Holly Buller'), several people separated by
  // ';' ('Christina  Hardman; Jerry Hardman;'), or a company ('TRIPLE D,
  // LLC'). The file calls it Owners. A company's name usually matches
  // `state_entities.legal_name`; the file gives no entity number.
  owners: varchar('owners'),
  // The name the business operates under: 'Chugach Properties'.
  businessName: varchar('business_name'),
  status: varchar('status'),
  issueDate: day('issue_date'),
  renewDate: day('renew_date'),
  expireDate: day('expire_date'),
  hasTelemedicine: boolean('has_telemedicine'),
  physicalLine1: varchar('physical_line1'),
  physicalLine2: varchar('physical_line2'),
  physicalCity: varchar('physical_city'),
  physicalState: varchar('physical_state'),
  // '99501' or '99501-1234'.
  physicalZip: varchar('physical_zip'),
  physicalCountry: varchar('physical_country'),
  mailingLine1: varchar('mailing_line1'),
  mailingLine2: varchar('mailing_line2'),
  mailingCity: varchar('mailing_city'),
  mailingState: varchar('mailing_state'),
  mailingZip: varchar('mailing_zip'),
  mailingCountry: varchar('mailing_country'),
  // The scrape_date of the scrape that wrote the row.
  scrapeDate: day('scrape_date').notNull(),
});

const stateEntitiesColumns = {
  // The Division's entity number: '10029243', '50D', '237PD'.
  entityNumber: varchar('entity_number').primaryKey(),
  // 'Limited Liability Company', 'Business Corporation', ...
  entityType: varchar('entity_type'),
  legalName: varchar('legal_name'),
  assumedName: varchar('assumed_name'),
  // 'Good Standing', 'Non-Compliant' or 'Active Name'.
  status: varchar('status'),
  akFormedDate: day('ak_formed_date'),
  // NULL when the entity is perpetual (`is_perpetual`).
  durationExpirationDate: day('duration_expiration_date'),
  isPerpetual: boolean('is_perpetual'),
  // Where the entity was formed, spelled out: 'ALASKA', 'DELAWARE'.
  homeState: varchar('home_state'),
  homeCountry: varchar('home_country'),
  nextBiennialReportDueDate: day('next_biennial_report_due_date'),
  // The registered agent's name; `state_entity_officials` has it split.
  registeredAgent: varchar('registered_agent'),
  mailingLine1: varchar('mailing_line1'),
  mailingLine2: varchar('mailing_line2'),
  mailingCity: varchar('mailing_city'),
  mailingState: varchar('mailing_state'),
  mailingZip: varchar('mailing_zip'),
  mailingCountry: varchar('mailing_country'),
  physicalLine1: varchar('physical_line1'),
  physicalLine2: varchar('physical_line2'),
  physicalCity: varchar('physical_city'),
  physicalState: varchar('physical_state'),
  physicalZip: varchar('physical_zip'),
  physicalCountry: varchar('physical_country'),
  agentMailingLine1: varchar('agent_mailing_line1'),
  agentMailingLine2: varchar('agent_mailing_line2'),
  agentMailingCity: varchar('agent_mailing_city'),
  agentMailingState: varchar('agent_mailing_state'),
  agentMailingZip: varchar('agent_mailing_zip'),
  agentMailingCountry: varchar('agent_mailing_country'),
  agentPhysicalLine1: varchar('agent_physical_line1'),
  agentPhysicalLine2: varchar('agent_physical_line2'),
  agentPhysicalCity: varchar('agent_physical_city'),
  agentPhysicalState: varchar('agent_physical_state'),
  agentPhysicalZip: varchar('agent_physical_zip'),
  agentPhysicalCountry: varchar('agent_physical_country'),
  scrapeDate: day('scrape_date').notNull(),
};

/**
 * One row per entity registered with the Division (corporations, LLCs,
 * partnerships, nonprofits, business name registrations), from its
 * `CorporationsDownload` CSV, as of the last scrape, which replaces every
 * row. The file lists entities in good standing, non-compliant ones and
 * active name registrations; not dissolved ones.
 */
export const stateEntities = pgTable('state_entities', stateEntitiesColumns);

/** The last row of each entity that has left the Division's file, `scrape_date` being when it was last there. One that comes back leaves this table. */
export const formerStateEntities = pgTable('former_state_entities', stateEntitiesColumns);

const stateEntityOfficialsColumns = {
  // The entity the official serves; usually in `state_entities`. Officials
  // of a trademark or service mark have a parent that is not.
  parentEntityNumber: varchar('parent_entity_number'),
  parentEntityName: varchar('parent_entity_name'),
  // `state_entities.entity_type`, or 'Trademark', 'Service Mark', ...
  parentEntityType: varchar('parent_entity_type'),
  // The official's own entity number, for some officials that are
  // themselves registered entities; not all have it.
  officialEntityNumber: varchar('official_entity_number'),
  // A person's last name, or an entity's whole name.
  officialLastOrEntityName: varchar('official_last_or_entity_name'),
  officialFirstName: varchar('official_first_name'),
  // 'Member', 'Manager', 'President', 'Registered Agent', ...
  officialTitle: varchar('official_title'),
  scrapeDate: day('scrape_date').notNull(),
};

/**
 * One row per official of an entity: its members, managers, officers,
 * directors, partners and shareholders from the Division's
 * `OfficialsDownload` CSV, and its registered agents from
 * `AgentsDownload`, as of the last scrape, which replaces every row. No
 * key: the files repeat a few rows exactly, and a person holding several
 * titles has a row for each.
 */
export const stateEntityOfficials = pgTable('state_entity_officials', stateEntityOfficialsColumns);

/** The last officials of each entity in `former_state_entities`. */
export const formerStateEntityOfficials = pgTable('former_state_entity_officials', stateEntityOfficialsColumns);

/**
 * Counts are NULL on a failed scrape, which left the state_ tables as they
 * were. The downloads carry no date of their own, so
 * `newest_license_issue_date` stands for how current they are.
 */
export const stateScrapeRuns = pgTable('state_scrape_runs', {
  scrapeDate: day('scrape_date').notNull(),
  runStartedAt: naiveTimestamp('run_started_at').notNull(),
  runFinishedAt: naiveTimestamp('run_finished_at'),
  licensesWritten: integer('licenses_written'),
  entitiesWritten: integer('entities_written'),
  officialsWritten: integer('officials_written'),
  // The latest issue_date in the license download; NULL when it was not read.
  newestLicenseIssueDate: day('newest_license_issue_date'),
  errorSummary: varchar('error_summary'),
});

// --------------------------------------------------------------------------
// Development Services' permit activity reports

/**
 * One row per detailed report file read and stored. A report is read once:
 * the Muni uploading it again changes its URL's `?t=`, and the new file is
 * read as a new report.
 */
export const muniPermitReports = pgTable('muni_permit_reports', {
  // As the reports page links it, with its `?t=`.
  reportUrl: varchar('report_url').primaryKey(),
  scrapeDate: day('scrape_date').notNull(),
  // The report's `Issued:` range, '2026-11-01' to '2026-11-30': the month
  // its permits were processed, not issued.
  periodStart: day('period_start').notNull(),
  periodEnd: day('period_end').notNull(),
  // The report's own `Total Records:` and `Total Value:`.
  totalRecords: integer('total_records').notNull(),
  totalValuation: doublePrecision('total_valuation').notNull(),
});

/**
 * One row per line of a month's newest stored report: every building permit
 * processed that month. Text is as the report prints it; a value wrapped onto
 * a second line is joined with a space.
 */
export const muniPermits = pgTable(
  'muni_permits',
  {
    // The month: the report's period_start.
    periodStart: day('period_start').notNull(),
    // The line's position in the report, from 1. Four months list a permit
    // twice, on identical lines.
    line: integer('line').notNull(),
    // 'R26-3089', 'C26-2026', 'RETROE201528'.
    permitId: varchar('permit_id').notNull(),
    // The section heading the line is under: 'Commercial', 'Residential' or 'Other'.
    application: varchar('application').notNull(),
    // 'BldgNew', 'BldgAlter', 'BldgAdd', 'Reroof', 'Demolition', 'ChangeUse', 'Fire'.
    workType: varchar('work_type'),
    // The report's "Issued To": a contractor ('SPINELL HOMES INC *R'28'),
    // the owner, or "TBA '28".
    issuedTo: varchar('issued_to'),
    // House number and street, no suffix: '5967 TAKOTNA', 'E 4070 67TH'.
    address: varchar('address'),
    // The Muni's 11-digit Parcel_ID, as in property_parcels.
    parcelId: varchar('parcel_id'),
    // The Units column as printed: dwellings on most new buildings; blank
    // on every Commercial line, apartment buildings included, from December
    // 2022; square footage on a few; negative on some demolitions.
    units: integer('units'),
    legal: varchar('legal'),
    // Dollars, as declared on the application.
    valuation: doublePrecision('valuation'),
    reportUrl: varchar('report_url').notNull(),
  },
  (t) => [primaryKey({ columns: [t.periodStart, t.line] })],
);

/**
 * Counts are NULL on a scrape that stopped with an error, which wrote nothing
 * else. A report that fails is counted in reports_failed and the others are
 * stored.
 */
export const muniPermitScrapeRuns = pgTable('muni_permit_scrape_runs', {
  scrapeDate: day('scrape_date').notNull(),
  runStartedAt: naiveTimestamp('run_started_at').notNull(),
  runFinishedAt: naiveTimestamp('run_finished_at'),
  // Detailed reports the reports page links.
  reportsListed: integer('reports_listed'),
  // Reports read for the first time and stored in muni_permit_reports.
  reportsStored: integer('reports_stored'),
  // Reports that could not be downloaded or parsed, or failed a check.
  reportsFailed: integer('reports_failed'),
  // Rows written to muni_permits.
  permitsWritten: integer('permits_written'),
  errorSummary: varchar('error_summary'),
});

const stateVotersColumns = {
  // ASCENSION: the Division's voter number, one per voter: '1172993'.
  voterId: varchar('voter_id').primaryKey(),
  // UN: '*' or '?' on some voters; the file does not say what it marks.
  un: varchar('un'),
  // DP: house district and precinct, '23-825'.
  districtPrecinct: varchar('district_precinct'),
  lastName: varchar('last_name'),
  firstName: varchar('first_name'),
  middleName: varchar('middle_name'),
  suffixName: varchar('suffix_name'),
  // REG_DATE, ORG_REG_DATE, DIST_DATE: the latest registration, the first,
  // and when the voter was placed in the current district.
  registrationDate: day('registration_date'),
  originalRegistrationDate: day('original_registration_date'),
  districtDate: day('district_date'),
  // Where the voter lives, as registered: '10120  CHICKALOON ST'. 'PRIVATE'
  // for a voter whose residence address is confidential.
  residenceAddress: varchar('residence_address'),
  residenceCity: varchar('residence_city'),
  residenceZip: varchar('residence_zip'),
  mailingAddress1: varchar('mailing_address1'),
  mailingAddress2: varchar('mailing_address2'),
  mailingAddress3: varchar('mailing_address3'),
  mailingCity: varchar('mailing_city'),
  mailingState: varchar('mailing_state'),
  mailingZip: varchar('mailing_zip'),
  mailingCountry: varchar('mailing_country'),
  // The date the Division produced the list.
  listDate: day('list_date').notNull(),
};

/**
 * One row per registered voter in the State of Alaska's statewide voter
 * list, as the Division of Elections provides it (a CSV, on request, for a
 * fee), as of the last load, which replaces every row. Party, gender and voting
 * history are left out: nothing here needs them, and the database is public. Text is trimmed at both ends and '' is NULL; dates are the
 * file's MM/DD/YYYY as dates.
 */
export const stateVoters = pgTable('state_voters', stateVotersColumns);

/** The last row of each voter who has left the Division's list, `list_date` being the last list with them. One who comes back leaves this table. */
export const formerStateVoters = pgTable('former_state_voters', stateVotersColumns);

/** Counts are NULL on a failed load, which left state_voters as it was. */
export const stateVoterListLoads = pgTable('state_voter_list_loads', {
  scrapeDate: day('scrape_date').notNull(),
  runStartedAt: naiveTimestamp('run_started_at').notNull(),
  runFinishedAt: naiveTimestamp('run_finished_at'),
  // The file name loaded: 'voterlist20260408.csv'.
  sourceName: varchar('source_name').notNull(),
  listDate: day('list_date'),
  votersWritten: integer('voters_written'),
  errorSummary: varchar('error_summary'),
});

// --------------------------------------------------------------------------
// Facebook

/**
 * One row per post occurrence: a post as seen in one group or Marketplace
 * search. The same post shared to two groups is two occurrences, which
 * `text_key` links. The author, the post's text and its photos are
 * not published; see `packages/facebook-import/README.md`.
 */
export const facebookPostOccurrences = pgTable('facebook_post_occurrences', {
  // The export's id for this occurrence of the post.
  postOccurrenceId: varchar('post_occurrence_id').primaryKey(),
  // The facebook_fetch_windows row the occurrence is attributed to.
  fetchWindowId: varchar('fetch_window_id').notNull(),
  // 'group' or 'marketplace'.
  surface: varchar('surface').notNull(),
  groupId: varchar('group_id'),
  // The Marketplace search that returned the post: 'anchorage-rentals'.
  marketplaceQuery: varchar('marketplace_query'),
  // Facebook's own id for the post or Marketplace listing.
  facebookId: varchar('facebook_id').notNull(),
  url: varchar('url').notNull(),
  // 'text', 'share', 'photo', 'video' or 'link'; NULL when the export could
  // not tell.
  mediaType: varchar('media_type'),
  // Naive UTC. posted_at is NULL when the export could not resolve
  // Facebook's relative time ('3d').
  postedAt: naiveTimestamp('posted_at'),
  fetchedAt: naiveTimestamp('fetched_at').notNull(),
  // The first 16 hex digits of the SHA-256 of the text the parser read;
  // NULL for a post with no text. Equal keys mean identical text.
  textKey: varchar('text_key'),
  // The same hash of the text lowercased with digits, punctuation and
  // spaces removed, so a repost with a changed price or date still matches.
  normalizedTextKey: varchar('normalized_text_key'),
  textLength: integer('text_length'),
  // Where the text's body came from: 'api', 'browser' or 'ocr'.
  bodySource: varchar('body_source'),
  // The export's id for the recovery row whose text replaced what the fetch
  // returned; NULL when the text is the fetch's own.
  recoveredBy: varchar('recovered_by'),
  photoCount: integer('photo_count'),
  // The parser's probability that the post offers or seeks housing. NULL
  // for a post with no text, which is not parsed.
  housingProbability: doublePrecision('housing_probability'),
  // The parser that read the text, 'claude@1'.
  parser: varchar('parser'),
  // The export bundle the row came from.
  bundleId: varchar('bundle_id').notNull(),
});

/**
 * One row per offer the parser read in a post. Each value has the parser's
 * confidence beside it, 0 to 1, NULL when the parser gives none. Values are
 * the post's claims, unchecked.
 */
export const facebookOffers = pgTable(
  'facebook_offers',
  {
    postOccurrenceId: varchar('post_occurrence_id').notNull(),
    // 0 for a post's first offer.
    offerIndex: integer('offer_index').notNull(),
    // 'for_rent', 'room_for_rent', 'for_sale', 'wanted_to_rent' or
    // 'wanted_to_buy'.
    offerKind: varchar('offer_kind').notNull(),
    offerKindConfidence: doublePrecision('offer_kind_confidence'),
    // 'house', 'apartment', 'condo', 'townhouse', 'multiplex',
    // 'manufactured_home', 'cabin', 'land' or 'other'.
    buildingKind: varchar('building_kind'),
    buildingKindConfidence: doublePrecision('building_kind_confidence'),
    // 0 for a studio.
    bedrooms: doublePrecision('bedrooms'),
    bedroomsConfidence: doublePrecision('bedrooms_confidence'),
    bathrooms: doublePrecision('bathrooms'),
    bathroomsConfidence: doublePrecision('bathrooms_confidence'),
    sqft: doublePrecision('sqft'),
    sqftConfidence: doublePrecision('sqft_confidence'),
    // A street address as the post writes it. Published only for offers to
    // rent or sell a dwelling; NULL otherwise.
    address: varchar('address'),
    addressConfidence: doublePrecision('address_confidence'),
    // A town or neighborhood the post names, in the parser's spelling:
    // 'Eagle River', 'Midtown'.
    placeHint: varchar('place_hint'),
    furnished: boolean('furnished'),
    utilitiesIncluded: boolean('utilities_included'),
  },
  (t) => [primaryKey({ columns: [t.postOccurrenceId, t.offerIndex] })],
);

/** One row per dollar amount in an offer. */
export const facebookOfferPrices = pgTable(
  'facebook_offer_prices',
  {
    postOccurrenceId: varchar('post_occurrence_id').notNull(),
    offerIndex: integer('offer_index').notNull(),
    priceIndex: integer('price_index').notNull(),
    amount: doublePrecision('amount').notNull(),
    // 'rent', 'sale', 'deposit', or 'budget' for what a poster looking for
    // a place says they will pay.
    role: varchar('role').notNull(),
    // 'month', 'week' or 'night' for a rent or budget; NULL for a sale
    // price, a deposit, or a rent with no period stated.
    period: varchar('period'),
  },
  (t) => [primaryKey({ columns: [t.postOccurrenceId, t.offerIndex, t.priceIndex] })],
);

/**
 * The stretch of post text a value was read from: at most 40 characters,
 * with every run of 7 or more digits replaced by '#'. Evidence for checking
 * the parser, not a copy of the post.
 */
export const facebookOfferExcerpts = pgTable(
  'facebook_offer_excerpts',
  {
    postOccurrenceId: varchar('post_occurrence_id').notNull(),
    offerIndex: integer('offer_index').notNull(),
    // The facebook_offers column the excerpt supports ('bedrooms'), or
    // 'price_<price_index>' for a row of facebook_offer_prices.
    field: varchar('field').notNull(),
    excerpt: varchar('excerpt').notNull(),
  },
  (t) => [primaryKey({ columns: [t.postOccurrenceId, t.offerIndex, t.field] })],
);

/** The parser's probability for each option of each classification question about a post. */
export const facebookPostClassifications = pgTable(
  'facebook_post_classifications',
  {
    postOccurrenceId: varchar('post_occurrence_id').notNull(),
    // 'offer_kind'.
    question: varchar('question').notNull(),
    option: varchar('option').notNull(),
    probability: doublePrecision('probability').notNull(),
  },
  (t) => [primaryKey({ columns: [t.postOccurrenceId, t.question, t.option] })],
);

/** One row per Facebook group the exports read. */
export const facebookGroups = pgTable('facebook_groups', {
  groupId: varchar('group_id').primaryKey(),
  name: varchar('name'),
  url: varchar('url'),
  memberCount: integer('member_count'),
  // Where the group says it is, in the export's words: 'anchorage',
  // 'mat_su', 'alaska_statewide'.
  placeHint: varchar('place_hint'),
});

/**
 * One row per stretch of time a group or Marketplace search was read for,
 * so a count of posts can be divided by what was looked at.
 */
export const facebookFetchWindows = pgTable('facebook_fetch_windows', {
  // The export's id for the pass.
  fetchWindowId: varchar('fetch_window_id').primaryKey(),
  groupId: varchar('group_id'),
  marketplaceQuery: varchar('marketplace_query'),
  // The search term a group pass was limited to; NULL for an unfiltered pass.
  keyword: varchar('keyword'),
  windowStart: naiveTimestamp('window_start').notNull(),
  windowEnd: naiveTimestamp('window_end').notNull(),
  // Posts Facebook returned to the pass, and the occurrences in
  // facebook_post_occurrences attributed to it: those the export kept as possibly about
  // housing, each attributed to one pass.
  postsReturned: integer('posts_returned'),
  occurrencesKept: integer('occurrences_kept'),
  // Why reading stopped: 'complete', 'limit' (the scraper's own page or
  // result limit), 'rate_limited', 'error', or 'unknown' when the export
  // did not say.
  stopReason: varchar('stop_reason').notNull(),
  bundleId: varchar('bundle_id').notNull(),
});

/** Counts are NULL on a failed import, which left the facebook_ tables as they were. */
export const facebookImportRuns = pgTable('facebook_import_runs', {
  importDate: day('import_date').notNull(),
  runStartedAt: naiveTimestamp('run_started_at').notNull(),
  runFinishedAt: naiveTimestamp('run_finished_at'),
  // Bundles read, comma-separated in the order applied; a later bundle's
  // row wins for a post occurrence in two.
  bundleIds: varchar('bundle_ids'),
  parser: varchar('parser'),
  postOccurrencesWritten: integer('post_occurrences_written'),
  offersWritten: integer('offers_written'),
  // Distinct texts with a reading. texts_from_cache is NULL: every reading is a saved one.
  textsParsed: integer('texts_parsed'),
  textsFromCache: integer('texts_from_cache'),
  addressesGeocoded: integer('addresses_geocoded'),
  errorSummary: varchar('error_summary'),
});

// --------------------------------------------------------------------------
// HUD's Fair Market Rents

/**
 * HUD's Fair Market Rents for every borough and census area in Alaska: the
 * 40th-percentile gross rent (rent plus utilities) HUD sets each fiscal year
 * for each FMR area, by bedroom count. A borough in a metro FMR area carries
 * that area's rents. One row per (fiscal_year, county_fips, bedrooms).
 */
export const hudFairMarketRents = pgTable(
  'hud_fair_market_rents',
  {
    // HUD's fiscal year, which starts October 1 of the year before.
    fiscalYear: integer('fiscal_year').notNull(),
    // The borough or census area's county FIPS code: '02020' for the
    // Municipality of Anchorage.
    countyFips: varchar('county_fips').notNull(),
    // As HUD names it: 'Anchorage Municipality', 'Bethel Census Area'.
    countyName: varchar('county_name').notNull(),
    // HUD's code for the FMR area: 'METRO11260M11260' for a metro area, or
    // the county's HUD entity id ('0205099999') where the county is its own
    // FMR area.
    fmrAreaCode: varchar('fmr_area_code').notNull(),
    // 'Anchorage, AK HUD Metro FMR Area', 'Bethel Census Area, AK'.
    fmrAreaName: varchar('fmr_area_name').notNull(),
    // 0 for an efficiency, up to 4.
    bedrooms: integer('bedrooms').notNull(),
    // Whole dollars a month.
    fairMarketRent: integer('fair_market_rent').notNull(),
    scrapeDate: day('scrape_date').notNull(),
  },
  (t) => [primaryKey({ columns: [t.fiscalYear, t.countyFips, t.bedrooms] })],
);

/** Counts are NULL on a failed scrape, which left hud_fair_market_rents as it was. */
export const hudScrapeRuns = pgTable('hud_scrape_runs', {
  scrapeDate: day('scrape_date').notNull(),
  runStartedAt: naiveTimestamp('run_started_at').notNull(),
  runFinishedAt: naiveTimestamp('run_finished_at'),
  // The HUD User API dataset read: 'fmr/statedata/AK'.
  source: varchar('source').notNull(),
  rowsWritten: integer('rows_written'),
  errorSummary: varchar('error_summary'),
});

// --------------------------------------------------------------------------
// Curated: this repo's hand-maintained files under curated/names/

/** Who recorded a fact, when and why. */
const reviewColumns = {
  decidedOn: day('decided_on').notNull(),
  // A person's handle, or 'claude' for an agent.
  decidedBy: varchar('decided_by').notNull(),
  note: varchar('note'),
};

/**
 * `curated/names/people.csv`: people the voter list does not have; and of those
 * it does, how a reviewer knows which voter they are, and the name to show.
 */
export const curatedPeople = pgTable('curated_people', {
  // 'psnmanual<uuid>', or 'psnvoter<voter_id>'.
  personId: varchar('person_id').primaryKey(),
  // The name to show; NULL for the voter list's.
  name: varchar('name'),
  ...reviewColumns,
});

/** `curated/names/orgs.csv`: the same for organizations and the State's filings. */
export const curatedOrgs = pgTable('curated_orgs', {
  // 'orgmanual<uuid>', or 'orgstate<entity_number>'.
  orgId: varchar('org_id').primaryKey(),
  // ORG_KINDS; NULL for a filing's, which is a company.
  kind: varchar('kind'),
  name: varchar('name'),
  ...reviewColumns,
});

/** `curated/names/host_links.csv`: who an Airbnb host account is. */
export const curatedHostLinks = pgTable(
  'curated_host_links',
  {
    hostId: id('host_id').notNull(),
    linkedId: varchar('linked_id').notNull(),
    // VERDICTS.
    verdict: varchar('verdict').notNull(),
    ...reviewColumns,
  },
  (t) => [primaryKey({ columns: [t.hostId, t.linkedId] })],
);

/**
 * `curated/names/cohost_links.csv`: who an Airbnb co-host is, by the only id
 * Airbnb gives for one. It holds for their host account too, if they have one.
 */
export const curatedCohostLinks = pgTable(
  'curated_cohost_links',
  {
    hostProfileId: id('host_profile_id').notNull(),
    linkedId: varchar('linked_id').notNull(),
    // VERDICTS.
    verdict: varchar('verdict').notNull(),
    ...reviewColumns,
  },
  (t) => [primaryKey({ columns: [t.hostProfileId, t.linkedId] })],
);

/**
 * `curated/names/name_links.csv`: who a name in the sources is. Every mention
 * with that evidence key, in any source and from any later scrape, follows it.
 */
export const curatedNameLinks = pgTable(
  'curated_name_links',
  {
    // The evidence key: `name_key` and `address_key` of a mention. An empty
    // address_key matches the name at any address.
    nameKey: varchar('name_key').notNull(),
    addressKey: varchar('address_key').notNull(),
    linkedId: varchar('linked_id').notNull(),
    // VERDICTS.
    verdict: varchar('verdict').notNull(),
    // A raw name and address the key came from, so the file reads on its own
    // and can be re-keyed if the normalization changes.
    exampleName: varchar('example_name'),
    exampleAddress: varchar('example_address'),
    ...reviewColumns,
  },
  (t) => [primaryKey({ columns: [t.nameKey, t.addressKey, t.linkedId] })],
);

/** `curated/names/ignored_names.csv`: names that name nobody: 'Airbnb', 'None'. */
export const curatedIgnoredNames = pgTable('curated_ignored_names', {
  nameKey: varchar('name_key').primaryKey(),
  ...reviewColumns,
});

/** `curated/names/org_relations.csv`: what a person or organization is to an organization. */
export const curatedOrgRelations = pgTable(
  'curated_org_relations',
  {
    linkedId: varchar('linked_id').notNull(),
    // ORG_RELATIONS.
    relation: varchar('relation').notNull(),
    orgId: varchar('org_id').notNull(),
    // 'is' or 'is_not'.
    verdict: varchar('verdict').notNull(),
    ...reviewColumns,
  },
  (t) => [primaryKey({ columns: [t.linkedId, t.relation, t.orgId] })],
);

/**
 * `curated/names/mail_drops.csv`: address keys that unrelated people share, such
 * as a mailbox store. A shared one is not evidence that two names are one.
 */
export const curatedMailDrops = pgTable('curated_mail_drops', {
  addressKey: varchar('address_key').primaryKey(),
  decidedOn: day('decided_on').notNull(),
  decidedBy: varchar('decided_by').notNull(),
  note: varchar('note'),
});

/** `curated/names/former_ids.csv`: ids no longer used, and the one that took their place. */
export const curatedFormerIds = pgTable('curated_former_ids', {
  formerId: varchar('former_id').primaryKey(),
  linkedId: varchar('linked_id').notNull(),
});

/**
 * First names people go by, in capitals, one row each way: BENJAMIN has BEN, and
 * BEN has BENJAMIN. From the `nicknames-curated` package, written by each load of the files.
 */
export const nicknames = pgTable(
  'nicknames',
  { name: varchar('name').notNull(), nickname: varchar('nickname').notNull() },
  (t) => [primaryKey({ columns: [t.name, t.nickname] })],
);

/** One row per load of the files. */
export const curatedNameLoadRuns = pgTable('curated_name_load_runs', {
  loadedAt: naiveTimestamp('loaded_at').notNull(),
  // The git commit the files were read at; NULL outside a checkout.
  gitCommit: varchar('git_commit'),
  // How many rows the files have together.
  facts: integer('facts').notNull(),
});

// --------------------------------------------------------------------------
// Derived: caches of the name views' keys, and the links made by rule

/** `nameKeySql` of each raw name a mention is made from. */
export const derivedNameKeys = pgTable('derived_name_keys', {
  name: varchar('name').primaryKey(),
  // NULL for a name with no words.
  nameKey: varchar('name_key'),
});

/** `addressKeySql` of each raw street line, zip and private mailbox number, '' for a missing part. */
export const derivedAddressKeys = pgTable(
  'derived_address_keys',
  {
    line: varchar('line').notNull(),
    zip: varchar('zip').notNull(),
    pmb: varchar('pmb').notNull(),
    addressKey: varchar('address_key').notNull(),
  },
  (t) => [primaryKey({ columns: [t.line, t.zip, t.pmb] })],
);

/**
 * Who a name is, where a rule can tell and no reviewer has said: one row per
 * evidence key and person or organization it names. Worked out afresh by each `names load`, from the sources and
 * the reviewed facts (`linkNamesSql`).
 */
export const derivedNameLinks = pgTable(
  'derived_name_links',
  {
    nameKey: varchar('name_key').notNull(),
    addressKey: varchar('address_key').notNull(),
    linkedId: varchar('linked_id').notNull(),
    // NAME_RULES
    rule: varchar('rule').notNull(),
    // Whom else the name lists, where the rule found nobody for them.
    unlinkedPeople: varcharList('unlinked_people'),
  },
  (t) => [primaryKey({ columns: [t.nameKey, t.addressKey, t.linkedId] })],
);

// --------------------------------------------------------------------------
// Dwellings: what the resolver worked out, written by
// `anchorage-housing dwellings resolve`. Replaced whole by every run, so it
// always follows the sources and the reviewed facts below.

/**
 * One row per record and dwelling it belongs to. A record is a registration,
 * a listing, or a parcel whose one living unit is the dwelling. A listing
 * that rents out several dwellings together has a row for each.
 */
export const dwellingLinks = pgTable(
  'dwelling_links',
  {
    // DWELLING_SOURCES
    source: varchar('source').notNull(),
    // parcel_id, registration_id or listing_id as text.
    sourceId: varchar('source_id').notNull(),
    // What identifies the dwelling: 'dwlparcel00109147000_3'.
    dwellingId: varchar('dwelling_id').notNull(),
    // Where the dwelling is, as far as this record or a fact about it says.
    parcelId: varchar('parcel_id'),
    street: varchar('street'),
    unit: varchar('unit'),
    // The room a registration's address names: 'B'.
    room: varchar('room'),
    // DWELLING_RULES
    rule: varchar('rule').notNull(),
    // JSON: what the rule matched on. NULL for a reviewed fact.
    evidence: varchar('evidence'),
    // Of the reviewed fact: who recorded it, when and why.
    decidedOn: day('decided_on'),
    decidedBy: varchar('decided_by'),
    note: varchar('note'),
  },
  (t) => [primaryKey({ columns: [t.source, t.sourceId, t.dwellingId] })],
);

/** `linkage_coverage` as last counted on each day: how the linking comes along. */
export const linkageHistory = pgTable(
  'linkage_history',
  {
    day: day('day').notNull(),
    // LINKS
    link: varchar('link').notNull(),
    scope: varchar('scope').notNull(),
    reviewed: integer('reviewed').notNull(),
    byRule: integer('by_rule').notNull(),
    conflict: integer('conflict').notNull(),
    unlinked: integer('unlinked').notNull(),
    notApplicable: integer('not_applicable').notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.link, t.scope] })],
);

/** One row per run of the resolver. Counts are NULL on a failed run, which left dwelling_links as it was. */
export const dwellingResolveRuns = pgTable('dwelling_resolve_runs', {
  runStartedAt: naiveTimestamp('run_started_at').notNull(),
  runFinishedAt: naiveTimestamp('run_finished_at'),
  dwellings: integer('dwellings'),
  links: integer('links'),
  errorSummary: varchar('error_summary'),
});

// --------------------------------------------------------------------------
// Curated: this repo's hand-maintained files under curated/dwellings/

/** Who recorded a fact, when and why. */
const reviewed = {
  decidedOn: day('decided_on').notNull(),
  decidedBy: varchar('decided_by').notNull(),
  note: varchar('note'),
};

/**
 * `curated/dwellings/listing_dwellings.csv`: where a listing's dwelling is.
 * Several rows for a listing are several dwellings it rents out together.
 */
export const curatedListingDwellings = pgTable('curated_listing_dwellings', {
  listingId: id('listing_id').notNull(),
  parcelId: varchar('parcel_id').notNull(),
  // NULL when only the parcel is known.
  unit: varchar('unit'),
  ...reviewed,
});

/** `curated/dwellings/registration_dwellings.csv`: where a registration's dwelling is. */
export const curatedRegistrationDwellings = pgTable('curated_registration_dwellings', {
  registrationId: varchar('registration_id').primaryKey(),
  parcelId: varchar('parcel_id').notNull(),
  // NULL when only the parcel is known.
  unit: varchar('unit'),
  ...reviewed,
});

/** `curated/dwellings/dwellings.csv`: dwellings no listing or registration shows. */
export const curatedDwellings = pgTable('curated_dwellings', {
  parcelId: varchar('parcel_id').notNull(),
  // NULL for the main dwelling of the parcel.
  unit: varchar('unit'),
  ...reviewed,
});

/**
 * `curated/dwellings/listing_registrations.csv`: a registration covers a
 * listing ('is') or does not ('is_not'), whatever the listing shows.
 */
export const curatedListingRegistrations = pgTable(
  'curated_listing_registrations',
  {
    listingId: id('listing_id').notNull(),
    registrationId: varchar('registration_id').notNull(),
    // FACT_VERDICTS
    verdict: varchar('verdict').notNull(),
    ...reviewed,
  },
  (t) => [primaryKey({ columns: [t.listingId, t.registrationId] })],
);

/**
 * `curated/dwellings/listing_campsites.csv`: a listing is ('is') or is not
 * ('is_not') an RV, a tent or the like, whatever its Airbnb type.
 */
export const curatedListingCampsites = pgTable('curated_listing_campsites', {
  listingId: id('listing_id').primaryKey(),
  // FACT_VERDICTS
  verdict: varchar('verdict').notNull(),
  ...reviewed,
});

/**
 * `curated/dwellings/lodgings.csv`: each hotel, motel, inn, hostel or other lodging a
 * reviewer has identified, on its parcel. `evidence` says what ties the name
 * to the parcel.
 */
export const curatedLodgings = pgTable('curated_lodgings', {
  // 'lod' and a random UUID in base64url, like a dwelling_id.
  lodgingId: varchar('lodging_id').primaryKey(),
  name: varchar('name').notNull(),
  // LODGING_KINDS
  lodgingKind: varchar('lodging_kind').notNull(),
  parcelId: varchar('parcel_id').notNull(),
  decidedOn: day('decided_on').notNull(),
  decidedBy: varchar('decided_by').notNull(),
  evidence: varchar('evidence').notNull(),
});

/**
 * `curated/dwellings/lodging_decisions.csv`, append-only: a listing, or every listing
 * of a host, is ('is') or is not ('is_not') in a lodging. The latest decision
 * for a (source, source_id) holds, and one about a listing outranks one about
 * its host. `is_not` names no lodging.
 */
export const curatedLodgingDecisions = pgTable('curated_lodging_decisions', {
  seq: integer('seq').primaryKey(),
  decidedOn: day('decided_on').notNull(),
  decidedBy: varchar('decided_by').notNull(),
  // LODGING_SOURCES
  source: varchar('source').notNull(),
  sourceId: varchar('source_id').notNull(),
  verdict: varchar('verdict').notNull(),
  // Null when the verdict is is_not.
  lodgingId: varchar('lodging_id'),
  note: varchar('note'),
});

/** One row per load of the dwellings files. */
export const curatedDwellingFileLoads = pgTable('curated_dwelling_file_loads', {
  loadedAt: naiveTimestamp('loaded_at').notNull(),
  // The git commit the files were read at; NULL outside a checkout.
  gitCommit: varchar('git_commit'),
  // Every row of the files.
  facts: integer('facts').notNull(),
});
