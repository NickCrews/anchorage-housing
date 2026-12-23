/** Unnamed dwellings: which parcels have them, and what claims them. */

import { describe, expect, it } from 'vitest';

import { curatedDwellingDecisions, curatedDwellings } from '@anchorage-housing/db/schema';

import { assignDwellings } from '../src/assign.ts';
import { newDwellingId } from '../src/ids.ts';
import { addresses, duplex, DUPLEX, ids, onDuplex, registerUnit } from './duplex.ts';
import { freshDb, list, parcel, register } from './seed.ts';

describe('unnamed dwellings', () => {
  it('stand for the living units of residential parcels only', async () => {
    const db = await freshDb();
    await parcel(db, '1', '1 A ST', 3, { parcelType: 'APARTMENT' });
    await parcel(db, '2', '2 A ST', 3, { parcelType: 'COMMERCIAL' });
    await parcel(db, '3', '3 A ST', 3, { parcelType: 'VACANT LAND' });
    await parcel(db, '4', '4 A ST', 1, { parcelType: 'COMMERCIAL' });
    await parcel(db, '5', '5 A ST', 0);
    await assignDwellings(db, '2026-12-01');
    expect(await db.rows('SELECT parcel_id, dwellings FROM parcel_dwellings ORDER BY 1')).toEqual([
      { parcel_id: '1', dwellings: 3 },
      { parcel_id: '2', dwellings: 0 },
      { parcel_id: '3', dwellings: 0 },
      { parcel_id: '4', dwellings: 1 },
      { parcel_id: '5', dwellings: 0 },
    ]);
  });

  it('are one for a condo or a house whose count is its development\'s', async () => {
    const db = await freshDb();
    await parcel(db, '1', '1 A ST #5', 200, { parcelType: 'CONDO', landUse: 'Condo (Fee simple)' });
    await parcel(db, '2', '2 A ST', 80, { landUse: 'Residential 1 Family' });
    await parcel(db, '3', '3 A ST', 2, { landUse: 'Residential 1 Family' });
    await assignDwellings(db, '2026-12-01');
    expect(await db.rows('SELECT parcel_id, living_units, dwellings FROM parcel_dwellings ORDER BY 1')).toEqual([
      { parcel_id: '1', living_units: 1, dwellings: 1 },
      { parcel_id: '2', living_units: 1, dwellings: 1 },
      { parcel_id: '3', living_units: 2, dwellings: 2 },
    ]);
  });

  it('are claimed by a registration, keeping the id and the total', async () => {
    const db = await duplex();
    const before = await ids(db);
    await registerUnit(db, 1, 'A');
    expect(await assignDwellings(db, '2026-12-02')).toEqual({ minted: 0, assigned: 1, ended: 0 });
    expect(await addresses(db)).toEqual(['200 B ST #A', 'unnamed']);
    expect(await ids(db)).toEqual(before);
  });

  it('are claimed one per unit, and a later registration for a unit joins it', async () => {
    const db = await duplex(4);
    await registerUnit(db, 1, 'A');
    await registerUnit(db, 2, 'B');
    await assignDwellings(db, '2026-12-02');
    await registerUnit(db, 3, 'A');
    await assignDwellings(db, '2026-12-03');
    expect(await addresses(db)).toEqual(['200 B ST #A', '200 B ST #B', 'unnamed', 'unnamed']);
    expect(await db.rows("SELECT registration_ids FROM dwellings WHERE unit = 'A'")).toEqual([{ registration_ids: ['STR1', 'STR3'] }]);
  });

  it('take the street their registration gives, when the parcel has another', async () => {
    const db = await duplex();
    await register(db, 1, 'STR1', '202 B ST, ANCHORAGE, AK 99501', DUPLEX);
    await assignDwellings(db, '2026-12-02');
    await register(db, 2, 'STR2', '202 B ST, ANCHORAGE, AK 99501', DUPLEX);
    await assignDwellings(db, '2026-12-03');
    expect(await addresses(db)).toEqual(['202 B ST', 'unnamed']);
  });

  it('go back to being unnamed when a decision moves the registration', async () => {
    const db = await duplex();
    await registerUnit(db, 1, 'B');
    await assignDwellings(db, '2026-12-02');
    await registerUnit(db, 2, 'BEE');
    await assignDwellings(db, '2026-12-03');
    const before = await ids(db);
    const [b] = await db.rows<{ dwelling_id: string }>("SELECT dwelling_id FROM dwellings WHERE unit = 'B'");
    await db.appendRows(curatedDwellingDecisions, [
      { seq: 1, decidedOn: '2026-12-04', decidedBy: 'nick', source: 'registration', sourceId: 'STR2', verdict: 'is', dwellingId: b!.dwelling_id, room: null, note: null },
    ]);
    await assignDwellings(db, '2026-12-04');
    expect((await onDuplex(db)).map((d) => d.counted_only)).toEqual([false, true]);
    expect(await ids(db)).toEqual(before);
  });

  it('are not claimed by a listing with no registration, but a person can link one', async () => {
    const db = await duplex();
    await list(db, '2026-12-02', [{ listingId: 11n, registrationId: null }]);
    await assignDwellings(db, '2026-12-02');
    expect(await addresses(db)).toEqual(['unnamed', 'unnamed']);
    const [first] = await onDuplex(db);
    await db.appendRows(curatedDwellingDecisions, [
      { seq: 1, decidedOn: '2026-12-03', decidedBy: 'nick', source: 'listing', sourceId: '11', verdict: 'is', dwellingId: first!.dwelling_id, room: null, note: null },
    ]);
    await assignDwellings(db, '2026-12-03');
    expect(await addresses(db)).toEqual(['200 B ST', 'unnamed']);
    expect(await db.rows('SELECT count(*)::INTEGER AS n FROM dwellings')).toEqual([{ n: 2 }]);
  });

  it('make room for a dwelling a person records on the parcel', async () => {
    const db = await duplex();
    await db.appendRows(curatedDwellings, [
      { dwellingId: newDwellingId(), createdOn: '2026-12-02', createdBy: 'nick', street: '200 B ST', unit: 'A', parcelId: DUPLEX, note: null },
    ]);
    await assignDwellings(db, '2026-12-02');
    expect(await addresses(db)).toEqual(['200 B ST #A', 'unnamed']);
  });

  it('stay when a decision says which dwelling the parcel is', async () => {
    const db = await duplex(3);
    const [first] = await onDuplex(db);
    await db.appendRows(curatedDwellingDecisions, [
      { seq: 1, decidedOn: '2026-12-02', decidedBy: 'nick', source: 'parcel', sourceId: DUPLEX, verdict: 'is', dwellingId: first!.dwelling_id, room: null, note: null },
    ]);
    const before = await ids(db);
    expect(await assignDwellings(db, '2026-12-02')).toEqual({ minted: 0, assigned: 0, ended: 0 });
    expect(await ids(db)).toEqual(before);
  });
});
