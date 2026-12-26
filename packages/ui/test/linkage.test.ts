/** The linkage page, over the made-up city. */
import { beforeAll, describe, expect, it } from 'vitest';

import * as linkage from '../src/queries/linkage';
import { prepareNames, prepareReview } from '../src/queries/names';
import { ACME, ANN, PARCEL_3, seedCity } from './city';
import { day, openSite, type Site } from './site';

let site: Site;
beforeAll(async () => {
  site = await openSite(seedCity);
  await prepareNames(site);
  await prepareReview(site);
});

describe('the review of names', () => {
  it('counts what is linked in each source', async () => {
    const stats = await site.read(linkage.SOURCE_STATS_SQL);
    expect(stats.find((s) => s.role === 'owner')).toMatchObject({ source: 'property_parcels', mentions: 3, linked: 2, conflict: 0 });
    expect(stats.find((s) => s.role === 'host')).toMatchObject({ mentions: 3, linked: 1, str_mentions: 3, str_linked: 1 });
  });

  it('counts it by council, among the names behind active rentals', async () => {
    expect(await site.read(linkage.COUNCILS_SQL)).toEqual([{ council: 'Downtown' }]);
    expect((await site.read(linkage.COUNCIL_COVERAGE_SQL)).find((c) => c.community_council === 'Downtown')).toMatchObject({ owners: 3, owners_done: 2, conflicts: 0 });
  });

  it('lists what is left to link, for one council or all', async () => {
    const names = async (council: string | null) => (await site.read(linkage.proposalsSql(council))).map((p) => p.example_name);
    expect(await names(null)).toEqual(expect.arrayContaining(['ROE RAY', 'Host 2', 'Host 3']));
    expect(await names('Downtown')).toContain('ROE RAY');
    expect(await names("Nobody's")).toEqual([]);
  });

  it('lists who has the most names, for one council or all', async () => {
    expect((await site.read(linkage.widestSql(null))).map((p) => p.linked_id).toSorted()).toEqual([ACME, ANN]);
    expect(await site.read(linkage.widestSql('Girdwood'))).toEqual([]);
  });

  it('finds nothing wrong where nothing is', async () => {
    for (const sql of [linkage.CONFLICTS_SQL, linkage.SHARED_ADDRESSES_SQL, linkage.UNMATCHED_SQL, linkage.MAIL_DROP_PROPOSALS_SQL]) expect(await site.read(sql)).toEqual([]);
  });

  it('counts links by reviewer', async () => {
    expect(await site.read(linkage.BY_REVIEWER_SQL)).toEqual([{ decided_by: 'tester', verdict: 'is', any_address: true, links: 3, last_decided: day('2026-12-01') }]);
  });

  it('looks up a name, and everything about one person', async () => {
    expect(await site.read(linkage.mentionsSql('roe'))).toMatchObject([{ role: 'owner', name: 'ROE RAY', status: 'unlinked' }]);
    expect(await site.one(linkage.personSql(ANN))).toMatchObject({ linked_id: ANN, name: 'Ann Smith', listings_hosted: 1 });
    expect(await site.read(linkage.relationsSql(ACME))).toMatchObject([{ linked_id: ANN, relation: 'member_of', org_id: ACME }]);
    expect((await site.read(linkage.mentionsOfSql(ANN))).map((m) => m.role).toSorted()).toEqual(['host', 'owner']);
    expect(await site.read(linkage.mentionsOfSql(PARCEL_3))).toEqual([]);
  });
});

describe('the overview', () => {
  it('says whether the runs work and what they made', async () => {
    const health = await site.one(linkage.HEALTH_SQL);
    expect(health).toMatchObject({ names_facts: expect.any(Number), dwellings_error: '', dwellings: 5, conflicts: 0, private_linked: 0, missing: 0, unresolved: 0 });
    expect(health.names_days).toBeLessThan(1);
    expect(health.dwellings_days).toBeLessThan(1);
  });

  it('counts what reviewers recorded by day', async () => {
    // Two people and companies, two names, a host and a relation.
    expect(await site.read(linkage.REVIEWED_SQL)).toEqual([{ day: day('2026-12-01'), names: 6, dwellings: 0 }]);
  });
});
