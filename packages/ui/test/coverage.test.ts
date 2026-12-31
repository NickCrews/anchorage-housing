/** What the page on coverage counts, over the made-up city, and the sums it makes from the Vrbo sample. */
import { beforeAll, describe, expect, it } from 'vitest';

import { ABOUT_SHARE, airbnbShare, SAMPLE, SAMPLED } from '../src/coverage/evidence';
import { REGISTRATION_MIX_SQL } from '../src/queries/coverage';
import { seedCity } from './city';
import { openSite, type Site } from './site';

let site: Site;
beforeAll(async () => {
  site = await openSite(seedCity);
});

describe('coverage', () => {
  it('compares registrations on Airbnb with the others', async () => {
    const mix = await site.read(REGISTRATION_MIX_SQL);
    expect(mix).toMatchObject([
      { on_airbnb: true, n: 2, owner_home: 0.5, downtown: 1, girdwood: 0 },
      { on_airbnb: false, n: 1, owner_home: 1 },
    ]);
  });

  it("gives Airbnb's share of both sites", () => {
    expect(airbnbShare(1)).toBe(1);
    expect(airbnbShare(0.5)).toBeGreaterThan(airbnbShare(0.4));
    // The words the reports use say the same as the sum.
    expect(ABOUT_SHARE).toBe('about four in five');
    expect(airbnbShare(SAMPLE.now.count / SAMPLED)).toBeCloseTo(0.8, 1);
  });
});
