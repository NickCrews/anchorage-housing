/**
 * The page's queries over small databases: each way a listing can be a case,
 * and each innocent explanation that keeps it off the page.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { Database } from '@anchorage-housing/db/database';
import {
  airbnbCalendarStatus,
  airbnbListingObservations,
  airbnbScrapeRuns,
  curatedLodgingDecisions,
  curatedLodgings,
  curatedListingRegistrations,
  muniAddressGeocodes,
  muniLicensePageReads,
} from '@anchorage-housing/db/schema';
import { connectTest } from '@anchorage-housing/db/testDatabase';

import { CASES_SQL, LEFT_OUT_SQL, SETUP_SQL } from '../src/sql.ts';

const TODAY = '2026-12-20';
const HERE = { locationLat: 61.2, locationLng: -149.9 };
/** About 1.1 km north. */
const AWAY = { locationLat: 61.21, locationLng: -149.9 };

let dir: string;
let db: Database;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-problems-'));
  db = await connectTest(join(dir, 't.duckdb'));
});
afterEach(async () => {
  for (const table of SEEDED) await db.run(`DELETE FROM ${table}`);
});
afterAll(async () => {
  db.close();
  await rm(dir, { recursive: true, force: true });
});

/** The tables the tests write, emptied after each. */
const SEEDED = [
  'airbnb_calendar_status',
  'airbnb_listing_observations',
  'airbnb_scrape_runs',
  'curated_lodging_decisions',
  'curated_lodgings', 'curated_listing_registrations',
  'muni_address_geocodes',
  'muni_license_page_reads',
];

type License = { status?: string; mapped?: boolean; address?: string; otherAddress?: string; place?: typeof HERE };

async function register(number: string, options: License = {}): Promise<void> {
  const cityviewLicenseId = Number(number.slice(3));
  const address = options.address ?? `${cityviewLicenseId} A ST, ANCHORAGE, AK 99501`;
  const addresses = [address, ...(options.otherAddress ? [options.otherAddress] : [])];
  await db.appendRows(muniLicensePageReads, [
    {
      cityviewLicenseId,
      scrapeDate: TODAY,
      licenseId: `LC${cityviewLicenseId}`,
      businessName: 'Moose Rentals',
      licenseType: 'Short-Term Rentals',
      status: 'Active',
      description: null,
      locations: addresses.map((value) => ({ label: 'Address', value, link: null })),
      issuances: [{ type: 'STR Certificate', issued_date: '2026-05-04', expires_date: '2027-04-30', status: options.status ?? 'Active', number }],
      submittals: [],
    },
  ]);
  if (options.mapped === false) return;
  await db.appendRows(muniAddressGeocodes, [
    { address, geocodedDate: TODAY, matchedAddress: address, lat: (options.place ?? HERE).locationLat, lng: (options.place ?? HERE).locationLng },
  ]);
}

type Listing = Partial<typeof airbnbListingObservations.$inferInsert>;

/** One active listing, on `on`'s run. Without an id its registration field reads '' unless given. */
async function list(listing: Listing = {}, on = TODAY): Promise<void> {
  await db.appendRows(airbnbListingObservations, [
    {
      listingId: 11n,
      scrapeDate: on,
      name: 'A place',
      listingType: 'entire_home',
      buildingType: 'HOUSE',
      hostId: 7n,
      pageFetchOk: true,
      locationIsExact: true,
      registrationId: null,
      registrationText: listing.registrationId ?? '',
      ...HERE,
      ...listing,
    },
  ]);
  await db.appendRows(airbnbScrapeRuns, [{ scrapeDate: on, runStartedAt: `${on} 12:00:00`, listingsSeen: 1 }]);
}

/** The listing's case, or why it was left out, or null when nothing is wrong. */
async function outcome(): Promise<string | null> {
  for (const statement of SETUP_SQL) await db.run(statement);
  const cases = await db.rows<{ problem: string }>(CASES_SQL);
  const left = await db.rows<{ reason: string }>(LEFT_OUT_SQL);
  expect(cases.length + left.length).toBeLessThanOrEqual(1);
  return cases[0]?.problem ?? left[0]?.reason ?? null;
}

describe('a listing with no id', () => {
  it('is a case when it is a home', async () => {
    await register('STR20260100');
    await list();
    expect(await outcome()).toBe('no-id');
  });

  it('that says Exempt is an exemption to confirm', async () => {
    await register('STR20260100');
    await list({ registrationText: 'Exempt' });
    expect(await outcome()).toBe('doubtful-exemption');
  });

  it.each([
    ['a hotel by Airbnb building type', { buildingType: 'HOTEL' }, 'lodging'],
    ['a hotel room', { listingType: 'hotel_room' }, 'lodging'],
    ['a serviced apartment', { buildingType: 'SERVICED_APARTMENT' }, 'maybe-lodging'],
    ['a listing with an unread registration field', { registrationText: null }, 'unread'],
    ['a listing whose field says something else', { registrationText: 'Pending' }, 'unread'],
  ] satisfies [string, Listing, string][])('is left out when it is %s', async (_, listing, reason) => {
    await register('STR20260100');
    await list(listing);
    expect(await outcome()).toBe(reason);
  });

  it('is left out when a reviewer put its host in a lodging, and back when the listing is not', async () => {
    await register('STR20260100');
    await list({ registrationText: 'Exempt' });
    const by = { decidedOn: TODAY, decidedBy: 'nick' };
    await db.appendRows(curatedLodgings, [
      { ...by, lodgingId: 'lodAAAAAAAAAAAAAAAAAAAAAA', name: 'Moose Inn', lodgingKind: 'inn', parcelId: '00100100000', evidence: 'state business license' },
    ]);
    await db.appendRows(curatedLodgingDecisions, [{ ...by, seq: 1, source: 'host', sourceId: '7', verdict: 'is', lodgingId: 'lodAAAAAAAAAAAAAAAAAAAAAA', note: null }]);
    expect(await outcome()).toBe('lodging');
    await db.appendRows(curatedLodgingDecisions, [{ ...by, seq: 2, source: 'listing', sourceId: '11', verdict: 'is_not', lodgingId: null, note: null }]);
    expect(await outcome()).toBe('doubtful-exemption');
  });

  it('is its own kind of case when matched to an active registration, unless it is in a lodging', async () => {
    await register('STR20260100');
    await list({ registrationText: 'Exempt' });
    const by = { decidedOn: TODAY, decidedBy: 'nick' };
    await db.appendRows(curatedListingRegistrations, [{ ...by, listingId: 11n, registrationId: 'STR20260100', verdict: 'is', note: null }]);
    expect(await outcome()).toBe('not-shown');
    await db.appendRows(curatedLodgings, [
      { ...by, lodgingId: 'lodAAAAAAAAAAAAAAAAAAAAAA', name: 'Moose Inn', lodgingKind: 'inn', parcelId: '00100100000', evidence: 'state business license' },
    ]);
    await db.appendRows(curatedLodgingDecisions, [{ ...by, seq: 1, source: 'listing', sourceId: '11', verdict: 'is', lodgingId: 'lodAAAAAAAAAAAAAAAAAAAAAA', note: null }]);
    expect(await outcome()).toBe('lodging');
  });

  it('does not show its registration when it shows the id of another dwelling', async () => {
    await register('STR20260100');
    await register('STR20260200');
    await list({ registrationId: 'STR20260200' });
    expect(await outcome()).toBeNull();
    const by = { decidedOn: TODAY, decidedBy: 'nick' };
    await db.appendRows(curatedListingRegistrations, [{ ...by, listingId: 11n, registrationId: 'STR20260100', verdict: 'is', note: null }]);
    expect(await outcome()).toBe('not-shown');
  });

  it('is left out when it takes only long stays', async () => {
    await register('STR20260100');
    await list({ registrationText: 'Exempt' });
    await db.appendRows(airbnbCalendarStatus, [
      { listingId: 11n, nightDate: '2026-12-25', available: true, minNights: 30, statusHash: 'x', validFrom: TODAY, validTo: null, isCurrent: true },
    ]);
    expect(await outcome()).toBe('long-stay');
  });

  it('is fine at its registered address even when it takes only long stays', async () => {
    await register('STR20260100');
    await list({ registrationId: 'STR20260100' });
    await db.appendRows(airbnbCalendarStatus, [
      { listingId: 11n, nightDate: '2026-12-25', available: true, minNights: 30, statusHash: 'x', validFrom: TODAY, validTo: null, isCurrent: true },
    ]);
    expect(await outcome()).toBeNull();
  });
});

describe('an id not on file', () => {
  it.each([
    ['STR20260050', 'hidden-page'],
    ['STR20260600', 'hidden-page'],
    ['STR20260601', 'not-on-file'],
    ['STR20270001', 'hidden-page'],
    ['STR20270501', 'not-on-file'],
    ['STR20290001', 'not-on-file'],
    ['STR20250001', 'not-on-file'],
    ['STR2026010', 'not-on-file'],
  ])('%s is %s when the newest is STR20260100', async (registrationId, expected) => {
    await register('STR20260100');
    // Early in the new year, before any of its registrations is published.
    await list({ registrationId }, '2027-01-02');
    expect(await outcome()).toBe(expected);
  });
});

it("holds an old year's id against that year's newest once the new year has registrations", async () => {
  await register('STR20260100');
  await register('STR20270003');
  await list({ registrationId: 'STR20260601' }, '2027-02-01');
  expect(await outcome()).toBe('not-on-file');
});

it("takes the next year's first ids as new before the year turns", async () => {
  await register('STR20260100');
  await list({ registrationId: 'STR20270001' });
  expect(await outcome()).toBe('hidden-page');
});

describe('an id on file', () => {
  it('is fine at the registered address', async () => {
    await register('STR20260100');
    await list({ registrationId: 'STR20260100' });
    expect(await outcome()).toBeNull();
  });

  it('is a case far from it', async () => {
    await register('STR20260100');
    await list({ registrationId: 'STR20260100', ...AWAY });
    expect(await outcome()).toBe('far');
  });

  it('is left out when only the offset of an approximate pin makes it far', async () => {
    await register('STR20260100');
    await list({ registrationId: 'STR20260100', locationLat: 61.2055, locationIsExact: false });
    expect(await outcome()).toBe('maybe-near');
  });

  it('is left out when the address could not be mapped', async () => {
    await register('STR20260100', { mapped: false });
    await list({ registrationId: 'STR20260100', ...AWAY });
    expect(await outcome()).toBe('unmapped');
  });

  it("is fine at the license's other address", async () => {
    await register('STR20260100', { otherAddress: '9 B ST, ANCHORAGE, AK 99501' });
    await db.appendRows(muniAddressGeocodes, [
      { address: '9 B ST, ANCHORAGE, AK 99501', geocodedDate: TODAY, matchedAddress: '9 B St', lat: AWAY.locationLat, lng: AWAY.locationLng },
    ]);
    await list({ registrationId: 'STR20260100', ...AWAY });
    expect(await outcome()).toBeNull();
  });

  it("is left out when the license's other address could not be mapped", async () => {
    await register('STR20260100', { otherAddress: '9 B ST, ANCHORAGE, AK 99501' });
    await list({ registrationId: 'STR20260100', ...AWAY });
    expect(await outcome()).toBe('unmapped');
  });

  it('is left out when its pin was at the address and moved', async () => {
    await register('STR20260100');
    await list({ registrationId: 'STR20260100' }, '2026-12-10');
    await list({ registrationId: 'STR20260100', ...AWAY });
    expect(await outcome()).toBe('pin-moved');
  });

  it('is left out when the same business has the same house number on the street by its pin', async () => {
    await register('STR20260100', { address: '1036 E 9TH AVE, ANCHORAGE, AK 99501' });
    await register('STR20260101', { address: '1036 M ST, ANCHORAGE, AK 99501', place: AWAY });
    await list({ registrationId: 'STR20260100', ...AWAY });
    expect(await outcome()).toBe('other-street');
  });

  it('is a case when its page shows it expired', async () => {
    await register('STR20260100', { status: 'Expired' });
    await list({ registrationId: 'STR20260100' });
    expect(await outcome()).toBe('lapsed');
  });
});
