import { describe, expect, it } from 'vitest';

import { caseText, classify } from '../src/problems.ts';
import type { CaseRow, NearbyRegistration } from '../src/sql.ts';

const nearby = (registration_id: string, business_name: string, more: Partial<NearbyRegistration> = {}): NearbyRegistration => ({
  registration_id,
  business_name,
  address: '9 B ST, ANCHORAGE, AK 99501',
  lat: 61.2,
  lng: -149.9,
  license_url: null,
  listings_showing: 0,
  distance_m: 20,
  ...more,
});

const row = (more: Partial<CaseRow>): CaseRow =>
  ({
    base_problem: 'far',
    listing_name: 'Sunny place',
    host_name: 'Pat',
    registration_id: 'STR20260455',
    newest_registration_id: 'STR20262000',
    business_name: 'Other Homes',
    registered_address: '1 A ST, ANCHORAGE, AK 99501',
    distance_m: 4000,
    host_listings: null,
    host_business_names: null,
    listings_on_registration: null,
    registrations_near_listing: null,
    ...more,
  }) as CaseRow;

describe('classify', () => {
  it('matches business names whatever their spacing', () => {
    const c = classify(row({ business_name: 'Stay Right', registrations_near_listing: [nearby('STR20260090', 'StayRight LLC')] }));
    expect(c.problem).toBe('wrong-id');
  });

  it("matches the business name on the host's other listings", () => {
    const c = classify(row({ host_business_names: ['Stay Right'], registrations_near_listing: [nearby('STR20260090', 'Stay Right LLC')] }));
    expect(c.problem).toBe('wrong-id');
  });

  it("matches a numbered name to the numbered names on the host's other listings, unless a listing shows it", () => {
    const near = (listings_showing: number) => [nearby('STR20260135', 'RUBY 1', { listings_showing })];
    const exempt = { base_problem: 'doubtful-exemption', registration_id: null } as const;
    expect(classify(row({ ...exempt, host_business_names: ['RUBY 17'], registrations_near_listing: near(0) })).suggested_registrations).toHaveLength(1);
    expect(classify(row({ ...exempt, host_business_names: ['RUBY 17'], registrations_near_listing: near(1) })).suggested_registrations).toEqual([]);
  });

  it('offers an unused id a digit or two off only for an id not on file', () => {
    const registrations_near_listing = [nearby('STR20262801', 'Alaska Farm')];
    const mistyped = classify(row({ base_problem: 'not-on-file', registration_id: 'STR20268001', registrations_near_listing }));
    expect(caseText(mistyped)).toContain('may be a typing mistake');
    expect(classify(row({ registration_id: 'STR20262800', registrations_near_listing })).problem).toBe('not-at-address');
  });

  it('shows only the reviewed match, with its reason, for a listing that has one', () => {
    const c = classify(
      row({
        base_problem: 'not-shown',
        registration_id: null,
        claims_exempt: true,
        matched_registration_id: 'STR20260002',
        match_note: 'the title is the business name',
        registrations_near_listing: [nearby('STR20260001', 'Sunny place'), nearby('STR20260002', 'Pat Homes')],
      }),
    );
    expect(c.suggested_registrations.map((n) => n.registration_id)).toEqual(['STR20260002']);
    expect(caseText(c)).toContain('It may be registered as STR20260002');
    expect(caseText(c)).toContain('the title is the business name');
  });

  it('puts the strongest match first, then ids no listing shows', () => {
    const c = classify(
      row({
        business_name: 'Moose Rentals',
        registrations_near_listing: [
          nearby('STR20260001', 'Moose Rentals', { listings_showing: 1, distance_m: 5 }),
          nearby('STR20260002', 'Moose Rentals'),
          nearby('STR20260003', 'Sunny place', { distance_m: 90 }),
        ],
      }),
    );
    expect(c.suggested_registrations.map((s) => s.registration_id)).toEqual(['STR20260003', 'STR20260002', 'STR20260001']);
  });
});
