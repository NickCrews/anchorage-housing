import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Database } from '@anchorage-housing/db/database';
import { connectTest } from '@anchorage-housing/db/testDatabase';

import { boundsOf, placesOf, placesSql } from '../src/places.ts';
import { classify } from '../src/problems.ts';
import type { CaseRow, ListingOnRegistration, NearbyRegistration } from '../src/sql.ts';

const row = {
  problem: 'far',
  listing_id: '11',
  listing_name: 'Sunny place',
  host_name: 'Pat',
  listing_lat: 61.2,
  listing_lng: -149.9,
  registration_id: 'STR20260455',
  business_name: 'Moose Rentals',
  registered_address: '1 A ST',
  registered_lat: 61.241,
  registered_lng: -149.9,
  distance_m: 4559,
  listings_on_registration: [
    { listing_id: '11', name: 'Sunny place', lat: 61.2, lng: -149.9 },
    { listing_id: '12', name: 'Other place', lat: 61.24, lng: -149.9 },
  ] as ListingOnRegistration[],
  registrations_near_listing: [
    { registration_id: 'STR20260001', business_name: 'Moose Rentals', address: '9 B ST', lat: 61.2001, lng: -149.9, listings_showing: 0, distance_m: 11 },
    { registration_id: 'STR20260002', business_name: 'Elk Homes', address: '10 B ST', lat: 61.2002, lng: -149.9, listings_showing: 0, distance_m: 22 },
  ] as NearbyRegistration[],
} as CaseRow;

const ids = (places: { id: string }[]) => places.map((p) => p.id);

describe('placesOf', () => {
  it('tells apart the listing, others with its id, its registration, and the ones near it', () => {
    const places = placesOf(classify(row));
    expect(ids(places.listing)).toEqual(['11']);
    expect(ids(places.sibling)).toEqual(['12']);
    expect(ids(places.registered)).toEqual(['STR20260455']);
    expect(ids(places.best)).toEqual(['STR20260001']);
    expect(ids(places.match)).toEqual([]);
    expect(ids(places.other)).toEqual(['STR20260002']);
    expect(places.line[0]!.label).toBe('2.8 mi from where Airbnb shows it to the registered address');
    for (const dot of places.line) {
      expect(dot.lat).toBeGreaterThan(61.2);
      expect(dot.lat).toBeLessThan(61.241);
    }
  });

  it('has no registered address or line when the registration is not mapped', () => {
    const places = placesOf(classify({ ...row, problem: 'not-on-file', registered_lat: null, registered_lng: null, distance_m: null }));
    expect(places.registered).toEqual([]);
    expect(places.line).toEqual([]);
  });
});

it('boundsOf leaves room around every place', () => {
  const bounds = boundsOf([{ id: 'a', label: '', lng: -149.9, lat: 60 }, { id: 'b', label: '', lng: -149.8, lat: 60.1 }], 1113.2);
  expect(bounds.south).toBeCloseTo(59.99, 6);
  expect(bounds.north).toBeCloseTo(60.11, 6);
  expect(bounds.west).toBeCloseTo(-149.92, 6);
  expect(bounds.east).toBeCloseTo(-149.78, 6);
});

describe('placesSql', () => {
  let dir: string;
  let db: Database;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-problems-'));
    db = await connectTest(join(dir, 't.duckdb'));
  });
  afterAll(async () => {
    db.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('gives the places back as rows, quotes and all', async () => {
    const places = [{ id: '11', label: "Pat's place", lng: -149.9, lat: 61.2 }, { id: '12', label: '', lng: -149.8, lat: 61.3 }];
    expect(await db.rows(`SELECT id, label, lng, lat FROM ${placesSql(places)} WHERE true ORDER BY id`)).toEqual(places);
  });
});
