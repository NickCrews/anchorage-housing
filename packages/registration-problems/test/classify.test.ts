import { describe, expect, it } from 'vitest';

import { classify, classifyAll, unitOf, type Case } from '../src/problems.ts';
import { candidates, facts, story } from '../src/story.ts';
import type { CaseRow, HostListing, ListingOnRegistration, NearbyRegistration } from '../src/sql.ts';

const nearby = (registration_id: string, business_name: string, more: Partial<NearbyRegistration> = {}): NearbyRegistration => ({
  registration_id,
  business_name,
  address: '9 B ST, ANCHORAGE, AK 99501',
  lat: 61.2,
  lng: -149.9,
  license_url: null,
  license_address: null,
  shown_by: null,
  matched_elsewhere: false,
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
    expect(ids(mistyped)).toEqual(['STR20262801']);
    expect(story(mistyped).text).toContain('may have been meant to be STR20262801, for 9 B St');
    expect(classify(row({ registration_id: 'STR20262800', registrations_near_listing })).suggested_registrations).toEqual([]);
  });

  it('shows only the reviewed match for a listing that has one', () => {
    const c = classify(
      row({
        problem: 'not-shown',
        registration_id: null,
        claims_exempt: true,
        matched_registration_id: 'STR20260002',
        registrations_near_listing: [nearby('STR20260001', 'Sunny place'), nearby('STR20260002', 'Pat Homes')],
      }),
    );
    expect(ids(c)).toEqual(['STR20260002']);
    expect(c.best?.registration_id).toBe('STR20260002');
    expect(c.best?.reasons).toEqual(['Other public records fit this host or dwelling']);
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

describe('best', () => {
  const twoUnits = [
    nearby('STR20260003', 'Moose Rentals', { license_address: '9 B ST, Unit:APT 3, ANCHORAGE, AK 99501' }),
    nearby('STR20260004', 'Moose Rentals', { license_address: '9 B ST, Unit:APT 4, ANCHORAGE, AK 99501' }),
  ];

  it('picks nothing between two that fit alike', () => {
    expect(classify(row({ business_name: 'Moose Rentals', registrations_near_listing: twoUnits })).best).toBeNull();
  });

  it('picks the unit the title names', () => {
    const c = classify(row({ listing_name: 'Suite #4', business_name: 'Moose Rentals', registrations_near_listing: twoUnits }));
    expect(c.best?.registration_id).toBe('STR20260004');
    expect(candidates(c).map((found) => [found.place, found.best])).toEqual([['9 B St #4', true], ['9 B St #3', false]]);
  });

  it('picks an id one digit off only when it is a different business', () => {
    const near = [nearby('STR20260090', 'Stay Right'), nearby('STR20260445', 'Stay Right')];
    const of = (business_name: string) => classify(row({ business_name, host_business_names: ['Stay Right'], registrations_near_listing: near }));
    expect(of('Kindred House').best?.registration_id).toBe('STR20260445');
    expect(of('Stay Right').best).toBeNull();
  });

  it('skips a registration that is taken', () => {
    const shown = nearby('STR20260003', 'Moose Rentals', { listings_showing: 1 });
    const matched = nearby('STR20260004', 'Moose Rentals', { matched_elsewhere: true });
    expect(classify(row({ business_name: 'Moose Rentals', registrations_near_listing: [shown, matched] })).best).toBeNull();
  });
});

it.each([
  ['3741 RICHMOND AVE, Unit:APT 10, ANCHORAGE, AK 99508', '#10'],
  ['327 E Second Ct Unit: 7, Anchorage AK 99501', '#7'],
  ['4425 E 6TH AVE ANCHORAGE ALASKA, 99508, ROOM 4, ANCHORAGE AK 99508', 'Room 4'],
  ['10218 JAMESTOWN DR, Unit:COND 3E, ANCHORAGE, AK 99507', '#3E'],
  ['3130 LARK ST 7, ANCHORAGE, AK 99507', '#7'],
  ['4608 E 7TH AVE B, ANCHORAGE, AK 99508', '#B'],
  ['4011 TURNAGAIN BLVD E, ANCHORAGE, AK 99517', ''],
  ['1633 BELLEVUE CIR, ANCHORAGE, AK 99515', ''],
])('unitOf(%s) is "%s"', (address, unit) => expect(unitOf(address)).toBe(unit));

describe('story', () => {
  const other = (listing_id: string, host_id: string, distance_m: number) =>
    ({ listing_id, host_id, distance_m, name: `Place ${listing_id}` }) as ListingOnRegistration;
  const mine = { listing_id: '11', host_id: '1', registered_address: '1 A ST, ANCHORAGE, AK 99501' };

  it("says a host used one number twice when another of the host's listings is at its address", () => {
    const { text } = story(classify(row({ ...mine, listings_on_registration: [other('12', '1', 30)] })));
    expect(text).toContain("STR20260455 is for 1 A St, where the host's listing “Place 12” is.");
    expect(text).toContain('used one registration number on more than one listing');
  });

  it("says the number seems to be another host's, and may be mistyped, when one that fits is a digit off", () => {
    const { confidence, text } = story(
      classify(
        row({
          ...mine,
          host_business_names: ['Stay Right'],
          listings_on_registration: [other('12', '2', 30)],
          registrations_near_listing: [nearby('STR20260445', 'Stay Right')],
        }),
      ),
    );
    expect(confidence).toBe('likely');
    expect(text).toContain("seems to belong to a different host's rental, “Place 12”");
    expect(text).toContain('differ by one digit');
  });

  it("says it can't tell when nothing nearby fits", () => {
    expect(story(classify(row({ ...mine, registrations_near_listing: [nearby('STR20260001', 'Elk Homes')] }))).confidence).toBe('unknown');
  });

  it("finds the business near every listing on which a host shows one wrong number", () => {
    const wrong = (listing_id: string, sibling: string, address: string) =>
      row({
        ...mine,
        listing_id,
        listings_on_registration: [other(sibling, '1', 5000)],
        registrations_near_listing: [nearby(`STR202616${listing_id}`, 'Big Dreams', { address }), nearby('STR20260001', 'Elk Homes')],
      });
    const [a, b] = classifyAll([wrong('11', '12', '9 B ST'), wrong('12', '11', '8 C ST')]);
    expect(a!.best?.registration_id).toBe('STR20261611');
    expect(b!.best?.registration_id).toBe('STR20261612');
    expect(story(a!)).toMatchObject({ confidence: 'possible', text: expect.stringContaining('Two listings of this host show STR20260455') });
    expect(classify(wrong('11', '12', '9 B ST')).best).toBeNull();
  });
});

describe('story of a number that is not current or not on file', () => {
  it('names the newer registration next door for one that lapsed', () => {
    const c = classify(row({ problem: 'lapsed', registration_status: 'Expired', distance_m: 5, registrations_near_listing: [nearby('STR20261000', 'Other Homes')] }));
    expect(story(c).text).toContain('The host may have a newer registration: STR20261000');
  });

  it('does not say an expired number at the same address is for another place', () => {
    const c = classify(
      row({
        problem: 'not-shown',
        registration_status: 'Expired',
        license_url: 'https://example.com',
        distance_m: 5,
        matched_registration_id: 'STR20261000',
        registrations_near_listing: [nearby('STR20261000', 'Pat Homes')],
      }),
    );
    expect(story(c).text).toBe('The listing shows STR20260455, whose status is Expired. This rental may now be registered as STR20261000, for 9 B St, which no listing shows.');
  });

  it('finds the number that a dropped digit was meant to be', () => {
    const c = classify(row({ problem: 'not-on-file', registration_id: 'STR2026280', registrations_near_listing: [nearby('STR20262801', 'Elk Homes')] }));
    expect(story(c).text).toBe(
      'STR2026280 has too few digits to be a registration number. It is probably a typing mistake, and may have been meant to be STR20262801, for 9 B St, which no listing shows.',
    );
  });
});

describe('facts', () => {
  const textOf = (c: Case) => facts(c).map((fact) => fact.text).join(' ');

  it('compares where Airbnb shows the listing with the registered address', () => {
    expect(facts(classify(row({ license_url: 'https://example.com' }))).map((fact) => fact.text)).toEqual([
      'It shows the registration number STR20260455.',
      'STR20260455 is registered to “Other Homes” at 1 A St.',
      "Airbnb's map shows the rental 2.5 mi from that address. For privacy, the map can be off by up to 660 ft, but not by that much.",
    ]);
  });

  it("says how many of the host's listings claim an exemption", () => {
    const host_listings = [true, true, false].map((claims_exempt) => ({ claims_exempt })) as HostListing[];
    const c = classify(row({ problem: 'doubtful-exemption', registration_id: null, claims_exempt: true, building_type: 'APARTMENT', host_listings }));
    expect(textOf(c)).toContain('The host lists it as an apartment.');
    expect(textOf(c)).toContain("2 of the host's 3 Anchorage listings say “Exempt”.");
  });

  it('gives the status of a registration that is not current', () => {
    expect(textOf(classify(row({ problem: 'lapsed', license_url: 'https://example.com', registration_status: 'Expired' })))).toContain('Its status is Expired.');
  });
});
