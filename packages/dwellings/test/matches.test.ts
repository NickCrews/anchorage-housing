/** Listings placed by the registration a decision matched them to, though their page does not show it. */

import { describe, expect, it } from 'vitest';

import type { Database } from '@anchorage-housing/db/database';
import { curatedRegistrationMatches } from '@anchorage-housing/db/schema';

import { assignDwellings } from '../src/assign.ts';
import { freshDb, list, parcel, register } from './seed.ts';

const match = (db: Database, seq: number, registrationId: string, verdict: 'is' | 'is_not' = 'is') =>
  db.appendRows(curatedRegistrationMatches, [
    { seq, decidedOn: '2026-12-01', decidedBy: 'nick', listingId: 11n, registrationId, verdict, note: 'same name' },
  ]);

const matched = (db: Database) => db.rows('SELECT listing_id::VARCHAR AS listing_id, registration_id FROM listing_registration_matches');
const placement = (db: Database) =>
  db.rows(`SELECT m.rule, d.address FROM dwelling_members m JOIN dwellings d USING (dwelling_id) WHERE m.source = 'listing'`);

/** Two registered houses, and a listing showing `shown`. */
async function houses(shown: string | null): Promise<Database> {
  const db = await freshDb();
  await parcel(db, '1', '1 A ST', 1);
  await parcel(db, '2', '2 A ST', 1);
  await register(db, 1, 'STR1', '1 A ST, ANCHORAGE, AK 99501', '1');
  await register(db, 2, 'STR2', '2 A ST, ANCHORAGE, AK 99501', '2');
  await list(db, '2026-12-01', [{ listingId: 11n, registrationId: shown }]);
  return db;
}

describe('a registration match', () => {
  it.each([null, 'STR999'])('places a listing showing %s in the registration\'s dwelling', async (shown) => {
    const db = await houses(shown);
    await match(db, 1, 'STR1');
    await assignDwellings(db, '2026-12-01');
    expect(await placement(db)).toEqual([{ rule: 'matched_id@1', address: '1 A ST' }]);
    expect(await db.rows('SELECT registration_found, matched_registration_id FROM listings_active_with_registration')).toEqual([
      { registration_found: false, matched_registration_id: 'STR1' },
    ]);
  });

  it('gives way to an id on file once the listing shows one', async () => {
    const db = await houses(null);
    await match(db, 1, 'STR1');
    await assignDwellings(db, '2026-12-01');
    await list(db, '2026-12-02', [{ listingId: 11n, registrationId: 'STR2' }]);
    await assignDwellings(db, '2026-12-02');
    expect(await matched(db)).toEqual([]);
    expect(await placement(db)).toEqual([{ rule: 'printed_id@1', address: '2 A ST' }]);
  });

  it('is undone by a later is_not, and replaced by a later match', async () => {
    const db = await houses(null);
    await match(db, 1, 'STR1');
    await match(db, 2, 'STR2');
    expect(await matched(db)).toEqual([{ listing_id: '11', registration_id: 'STR2' }]);
    await match(db, 3, 'STR2', 'is_not');
    expect(await matched(db)).toEqual([{ listing_id: '11', registration_id: 'STR1' }]);
  });
});
