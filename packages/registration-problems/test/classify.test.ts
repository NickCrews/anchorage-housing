import { describe, expect, it } from 'vitest';

import { classify, walkthrough, type Case } from '../src/problems.ts';
import type { CaseRow, HostListing, ListingOnRegistration, NearbyRegistration } from '../src/sql.ts';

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
    problem: 'far',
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

const textOf = (c: Case) => walkthrough(c).map((step) => step.text).join(' ');
const ids = (c: Case) => c.suggested_registrations.map((n) => n.registration_id);

describe('classify', () => {
  it('matches business names whatever their spacing', () => {
    const c = classify(row({ business_name: 'Stay Right', registrations_near_listing: [nearby('STR20260090', 'StayRight LLC')] }));
    expect(ids(c)).toEqual(['STR20260090']);
  });

  it("matches the business name on the host's other listings", () => {
    const c = classify(row({ host_business_names: ['Stay Right'], registrations_near_listing: [nearby('STR20260090', 'Stay Right LLC')] }));
    expect(ids(c)).toEqual(['STR20260090']);
  });

  it("matches a numbered name to the numbered names on the host's other listings, unless a listing shows it", () => {
    const near = (listings_showing: number) => [nearby('STR20260135', 'RUBY 1', { listings_showing })];
    const exempt = { problem: 'doubtful-exemption', registration_id: null } as const;
    expect(classify(row({ ...exempt, host_business_names: ['RUBY 17'], registrations_near_listing: near(0) })).suggested_registrations).toHaveLength(1);
    expect(classify(row({ ...exempt, host_business_names: ['RUBY 17'], registrations_near_listing: near(1) })).suggested_registrations).toEqual([]);
  });

  it('offers an unused id a digit or two off only for an id not on file', () => {
    const registrations_near_listing = [nearby('STR20262801', 'Alaska Farm')];
    const mistyped = classify(row({ problem: 'not-on-file', registration_id: 'STR20268001', registrations_near_listing }));
    expect(textOf(mistyped)).toContain('may be a typing mistake');
    expect(classify(row({ registration_id: 'STR20262800', registrations_near_listing })).suggested_registrations).toEqual([]);
  });

  it('shows only the reviewed match, with its reason, for a listing that has one', () => {
    const c = classify(
      row({
        problem: 'not-shown',
        registration_id: null,
        claims_exempt: true,
        matched_registration_id: 'STR20260002',
        match_note: 'the title is the business name',
        registrations_near_listing: [nearby('STR20260001', 'Sunny place'), nearby('STR20260002', 'Pat Homes')],
      }),
    );
    expect(ids(c)).toEqual(['STR20260002']);
    expect(textOf(c)).toContain('There is an active registration, STR20260002, for “Pat Homes” at 9 B St, 70 ft from');
    expect(textOf(c)).toContain('the title is the business name');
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
    expect(ids(c)).toEqual(['STR20260003', 'STR20260002', 'STR20260001']);
  });
});

describe('walkthrough', () => {
  const other = (listing_id: string, distance_m: number) => ({ listing_id, distance_m }) as ListingOnRegistration;

  it('compares the pin with the registered address, and with other listings that show the id', () => {
    const [listing, records, mismatch, nearby] = walkthrough(
      classify(row({ listing_id: '11', listings_on_registration: [other('11', 4000), other('12', 30)] })),
    );
    expect(listing!.text).toBe('It shows the registration id STR20260455.');
    expect(records!.text).toBe('STR20260455 is registered to “Other Homes” at 1 A St.');
    expect(mismatch!.text).toBe(
      "The listing's map pin is 2.5 mi from that address. Airbnb moves pins like this one by up to 660 ft for privacy, which is too little to explain it. 1 other listing with the same id is near that address.",
    );
    expect(nearby!.text).toBe('There are none within 660 ft of the map pin.');
  });

  it("says how many of the host's listings claim an exemption", () => {
    const host_listings = [true, true, false].map((claims_exempt) => ({ claims_exempt })) as HostListing[];
    const c = classify(row({ problem: 'doubtful-exemption', registration_id: null, claims_exempt: true, building_type: 'APARTMENT', host_listings }));
    expect(textOf(c)).toContain("the host lists this one as an apartment. 2 of the host's 3 Anchorage listings say “Exempt”.");
  });

  it('gives the status of a registration that is not current', () => {
    expect(textOf(classify(row({ problem: 'lapsed', registration_status: 'Expired' })))).toContain('Its status is Expired.');
  });
});
