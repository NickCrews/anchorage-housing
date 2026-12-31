/** What the page on coverage counts, over the made-up city, and the sums it makes from the Vrbo sample. */
import { beforeAll, describe, expect, it } from 'vitest';

import { airbnbShare, shareRange } from '../src/coverage/evidence';
import { LISTINGS_BY_ID_SQL, REGISTRATION_MIX_SQL } from '../src/queries/coverage';
import { RUNS, seedCity } from './city';
import { day, openSite, type Site } from './site';

let site: Site;
beforeAll(async () => {
  site = await openSite(seedCity);
});

describe('coverage', () => {
  it('compares registrations on Airbnb with the others', async () => {
    const mix = await site.read(REGISTRATION_MIX_SQL);
    expect(mix).toMatchObject([
      { on_airbnb: true, n: 2, owner_home: 0.5, center: 1, girdwood: 0 },
      { on_airbnb: false, n: 1, owner_home: 1 },
    ]);
  });

  it('counts listings with and without an id on each day', async () => {
    expect(await site.read(LISTINGS_BY_ID_SQL)).toEqual(RUNS.map((run) => ({ day: day(run), with_id: 3, without_id: 1 })));
  });

  it("gives a range for a sample's share, and Airbnb's share of both sites", () => {
    const [low, high] = shareRange(22, 45);
    expect(low).toBeCloseTo(0.35, 2);
    expect(high).toBeCloseTo(0.63, 2);
    expect(airbnbShare(1)).toBe(1);
    expect(airbnbShare(low)).toBeLessThan(airbnbShare(high));
  });
});
