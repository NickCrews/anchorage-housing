/** The resolver over parcels, license page reads, listing observations and reviewed facts seeded directly. */

import { describe, expect, it } from 'vitest';

import type { Database } from '@anchorage-housing/db/database';
import {
  curatedDwellings,
  curatedListingCampsites,
  curatedListingDwellings,
  curatedListingRegistrations,
  curatedLodgingDecisions,
  curatedLodgings,
  curatedRegistrationDwellings,
} from '@anchorage-housing/db/schema';

import { resolveDwellings } from '../src/resolve.ts';
import { freshDb, list, parcel, register } from './seed.ts';

const HOUSE = '00100100000';
const DUPLEX = '00200200000';
const TODAY = '2026-12-01';
const by = { decidedOn: TODAY, decidedBy: 'nick', note: 'why' };

const links = (db: Database) =>
  db.rows<{ record: string; dwelling_id: string; rule: string }>(
    `SELECT CASE WHEN source = 'parcel' THEN 'parcel' ELSE source_id END AS record, dwelling_id, rule FROM dwelling_links ORDER BY source, source_id, dwelling_id`,
  );
const link = (record: string, dwelling_id: string, rule: string) => ({ record, dwelling_id, rule });
const addresses = async (db: Database) =>
  Object.fromEntries((await db.rows<{ dwelling_id: string; address: string }>('SELECT dwelling_id, address FROM dwellings')).map((d) => [d.dwelling_id, d.address]));

/** A house at 100 A ST and a duplex at 200 B ST. */
async function town(): Promise<Database> {
  const db = await freshDb();
  await parcel(db, HOUSE, '100 A ST', 1);
  await parcel(db, DUPLEX, '200 B ST', 2);
  return db;
}

const onDuplex = (db: Database, n: number, address: string) => register(db, n, `STR${n}`, `${address}, ANCHORAGE, AK 99501`, DUPLEX);
const placeRegistration = (db: Database, registrationId: string, parcelId: string, unit: string | null) =>
  db.appendRows(curatedRegistrationDwellings, [{ ...by, registrationId, parcelId, unit }]);
const placeListing = (db: Database, listingId: bigint, parcelId: string, unit: string | null) =>
  db.appendRows(curatedListingDwellings, [{ ...by, listingId, parcelId, unit }]);
const cover = (db: Database, listingId: bigint, registrationId: string, verdict: 'is' | 'is_not') =>
  db.appendRows(curatedListingRegistrations, [{ ...by, listingId, registrationId, verdict }]);

describe('parcels', () => {
  it('with one living unit are a dwelling, and others only count theirs', async () => {
    const db = await town();
    expect(await resolveDwellings(db)).toEqual({ dwellings: 1, links: 1 });
    expect(await links(db)).toEqual([link('parcel', `dwlparcel${HOUSE}`, 'parcel')]);
    expect(await db.rows('SELECT parcel_id, dwellings, dwellings_identified, dwellings_unidentified FROM parcel_dwellings ORDER BY 1')).toEqual([
      { parcel_id: HOUSE, dwellings: 1, dwellings_identified: 1, dwellings_unidentified: 0 },
      { parcel_id: DUPLEX, dwellings: 2, dwellings_identified: 0, dwellings_unidentified: 2 },
    ]);
  });

  it('with one living unit are none besides the labelled ones on them, unless a reviewer says so', async () => {
    const db = await town();
    await register(db, 1, 'STR1', '100 A ST, ANCHORAGE, AK 99501', HOUSE);
    await placeRegistration(db, 'STR1', HOUSE, 'LOFT');
    await resolveDwellings(db);
    expect(await links(db)).toEqual([link('STR1', `dwlparcel${HOUSE}_LOFT`, 'reviewed')]);

    await db.appendRows(curatedDwellings, [{ ...by, parcelId: HOUSE, unit: null }]);
    await resolveDwellings(db);
    expect(await links(db)).toEqual([link('parcel', `dwlparcel${HOUSE}`, 'reviewed'), link('STR1', `dwlparcel${HOUSE}_LOFT`, 'reviewed')]);
    expect(await addresses(db)).toEqual({ [`dwlparcel${HOUSE}`]: '100 A ST', [`dwlparcel${HOUSE}_LOFT`]: '100 A ST #LOFT' });
  });
});

describe('recorded dwellings', () => {
  it("with the unit of a parcel that is one dwelling are that dwelling", async () => {
    const db = await freshDb();
    await parcel(db, HOUSE, '100 A ST UNIT S', 1);
    await db.appendRows(curatedDwellings, [{ ...by, parcelId: HOUSE, unit: 'S' }]);
    await resolveDwellings(db);
    expect(await links(db)).toEqual([link('parcel', `dwlparcel${HOUSE}`, 'reviewed')]);
  });
});

describe('registrations', () => {
  it('are for the one dwelling of their parcel, else for the unit they give, whichever way it is written', async () => {
    const db = await town();
    await register(db, 1, 'STR1', '100 A Street, Unit 7, Anchorage AK 99501', HOUSE);
    await onDuplex(db, 2, '200 B ST, Unit:APT 1');
    await onDuplex(db, 3, '200 B St #1, Bedroom 2');
    await onDuplex(db, 4, '200 B ST, Unit:APT 2');
    await resolveDwellings(db);
    expect((await links(db)).slice(1)).toEqual([
      link('STR1', `dwlparcel${HOUSE}`, 'address'),
      link('STR2', `dwlparcel${DUPLEX}_1`, 'address'),
      link('STR3', `dwlparcel${DUPLEX}_1`, 'address'),
      link('STR4', `dwlparcel${DUPLEX}_2`, 'address'),
    ]);
    expect(await db.rows("SELECT room FROM dwelling_links WHERE source_id = 'STR3'")).toEqual([{ room: '2' }]);
    expect((await addresses(db))[`dwlparcel${DUPLEX}_2`]).toBe('200 B ST #2');
  });

  it('without a unit share one dwelling, named after the first of them', async () => {
    const db = await town();
    await onDuplex(db, 1, '200 B ST');
    await onDuplex(db, 2, '200 B ST');
    await resolveDwellings(db);
    expect((await links(db)).slice(1)).toEqual([link('STR1', 'dwlregistrationSTR1', 'address'), link('STR2', 'dwlregistrationSTR1', 'address')]);
  });

  it('at another street than their parcel carry it in the label', async () => {
    const db = await town();
    await onDuplex(db, 1, '10 C ST, Unit:APT 1');
    await resolveDwellings(db);
    expect(await addresses(db)).toMatchObject({ [`dwlparcel${DUPLEX}_10-C-ST-1`]: '10 C ST #1' });
  });

  it('whose license names no parcel are placed by address, or grouped by it when no parcel is there', async () => {
    const db = await town();
    await register(db, 1, 'STR1', '100 A ST, ANCHORAGE, AK 99501', null);
    await register(db, 2, 'STR2', '200 B ST, Unit:APT 1, ANCHORAGE, AK 99501', null);
    await register(db, 3, 'STR3', '9 Z ST, ANCHORAGE, AK 99501', null);
    await register(db, 4, 'STR4', '9 Z ST, ANCHORAGE, AK 99501', null);
    await resolveDwellings(db);
    expect((await links(db)).slice(1).map((l) => l.dwelling_id)).toEqual([
      `dwlparcel${HOUSE}`,
      `dwlparcel${DUPLEX}_1`,
      'dwlregistrationSTR3',
      'dwlregistrationSTR3',
    ]);
  });

  it('move with their address and give the same links on every run', async () => {
    const db = await town();
    await register(db, 1, 'STR1', '9 Z ST, ANCHORAGE, AK 99501', null);
    await resolveDwellings(db);
    const before = await links(db);
    await resolveDwellings(db);
    expect(await links(db)).toEqual(before);
    await db.run("UPDATE muni_license_page_reads SET locations = [{'label': 'Address', 'value': '100 A ST, ANCHORAGE, AK 99501', 'link': NULL}]");
    await resolveDwellings(db);
    expect((await links(db)).at(-1)).toEqual(link('STR1', `dwlparcel${HOUSE}`, 'address'));
  });
});

describe('reviewed registrations', () => {
  it('leave the others at their address together', async () => {
    const db = await town();
    for (const n of [1, 2, 3, 4]) await onDuplex(db, n, '200 B ST');
    await placeRegistration(db, 'STR1', DUPLEX, 'UPSTAIRS');
    await placeRegistration(db, 'STR2', DUPLEX, null);
    await resolveDwellings(db);
    expect((await links(db)).slice(1)).toEqual([
      link('STR1', `dwlparcel${DUPLEX}_UPSTAIRS`, 'reviewed'),
      link('STR2', 'dwlregistrationSTR2', 'reviewed'),
      link('STR3', 'dwlregistrationSTR3', 'address'),
      link('STR4', 'dwlregistrationSTR3', 'address'),
    ]);
    expect(await db.rows("SELECT decided_by, note FROM dwelling_links WHERE source_id = 'STR1'")).toEqual([{ decided_by: 'nick', note: 'why' }]);
  });

  it('on a street of their own show it as their address', async () => {
    const db = await town();
    await onDuplex(db, 1, '200 B ST');
    await placeRegistration(db, 'STR1', DUPLEX, '202 B ST STUDIO');
    await resolveDwellings(db);
    expect(await addresses(db)).toMatchObject({ [`dwlparcel${DUPLEX}_202-B-ST-STUDIO`]: '202 B ST #STUDIO' });
  });
});

describe('listings', () => {
  it('are in the dwelling of the registration they show, else in one of their own', async () => {
    const db = await town();
    await register(db, 1, 'STR1', '100 A ST, ANCHORAGE, AK 99501', HOUSE);
    await list(db, TODAY, [
      { listingId: 11n, registrationId: 'STR1' },
      { listingId: 12n, registrationId: 'STR999' },
      { listingId: 13n, registrationId: null },
    ]);
    await resolveDwellings(db);
    expect((await links(db)).slice(0, 3)).toEqual([
      link('11', `dwlparcel${HOUSE}`, 'shown'),
      link('12', 'dwllisting12', 'alone'),
      link('13', 'dwllisting13', 'alone'),
    ]);
  });

  it('follow a reviewer on which registration covers them', async () => {
    const db = await town();
    await register(db, 1, 'STR1', '100 A ST, ANCHORAGE, AK 99501', HOUSE);
    await onDuplex(db, 2, '200 B ST, Unit:APT 1');
    await list(db, TODAY, [
      { listingId: 11n, registrationId: 'STR1' },
      { listingId: 12n, registrationId: 'STR1' },
    ]);
    await cover(db, 11n, 'STR2', 'is');
    await cover(db, 12n, 'STR1', 'is_not');
    await resolveDwellings(db);
    expect((await links(db)).slice(0, 2)).toEqual([link('11', `dwlparcel${DUPLEX}_1`, 'matched'), link('12', 'dwllisting12', 'alone')]);
  });

  it('are where a reviewer puts them, in several dwellings if need be', async () => {
    const db = await town();
    await list(db, TODAY, [11n, 12n, 13n].map((listingId) => ({ listingId, registrationId: null })));
    await placeListing(db, 11n, HOUSE, null);
    await placeListing(db, 12n, DUPLEX, null);
    await placeListing(db, 13n, DUPLEX, 'A');
    await placeListing(db, 13n, DUPLEX, 'B');
    await resolveDwellings(db);
    expect((await links(db)).slice(0, 4)).toEqual([
      link('11', `dwlparcel${HOUSE}`, 'reviewed'),
      link('12', 'dwllisting12', 'reviewed'),
      link('13', `dwlparcel${DUPLEX}_A`, 'reviewed'),
      link('13', `dwlparcel${DUPLEX}_B`, 'reviewed'),
    ]);
    expect((await addresses(db)).dwllisting12).toBe('200 B ST');
  });

  it('on several parcels have a dwelling on each', async () => {
    const db = await town();
    const other = '00300300000';
    await parcel(db, other, '300 C ST', 3);
    await list(db, TODAY, [{ listingId: 11n, registrationId: null }]);
    await placeListing(db, 11n, DUPLEX, null);
    await placeListing(db, 11n, other, null);
    await resolveDwellings(db);
    expect((await links(db)).slice(0, 2)).toEqual([link('11', `dwllisting11_${DUPLEX}`, 'reviewed'), link('11', `dwllisting11_${other}`, 'reviewed')]);
  });

  it('placed on a parcel without a unit take it from their registration there', async () => {
    const db = await town();
    await onDuplex(db, 1, '200 B ST, Unit:APT 1');
    await list(db, TODAY, [{ listingId: 11n, registrationId: 'STR1' }]);
    await placeListing(db, 11n, DUPLEX, null);
    await resolveDwellings(db);
    expect((await links(db))[0]).toEqual(link('11', `dwlparcel${DUPLEX}_1`, 'reviewed'));
  });

  it('are linked once to a dwelling that two facts lead to', async () => {
    const db = await town();
    await onDuplex(db, 1, '200 B ST, Unit:APT 1');
    await list(db, TODAY, [{ listingId: 11n, registrationId: 'STR1' }]);
    await placeListing(db, 11n, DUPLEX, null);
    await placeListing(db, 11n, DUPLEX, '1');
    await resolveDwellings(db);
    expect((await links(db)).filter((l) => l.record === '11')).toEqual([link('11', `dwlparcel${DUPLEX}_1`, 'reviewed')]);
  });

  describe('of something that is not a dwelling', () => {
    const lodgingId = 'lodAAAAAAAAAAAAAAAAAAAAAA';
    const hotel = (db: Database, parcelId: string) =>
      db.appendRows(curatedLodgings, [{ lodgingId, name: 'Moose Hotel', lodgingKind: 'hotel', parcelId, decidedOn: TODAY, decidedBy: 'nick', evidence: 'land use' }]);
    const kinds = (db: Database, of: 'listing' | 'registration') =>
      db.rows(`SELECT ${of}_id::VARCHAR AS id, kind FROM ${of}_non_dwellings ORDER BY 1`);

    it('have none in a lodging a reviewer named, and nor does its parcel', async () => {
      const db = await town();
      await hotel(db, HOUSE);
      await list(db, TODAY, [{ listingId: 11n, registrationId: null }]);
      await db.appendRows(curatedLodgingDecisions, [{ ...by, seq: 1, source: 'listing', sourceId: '11', verdict: 'is', lodgingId }]);
      await resolveDwellings(db);
      expect(await links(db)).toEqual([]);
    });

    it('have none when registered at a lodging, by its parcel or its address', async () => {
      const db = await town();
      await hotel(db, HOUSE);
      const [{ parcel_address: address } = { parcel_address: '' }] = await db.rows<{ parcel_address: string }>(`SELECT parcel_address FROM property_parcels WHERE parcel_id = '${HOUSE}'`);
      await register(db, 1, 'STR20260001', address, HOUSE);
      await register(db, 2, 'STR20260002', `${address}, ANCHORAGE, AK 99501`, null);
      await list(db, TODAY, [{ listingId: 11n, registrationId: 'STR20260001' }, { listingId: 12n, registrationId: 'STR20260002' }]);
      await resolveDwellings(db);
      expect(await links(db)).toEqual([]);
      expect(await kinds(db, 'listing')).toEqual([{ id: '11', kind: 'lodging' }, { id: '12', kind: 'lodging' }]);
      expect(await kinds(db, 'registration')).toEqual([{ id: 'STR20260001', kind: 'lodging' }, { id: 'STR20260002', kind: 'lodging' }]);
    });

    it('have the dwelling a reviewer gave a registration at a lodging’s parcel', async () => {
      const db = await town();
      await hotel(db, HOUSE);
      await register(db, 1, 'STR20260001', '1 ELM ST', HOUSE);
      await list(db, TODAY, [{ listingId: 11n, registrationId: 'STR20260001' }]);
      await db.appendRows(curatedRegistrationDwellings, [{ ...by, registrationId: 'STR20260001', parcelId: HOUSE, unit: 'CABIN' }]);
      await resolveDwellings(db);
      expect((await links(db)).map((l) => l.record)).toEqual(['11', 'STR20260001']);
    });

    it('have none in an RV or tent, unless a reviewer says it is not one', async () => {
      const db = await town();
      await register(db, 1, 'STR20260001', '1 ELM ST', null);
      await list(db, TODAY, [
        { listingId: 11n, registrationId: 'STR20260001', buildingType: 'RV' },
        { listingId: 12n, registrationId: null, buildingType: 'TENT' },
        { listingId: 13n, registrationId: null, buildingType: 'HOUSE' },
      ]);
      await db.appendRows(curatedListingCampsites, [
        { ...by, listingId: 12n, verdict: 'is_not' },
        { ...by, listingId: 13n, verdict: 'is' },
      ]);
      await resolveDwellings(db);
      expect((await links(db)).map((l) => l.record)).toEqual(['12', 'parcel']);
      expect(await kinds(db, 'registration')).toEqual([{ id: 'STR20260001', kind: 'campsite' }]);
    });
  });
});

describe('the living units of a parcel', () => {
  it('are none on bare land, and at a lodging only its owner’s home', async () => {
    const db = await freshDb();
    await parcel(db, '00300300000', '3 ELM ST', 1, { landUse: 'Vacant Land', buildingValue: 0 });
    await parcel(db, '00300400000', '4 ELM ST', 1, { landUse: 'Vacant Land' });
    await parcel(db, '00300500000', '5 ELM ST', 4);
    await parcel(db, '00300600000', '6 ELM ST', 4, { exemptions: 'PRIMARY RES' });
    for (const [n, parcelId] of ['00300500000', '00300600000'].entries())
      await db.appendRows(curatedLodgings, [
        { lodgingId: `lod${String(n).repeat(22)}`, name: 'Inn', lodgingKind: 'inn', parcelId, decidedOn: TODAY, decidedBy: 'nick', evidence: 'land use' },
      ]);
    expect(await db.rows('SELECT parcel_id, living_units::INTEGER AS units FROM parcel_dwellings ORDER BY 1')).toEqual([
      { parcel_id: '00300300000', units: 0 },
      { parcel_id: '00300400000', units: 1 },
      { parcel_id: '00300500000', units: 0 },
      { parcel_id: '00300600000', units: 1 },
    ]);
  });
});

describe('a run that fails', () => {
  it('leaves the links as they were and logs why', async () => {
    const db = await town();
    await resolveDwellings(db);
    const before = await links(db);
    await db.run('DROP TABLE curated_dwellings');
    await expect(resolveDwellings(db)).rejects.toThrow(/curated_dwellings/);
    expect(await links(db)).toEqual(before);
    expect(await db.rows('SELECT dwellings, links, error_summary IS NOT NULL AS failed FROM dwelling_resolve_runs ORDER BY failed')).toEqual([
      { dwellings: 1, links: 1, failed: false },
      { dwellings: null, links: null, failed: true },
    ]);
  });
});
