/** A duplex for the tests of unnamed dwellings, and what they read of it. */

import type { Database } from '@anchorage-housing/db/database';

import { assignDwellings } from '../src/assign.ts';
import { freshDb, parcel, register } from './seed.ts';

export const DUPLEX = '00200200000';

/** The dwellings on DUPLEX: id, address, and whether only the count says it exists. */
export const onDuplex = (db: Database) =>
  db.rows<{ dwelling_id: string; address: string; counted_only: boolean }>(
    `SELECT dwelling_id, address, counted_only FROM dwellings WHERE parcel_id = '${DUPLEX}' ORDER BY counted_only, address, dwelling_id`,
  );
export const addresses = async (db: Database) => (await onDuplex(db)).map((d) => (d.counted_only ? 'unnamed' : d.address));
export const ids = async (db: Database) => (await onDuplex(db)).map((d) => d.dwelling_id).sort();
export const setUnits = (db: Database, units: number) => db.run(`UPDATE property_parcels SET total_living_units = ${units} WHERE parcel_id = '${DUPLEX}'`);
export const conflicts = (db: Database) => db.rows<{ kind: string }>("SELECT DISTINCT kind FROM dwelling_conflicts ORDER BY 1");

/** A registration for unit `unit` of the duplex. */
export const registerUnit = (db: Database, n: number, unit: string) => register(db, n, `STR${n}`, `200 B ST, Unit:APT ${unit}, ANCHORAGE, AK 99501`, DUPLEX);

/** The duplex with `units` living units, after a first run. */
export async function duplex(units = 2): Promise<Database> {
  const db = await freshDb();
  await parcel(db, DUPLEX, '200 B ST', units);
  await assignDwellings(db, '2026-12-01');
  return db;
}
