/** Co-hosts: who a listing names beside its host, matched to people as hosts are. */

import { rm } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Database } from '@anchorage-housing/db/database';
import { airbnbHostObservations, airbnbListingObservations, airbnbScrapeRuns, muniLicensePageReads, propertyParcels, stateVoters } from '@anchorage-housing/db/schema';

import { loadNames } from '../src/load.ts';
import { proposals } from '../src/review.ts';
import { id, link, openEmpty, person, REVIEW, write } from './facts.ts';

const BEA = '900';
let dir: string;
let db: Database;

/** One read of a listing's page: its host's account and profile, and its co-hosts. */
const read = (scrapeDate: string, listingId: bigint, hostId: bigint, cohosts: { host_profile_id: bigint; name: string }[]) => ({
  listingId, scrapeDate, hostId, hostProfileId: hostId + 1000n, cohosts,
  name: `Listing ${listingId}`, registrationId: 'STR1', pageFetchOk: true,
});
async function observe(scrapeDate: string, reads: ReturnType<typeof read>[]): Promise<void> {
  await db.appendRows(airbnbListingObservations, reads);
  await db.appendRows(airbnbScrapeRuns, [{ scrapeDate, runStartedAt: `${scrapeDate} 12:00:00`, listingsSeen: reads.length }]);
}
const bea = { host_profile_id: BigInt(BEA), name: 'Bea' };
const cohostLink = (hostProfileId: string, linkedId: string) => ({ hostProfileId, linkedId, verdict: 'is' as const, ...REVIEW });
const mentions = (role: string) =>
  db.rows(`SELECT name, name_key, str_active, status, linked_ids FROM name_mentions_resolved WHERE role = '${role}' ORDER BY record_key`);

/** Bea Doe owns the parcel both listings are registered at. Accounts 1 and 2 host them, and Bea co-hosts both. */
beforeEach(async () => {
  ({ dir, db } = await openEmpty());
  await db.appendRows(propertyParcels, [{ parcelId: '1', ownerName: 'DOE BEA', ownerAddress: 'PO BOX 1', ownerZip: '99587', scrapeDate: '2026-12-01' }]);
  await db.appendRows(muniLicensePageReads, [
    {
      cityviewLicenseId: 1, scrapeDate: '2026-12-01', licenseId: 'LC1', businessName: null, licenseType: 'Short-Term Rentals', status: 'Active', description: null,
      locations: [{ label: 'Property', value: '1', link: null }],
      issuances: [{ type: 'STR Certificate', issued_date: '2026-05-04', expires_date: '2027-04-30', status: 'Active', number: 'STR1' }],
      submittals: [],
    },
  ]);
  await observe('2026-12-01', [read('2026-12-01', 10n, 1n, [bea]), read('2026-12-01', 11n, 2n, [bea])]);
  await write(dir, { people: [person(1, 'Bea Doe'), person(2, 'Ann Roe')], nameLinks: [link('BEA DOE', '', id('psn', 1))] });
});

afterEach(async () => {
  db.close();
  await rm(dir, { recursive: true, force: true });
});

describe('a co-host with no host account', () => {
  it('is linked to the one person of their first name behind the listings, unless a reviewer rules them out', async () => {
    await loadNames(db, dir);
    expect(await db.rows("SELECT rule, linked_id FROM name_links WHERE role = 'cohost'")).toEqual([{ rule: 'host_first_name', linked_id: id('psn', 1) }]);
    await write(dir, { cohostLinks: [{ ...cohostLink(BEA, id('psn', 1)), verdict: 'is_not' as const }] });
    await loadNames(db, dir);
    expect(await mentions('cohost')).toMatchObject([{ status: 'unlinked', linked_ids: null }]);
  });

  it('is linked to an owner behind half their listings, not fewer', async () => {
    const other = (day: string, listingId: bigint) => ({ ...read(day, listingId, 1n, [bea]), registrationId: 'STR9' });
    await observe('2026-12-02', [read('2026-12-02', 10n, 1n, [bea]), other('2026-12-02', 12n)]);
    await loadNames(db, dir);
    expect(await mentions('cohost')).toMatchObject([{ status: 'linked' }]);
    // Two of five: listing 11 is still active.
    await observe('2026-12-03', [read('2026-12-03', 10n, 1n, [bea]), ...[12n, 13n, 14n].map((l) => other('2026-12-03', l))]);
    await loadNames(db, dir);
    expect(await mentions('cohost')).toMatchObject([{ status: 'unlinked' }]);
  });

  it('is proposed to be the owner of a listing they help run', async () => {
    await observe('2026-12-02', [10n, 11n].map((l) => read('2026-12-02', l, l - 9n, [{ ...bea, name: 'Doe Rentals' }])));
    await loadNames(db, dir);
    const found = await proposals(db, { all: true, limit: 50 });
    expect(found.filter((p) => p.roles.includes('cohost'))).toMatchObject([
      { name_key: `AIRBNB COHOST ${BEA}`, example_name: 'Doe Rentals', rule: 'owner_of_hosted', linked_id: id('psn', 1), shares_word: true },
    ]);
  });

  it('is linked by their profile, and what they co-host counts as hosted, for themselves and for other owners', async () => {
    await write(dir, { cohostLinks: [cohostLink(BEA, id('psn', 2))] });
    await loadNames(db, dir);
    expect(await mentions('cohost')).toEqual([
      { name: 'Bea', name_key: `AIRBNB COHOST ${BEA}`, str_active: true, status: 'linked', linked_ids: [id('psn', 2)] },
    ]);
    expect(await db.rows('SELECT listing_id, hosted_by FROM listings_active_with_names ORDER BY 1')).toEqual([
      { listing_id: '10', hosted_by: [id('psn', 2)] },
      { listing_id: '11', hosted_by: [id('psn', 2)] },
    ]);
    expect(await db.rows('SELECT name, listings_hosted, owners_hosted_for FROM people ORDER BY name')).toEqual([
      { name: 'Ann Roe', listings_hosted: 2, owners_hosted_for: 1 },
      { name: 'Bea Doe', listings_hosted: 0, owners_hosted_for: 0 },
    ]);
  });
});

describe('an owner whose listing a namesake helps run', () => {
  const voter = (voterId: string, firstName: string, middleName: string | null, lastName: string, residenceAddress = '5 FAR RD') => ({
    voterId, firstName, middleName, lastName, residenceAddress, residenceZip: '99645', mailingAddress1: '5 FAR RD', mailingZip: '99645', listDate: '2026-04-08',
  });
  const owners = () => db.rows("SELECT rule, linked_ids, unlinked_people FROM name_mentions_resolved WHERE role = 'owner'");
  const own = (name: string, state = 'AK') => db.run(`UPDATE property_parcels SET owner_name = '${name}', owner_state = '${state}'`);

  it('is the only voter of the name, and so is the co-host, by a nickname', async () => {
    await own('ROE BEATRICE C & JOHN');
    await db.appendRows(stateVoters, [voter('1', 'Beatrice', 'Cora', 'Roe'), voter('2', 'John', null, 'Roe')]);
    await loadNames(db, dir);
    expect(await owners()).toEqual([{ rule: 'only_voter', linked_ids: ['psnvoter1'], unlinked_people: ['JOHN'] }]);
    expect(await mentions('cohost')).toMatchObject([{ status: 'linked', linked_ids: ['psnvoter1'] }]);
  });

  it('is not guessed among two, for an owner outside Alaska, from a confidential voter, or from a first and middle name', async () => {
    const unknown = async () => {
      await loadNames(db, dir);
      expect(await owners()).toEqual([{ rule: null, linked_ids: null, unlinked_people: null }]);
    };
    await db.appendRows(stateVoters, [voter('1', 'Beatrice', 'Cora', 'Roe'), voter('2', 'Beatrice', 'Dee', 'Roe'), voter('3', 'Beatrice', null, 'Poe', 'PRIVATE'), voter('4', 'Beatrice', null, 'Cora')]);
    await own('ROE BEATRICE');
    await unknown();
    await own('ROE BEATRICE C', 'WA');
    await unknown();
    await own('POE BEATRICE');
    await unknown();
    await own('ZOE JOHN & BEATRICE CORA');
    await unknown();
  });
});

describe('a co-host who is a host too', () => {
  const accountOne = { host_profile_id: 1001n, name: 'One' };

  it('is who their host account is, and a listing they both host and co-host is counted once', async () => {
    await observe('2026-12-02', [read('2026-12-02', 10n, 1n, []), read('2026-12-02', 11n, 2n, [accountOne])]);
    await db.appendRows(airbnbHostObservations, [1n, 2n].map((hostId) => ({ hostId, scrapeDate: '2026-12-02', name: `Account ${hostId}`, profileReadOk: true })));
    await write(dir, { hostLinks: [{ hostId: '1', linkedId: id('psn', 2), verdict: 'is', ...REVIEW }, { hostId: '2', linkedId: id('psn', 2), verdict: 'is', ...REVIEW }] });
    await loadNames(db, dir);
    expect(await mentions('cohost')).toMatchObject([{ name: 'One', name_key: 'AIRBNB HOST 1', status: 'linked', linked_ids: [id('psn', 2)] }]);
    expect(await db.rows("SELECT listings_hosted FROM people WHERE name = 'Ann Roe'")).toEqual([{ listings_hosted: 2 }]);
  });

  it('keeps the link of their profile once they have an account', async () => {
    await write(dir, { cohostLinks: [cohostLink('1001', id('psn', 2))] });
    await loadNames(db, dir);
    expect(await db.rows(`SELECT name_key FROM name_facts WHERE linked_id = '${id('psn', 2)}'`)).toEqual([{ name_key: 'AIRBNB HOST 1' }]);
  });
});
