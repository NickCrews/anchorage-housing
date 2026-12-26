/** The chapters on what listings earn, and who earns it. */
import { beforeAll, describe, expect, it } from 'vitest';

import { hostMonthsSql, hostNameSql, hostSizesSql, hostSummarySql, topHostsSql } from '../../src/queries/story/hostRevenue';
import { eachHomeSql, rentByBedroomsSql, rentByOwnerSql, rentSummarySql, type RentComparison } from '../../src/queries/story/incentives';
import { revenueSummarySql } from '../../src/queries/story/listingRevenue';
import { decilesSql, lorenzCurve, revenuesSql, taxByMonthSql, taxSummarySql } from '../../src/queries/story/muniIncome';
import { ownerGroupsSql, ownerSummarySql, topOwnersSql } from '../../src/queries/story/whoEarns';
import { day, type Site } from '../site';
import { ALL, AUGUST, OCTOBER, only, openMonths, SEPTEMBER } from './month';

let site: Site;
beforeAll(async () => {
  site = await openMonths();
});

describe('what a listing earns', () => {
  it('leaves out listings with no price, and counts one with a fraction of a night as having no guests', async () => {
    const { p80, ...rest } = await site.one(revenueSummarySql(OCTOBER));
    expect(rest).toEqual({ listings: 5, p20: 800, p50: 2000, zero: 1, topShare: 0.5, p50Low: 1000, p50High: 3000 });
    expect(p80).toBeCloseTo(3600);
  });

  it("gives the top tenth's share of the money", async () => {
    // 91 to 100 dollars, of 5,050.
    expect((await site.one(revenueSummarySql(AUGUST))).topShare).toBeCloseTo(955 / 5050);
  });
});

describe('what the Muni takes', () => {
  it('is 12% of what every listing earned, one with no price having earned nothing', async () => {
    const tax = await site.one(taxSummarySql(OCTOBER));
    expect(tax).toMatchObject({ listings: 6, zero: 1 });
    expect([tax.taxLow, tax.tax, tax.taxHigh].map(Math.round)).toEqual([720, 1440, 2172]);
  });

  it('splits listings by rank', async () => {
    const { top20, bottom50 } = await site.one(taxSummarySql(AUGUST));
    expect(top20).toBeCloseTo(1810 / 5050);
    expect(bottom50).toBeCloseTo(1275 / 5050);
  });

  it('comes most from the first tenth', async () => {
    await site.run(`CREATE OR REPLACE TABLE xf_august AS SELECT listing_id FROM est_listing_months WHERE month = DATE '${AUGUST}'`);
    const deciles = await site.read(decilesSql(AUGUST, 'middle', { table: 'xf_august', predicate: 'true' }));
    expect(deciles).toHaveLength(10);
    expect(deciles[0]).toMatchObject({ decile: 1, listings: 10, revenue: 955, nights: 10 });
    expect(deciles[0]!.share).toBeCloseTo(955 / 5050);
    expect(deciles[0]!.tax).toBeCloseTo(114.6);
  });

  it('is counted by month for the listings the reader keeps', async () => {
    const months = await site.read(taxByMonthSql('high', only(`listing_id = '6'`)));
    expect(months.map((m) => [m.month, Math.round(m.low), Math.round(m.tax), m.isPast])).toEqual([
      [day(SEPTEMBER), 240, 240, true],
      [day(OCTOBER), 120, 360, true],
    ]);
  });

  it('ranks what each listing earned for the curve', async () => {
    expect((await site.read(revenuesSql(OCTOBER, 'middle', ALL))).map((r) => r.v)).toEqual([6000, 3000, 2000, 1000, 0, 0]);
  });

  it('draws the curve from nothing to everything', () => {
    expect(lorenzCurve([60, 30, 10, 0])).toEqual([
      { listings: 0, revenue: 0, even: 0 },
      { listings: 0.25, revenue: 0.6, even: 0.25 },
      { listings: 0.5, revenue: 0.9, even: 0.5 },
      { listings: 0.75, revenue: 1, even: 0.75 },
      { listings: 1, revenue: 1, even: 1 },
    ]);
    const long = lorenzCurve(Array.from({ length: 1003 }, () => 1), 200);
    expect(long.length).toBeLessThan(210);
    expect(long.at(-1)).toMatchObject({ listings: 1, revenue: 1 });
    expect(lorenzCurve([0, 0]).at(-1)).toEqual({ listings: 1, revenue: 0, even: 1 });
  });
});

describe('what hosts earn', () => {
  it('credits a co-hosted listing to each of its hosts', async () => {
    expect(await site.one(hostSummarySql(OCTOBER))).toEqual({
      hosts: 4, singleShareHosts: 0.25, singleShareRevenue: 2000 / 12000, bigShareHosts: 0, bigShareRevenue: null,
      topHostId: 'bob', topHostName: 'Bob', topHostListings: 2, topHostRevenue: 9000,
    });
    expect(await site.read(topHostsSql(OCTOBER, 'middle', ALL))).toMatchObject([
      { hostName: 'Bob', listings: 2, revenue: 9000, share: 0.75 },
      { hostName: 'Ann', listings: 2, revenue: 4000 },
      { hostName: "O'Dee", listings: 1, revenue: 2000 },
      { hostName: '(unnamed)', listings: 2, revenue: 0 },
    ]);
  });

  it('counts hosts of six or more as big', async () => {
    expect(await site.one(hostSummarySql(SEPTEMBER))).toMatchObject({ hosts: 2, singleShareHosts: 0.5, singleShareRevenue: 0.25, bigShareHosts: 0.5, bigShareRevenue: 0.75 });
  });

  it('counts a listing once in the size of its largest host', async () => {
    const sizes = await site.read(hostSizesSql(OCTOBER, 'middle', ALL));
    expect(sizes.map((s) => s.size)).toEqual(['1', '2']);
    expect(sizes[1]!.hosts).toBeCloseTo(3 / 4);
    expect(sizes[1]!.listings).toBeCloseTo(5 / 6);
    expect(sizes[1]!.revenue).toBeCloseTo(10 / 12);
  });

  it("agrees with the cross-filter table on how many listings a listing's host has", async () => {
    const rows = await site.rows<{ id: string; n: number }>(`SELECT listing_id AS id, "host's listings" AS n FROM xf ORDER BY id`);
    expect(rows.map((r) => r.n)).toEqual([2, 2, 2, 2, 2, 1]);
  });

  it('counts only the listings the reader keeps', async () => {
    expect(await site.read(topHostsSql(OCTOBER, 'low', only(`"area" = 'Girdwood'`)))).toEqual([{ hostId: 'ann', hostName: 'Ann', listings: 1, revenue: 500, share: 1 }]);
  });

  it("shows one host's listings by month, whatever is in their id", async () => {
    expect(await site.one(hostNameSql("o'dee"))).toEqual({ name: "O'Dee" });
    expect(await site.read(hostMonthsSql("o'dee", 'middle'))).toMatchObject([
      { month: day(SEPTEMBER), listingName: 'Den', revenue: 2000 },
      { month: day(OCTOBER), listingName: 'Den', revenue: 2000 },
    ]);
  });
});

describe('who earns it', () => {
  it('is shared among listings with a known owner', async () => {
    const { listings, matched, ...shares } = await site.one(ownerSummarySql(OCTOBER));
    expect({ listings, matched }).toEqual({ listings: 6, matched: 3 });
    expect(shares).toEqual({ muniIndividual: 1 / 3, company: 2 / 3, companyRevenue: 0.9, outside: 2 / 3, outsideRevenue: 0.9 });
  });

  it('groups listings or money by the kind of owner', async () => {
    const groups = await site.read(ownerGroupsSql('revenue', OCTOBER, 'high', ALL));
    expect(groups.toSorted((a, b) => b.v - a.v)).toEqual([
      { kind: 'Company', mailing: 'Outside Alaska', v: 13000 },
      { kind: 'Individual', mailing: 'In the Muni', v: 2000 },
    ]);
    expect(await site.read(ownerGroupsSql('listings', OCTOBER, 'high', only(`"owner type" = 'Company'`)))).toEqual([{ kind: 'Company', mailing: 'Outside Alaska', v: 2 }]);
  });

  it('lists owners by their listings', async () => {
    expect(await site.read(topOwnersSql(OCTOBER, 'middle', ALL))).toEqual([
      { owner: 'ACME LLC', kind: 'Company', mailing: 'SEATTLE, WA', listings: 2, parcels: 2, revenue: 9000 },
      { owner: 'SMITH JOHN', kind: 'Individual', mailing: 'GIRDWOOD, AK', listings: 1, parcels: 1, revenue: 1000 },
    ]);
  });
});

describe('short-term rental against a long-term rent', () => {
  const comparison: RentComparison = { month: OCTOBER, model: 'middle', rent: { '1': 900, '2': 1500, '3': 1800, '4+': 5000 }, costShare: 0.5 };

  it('compares what is left after costs, for entire homes with a known number of bedrooms', async () => {
    // They net 500, 1,500 and 3,000, or 1,000, 2,000 and 4,500 under the high estimate. Earning the same as the rent does not beat it.
    expect(await site.one(rentSummarySql(comparison))).toEqual({ listings: 3, beatsRent: 0, beatsRentHigh: 2 / 3, ownerOcc: 1, withParcel: 3 });
    expect((await site.read(eachHomeSql(comparison, ALL))).toSorted((a, b) => a.strNet - b.strNet)).toEqual([
      { name: 'Studio', bin: '1', rent: 900, strNet: 500 },
      { name: 'Condo', bin: '2', rent: 1500, strNet: 1500 },
      { name: 'House', bin: '4+', rent: 5000, strNet: 3000 },
    ]);
  });

  it('groups homes by bedrooms and by owner', async () => {
    expect(await site.read(rentByBedroomsSql({ ...comparison, costShare: 0 }, ALL))).toMatchObject([
      { bin: '1', listings: 1, p50: 1000, rent: 900, beats: 1 },
      { bin: '2', listings: 1, p50: 3000, rent: 1500, beats: 1 },
      { bin: '4+', listings: 1, p50: 6000, rent: 5000, beats: 1 },
    ]);
    expect(await site.read(rentByOwnerSql(comparison, ALL))).toEqual([
      { group: 'Owner may live elsewhere', listings: 2, p50: 2250, beats: 0 },
      { group: 'Owner lives there', listings: 1, p50: 500, beats: 0 },
    ]);
  });
});
