/** Unnamed dwellings when the Muni's count of a parcel's living units changes. */

import { describe, expect, it } from 'vitest';

import { assignDwellings, PARCEL_CHANGE_LIMIT } from '../src/assign.ts';
import { addresses, conflicts, duplex, DUPLEX, ids, onDuplex, registerUnit, setUnits } from './duplex.ts';
import { parcel } from './seed.ts';

describe('unnamed dwellings', () => {
  it('are added when the count goes up', async () => {
    const db = await duplex();
    const before = await ids(db);
    await setUnits(db, 3);
    expect(await assignDwellings(db, '2026-12-02')).toEqual({ minted: 1, assigned: 1, ended: 0 });
    expect(await ids(db)).toEqual(expect.arrayContaining(before));
  });

  it('are added beside the dwelling of a parcel that had one living unit', async () => {
    const db = await duplex(1);
    const [house] = await ids(db);
    await setUnits(db, 2);
    await assignDwellings(db, '2026-12-02');
    expect(await ids(db)).toContain(house);
    expect(await ids(db)).toHaveLength(2);
  });

  it('are retired when the count goes down, and come back when it goes up', async () => {
    const db = await duplex();
    await registerUnit(db, 1, 'A');
    await assignDwellings(db, '2026-12-02');
    const before = await ids(db);
    const retired = (await onDuplex(db)).find((d) => d.counted_only)!.dwelling_id;
    await setUnits(db, 1);
    expect(await assignDwellings(db, '2026-12-03')).toEqual({ minted: 0, assigned: 0, ended: 1 });
    expect(await addresses(db)).toEqual(['200 B ST #A']);
    expect(await db.rows('SELECT * FROM dwelling_redirects')).toEqual([{ dwelling_id: retired, redirect_to: null, reason: 'retired', parcel_id: DUPLEX }]);
    await setUnits(db, 2);
    expect(await assignDwellings(db, '2026-12-04')).toEqual({ minted: 0, assigned: 1, ended: 0 });
    expect(await ids(db)).toEqual(before);
  });

  it('leave a parcel flagged when more dwellings are registered than it counts', async () => {
    const db = await duplex();
    await registerUnit(db, 1, 'A');
    await registerUnit(db, 2, 'B');
    await assignDwellings(db, '2026-12-02');
    expect(await conflicts(db)).toEqual([]);
    await registerUnit(db, 3, 'C');
    await assignDwellings(db, '2026-12-03');
    expect(await addresses(db)).toEqual(['200 B ST #A', '200 B ST #B', '200 B ST #C']);
    expect(await conflicts(db)).toEqual([{ kind: 'parcel_over' }]);
  });

  it('are retired when the building is gone, and the registered dwelling is kept and flagged', async () => {
    const db = await duplex();
    await registerUnit(db, 1, 'A');
    await assignDwellings(db, '2026-12-02');
    await setUnits(db, 0);
    await assignDwellings(db, '2026-12-03');
    expect(await addresses(db)).toEqual(['200 B ST #A']);
    expect(await conflicts(db)).toEqual([{ kind: 'parcel_over' }]);
  });

  it('are retired with their parcel, and the parcels it becomes get their own', async () => {
    const db = await duplex();
    await db.run('DELETE FROM property_parcels');
    await parcel(db, '00200200101', '200 B ST #A', 1);
    await parcel(db, '00200200102', '200 B ST #B', 1);
    await assignDwellings(db, '2026-12-02');
    expect(await db.rows('SELECT address, parcel_id FROM dwellings ORDER BY 1')).toEqual([
      { address: '200 B ST #A', parcel_id: '00200200101' },
      { address: '200 B ST #B', parcel_id: '00200200102' },
    ]);
    expect(await db.rows("SELECT count(*)::INTEGER AS n FROM dwelling_redirects WHERE reason = 'retired'")).toEqual([{ n: 2 }]);
  });
});

describe('the check on large changes', () => {
  it('stops a run whose parcels add too many dwellings, changing nothing', async () => {
    const db = await duplex();
    const before = await ids(db);
    await setUnits(db, PARCEL_CHANGE_LIMIT + 3);
    await expect(assignDwellings(db, '2026-12-02')).rejects.toThrow(/would add 301 dwellings and retire 0 on 1 parcels.*00200200000/s);
    expect(await ids(db)).toEqual(before);
    await assignDwellings(db, '2026-12-02', { allowLargeChange: true });
    expect(await ids(db)).toHaveLength(PARCEL_CHANGE_LIMIT + 3);
  });

  it('stops a run whose parcels retire too many', async () => {
    const db = await duplex(PARCEL_CHANGE_LIMIT + 1);
    await setUnits(db, 0);
    await expect(assignDwellings(db, '2026-12-02')).rejects.toThrow(/add 0 dwellings and retire 301/);
  });

  it('lets the first run create every dwelling', async () => {
    expect(await ids(await duplex(PARCEL_CHANGE_LIMIT + 1))).toHaveLength(PARCEL_CHANGE_LIMIT + 1);
  });
});
