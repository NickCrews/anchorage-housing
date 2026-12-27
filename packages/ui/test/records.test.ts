/** The record pages, tables, filters and charts, over the made-up city. */
import { beforeAll, describe, expect, it } from 'vitest';

import { DEFAULT_ASSUMPTIONS } from '@anchorage-housing/booking-model/assumptions';
import { REGISTRATION_COUNTS } from '@anchorage-housing/booking-model/listings';
import type { Database } from '@anchorage-housing/db/database';

import { DASHBOARDS } from '../src/dashboards/dashboards';
import { binsOf, countSql, extentSql, figureSql, filledSql, histogramSql, topValuesSql, type Extent } from '../src/queries/charts';
import { predicateSql, type Filters, type Narrowing } from '../src/queries/filters';
import { linksOf, linksSql } from '../src/queries/links';
import { prepareNames } from '../src/queries/names';
import { cardCountsSql, evidenceSql, labelsSql, listingEarningsSql, movedSql, nearby, PARCELS, placedWhere, recordSql, recordsTable } from '../src/queries/profile';
import { buildRecordEstimates, prepareRecords } from '../src/queries/records';
import { listingsByDaySql, SUPPLY_SUMMARY_SQL } from '../src/queries/story/supply';
import { RECORDS, RECORD_TYPES, type RecordType } from '../src/records/types';
import { ACME, ANN, HOME_1, HOME_2, PARCEL_1, PARCEL_2, PARCEL_3, RUNS, seedCity } from './city';
import { day, openSite, type Site } from './site';

let site: Site;
beforeAll(async () => {
  site = await openSite(async (db: Database, dir: string) => {
    await seedCity(db, dir);
    await db.run(`INSERT INTO curated_former_ids (former_id, linked_id) VALUES ('psnmanualformer', '${ANN}')`);
  });
  await prepareNames(site);
  await prepareRecords(site, DEFAULT_ASSUMPTIONS);
});

const record = (type: RecordType, id: string) => site.one(recordSql(type, id));

describe('a record', () => {
  it('has a row for every column its page and table show', async () => {
    for (const type of RECORD_TYPES) {
      const columns = await site.rows<{ name: string }>(`SELECT column_name AS name FROM duckdb_columns() WHERE table_name = '${recordsTable(type)}' AND database_name = current_database()`);
      const { columns: shown, details = [] } = RECORDS[type];
      expect(columns.map((c) => c.name), type).toEqual(expect.arrayContaining([...shown, ...details].map((c) => c.key)));
    }
  });

  it('is linked to the records it is about', async () => {
    expect(await record('listing', '10')).toMatchObject({ registration: 'Registered', dwelling_ids: [HOME_1], owned_by: [ANN], host_id: '1', address: '1 MAIN ST' });
    expect(await record('registration', 'STR2')).toMatchObject({ is_active: true, listing_ids: ['20'], dwelling_ids: [HOME_2], parcel_id: PARCEL_2 });
    expect(await record('host', '2')).toMatchObject({ active_listings: 3, listing_ids: ['20', '21'], hosted_by: [] });
    expect(await record('company', ACME)).toMatchObject({ owner_ids: [ANN], parcel_ids: [PARCEL_2], owned_listing_ids: ['20'], hosted_listing_ids: ['30'] });
    expect(await record('person', ANN)).toMatchObject({ owner_of_ids: [ACME], parcel_ids: [PARCEL_1], hosted_listing_ids: ['10'] });
  });

  it("says whether the owner lives there from either kind of homeowner's exemption", async () => {
    const lives = async (id: string) => (await record('parcel', id)).owner_lives_there;
    expect([await lives(PARCEL_1), await lives(PARCEL_2), await lives(PARCEL_3)]).toEqual(['Owner lives there', null, 'Owner lives there']);
  });

  it("gives a dwelling its parcel's homeowner exemption, of either kind", async () => {
    const rows = await site.rows<{ parcel_id: string; dwelling: boolean; parcel: boolean }>(
      `SELECT DISTINCT d.parcel_id, d.has_homeowner_exemption AS dwelling, p.has_homeowner_exemption AS parcel
       FROM records_dwellings d JOIN records_parcels p ON p.id = d.parcel_id ORDER BY 1`,
    );
    expect(rows).toEqual([
      { parcel_id: PARCEL_1, dwelling: true, parcel: true },
      { parcel_id: PARCEL_2, dwelling: false, parcel: false },
      { parcel_id: PARCEL_3, dwelling: true, parcel: true },
    ]);
  });

  it('counts a place in the Muni as one, however small', async () => {
    // Its tax bills go to Bird Creek.
    expect(await record('listing', '20')).toMatchObject({ owner_kind: 'Company', owner_mailing: 'In the Muni', owner_lives_there: 'Owner may live elsewhere' });
  });

  it('shows the same earnings on its page, in its table and by month', async () => {
    const { revenue, nights_booked, nightly_price } = await record('listing', '10');
    const november = (await site.read(listingEarningsSql('10', 'middle'))).find((m) => m.month === day('2026-11-01'))!;
    expect(nightly_price).toBe(100);
    expect(revenue).toBe(Math.round(november.value));
    expect(november.value).toBeCloseTo(100 * Number(nights_booked));
    expect(november.low).toBeLessThanOrEqual(november.value);
    expect(november.high).toBeGreaterThanOrEqual(november.value);
    expect(await site.read(listingEarningsSql('not a number', 'middle'))).toEqual([]);
  });

  it('follows the model the reader chooses', async () => {
    const before = (await record('listing', '10')).revenue as number;
    try {
      await buildRecordEstimates(site, { ...DEFAULT_ASSUMPTIONS, model: 'low' });
      expect((await record('listing', '10')).revenue).toBeLessThan(before);
    } finally {
      await buildRecordEstimates(site, DEFAULT_ASSUMPTIONS);
    }
    expect((await record('listing', '10')).revenue).toBe(before);
  });

  it('is found by an id it used to have', async () => {
    expect(await site.one(movedSql('person', 'psnmanualformer')!)).toEqual({ type: 'person', id: ANN });
    expect(await site.one(movedSql('dwelling', 'dwllisting10')!)).toEqual({ type: 'dwelling', id: HOME_1 });
    expect(await site.one(movedSql('dwelling', 'dwlregistrationSTR2')!)).toEqual({ type: 'dwelling', id: HOME_2 });
    expect(await site.one(movedSql('dwelling', `dwlparcel${PARCEL_3}_A`)!)).toEqual({ type: 'parcel', id: PARCEL_3 });
    expect(movedSql('listing', '10')).toBeNull();
  });

  it('is a host for each co-host, who may host nothing', async () => {
    expect(await record('listing', '30')).toMatchObject({ host_id: '3', cohost_ids: ['2', 'profile950'], cohosted_by: [ACME] });
    expect(await record('host', 'profile950')).toMatchObject({ label: 'Pat', only_cohosts: true, is_active: true, active_listings: 1, listing_ids: [], cohosted_listing_ids: ['30'], hosted_by: [ACME] });
    expect(await record('host', '2')).toMatchObject({ only_cohosts: false, listing_ids: ['20', '21'], cohosted_listing_ids: ['30'] });
    expect(await record('company', ACME)).toMatchObject({ host_ids: ['profile950'], hosted_listing_ids: ['30'] });
    expect((await site.read(evidenceSql(ACME))).find((e) => e.source === 'cohosts')).toMatchObject({ name: 'Pat', keys: ['profile950'] });
  });

  it('names on its badge whom it stands for', async () => {
    const labels = await site.read(labelsSql(['host:1', 'host:3', 'host:profile950']));
    expect(Object.fromEntries(labels.map((l) => [l.label, l.members]))).toEqual({ 'Host 1': [ANN], 'Host 3': [], Pat: [ACME] });
  });

  it('is named on its badge', async () => {
    const labels = await site.read(labelsSql(['listing:21', `person_or_org:${ACME}`, "listing:it's nobody"]));
    expect(labels.toSorted((a, b) => a.label.localeCompare(b.label))).toMatchObject([
      { label: 'Acme LLC', kind: 'company', members: [ANN], member_roles: ['owner'] },
      { label: 'Listing 21', detail: '1 bd', active: true },
    ]);
  });

  it('says which names were taken for someone', async () => {
    expect((await site.read(evidenceSql(ANN))).map((e) => [e.source, e.name, e.keys])).toEqual([
      ['hosts', 'Host 1', ['1']],
      ['property_parcels', 'SMITH ANN', [PARCEL_1]],
    ]);
  });
});

describe('what is nearby', () => {
  const at = (type: RecordType, where: string) => site.rows<{ id: string }>(`SELECT id FROM ${recordsTable(type)} WHERE ${placedWhere(type, where)} ORDER BY id`);

  it('is what else is in the dwelling, then what else is on the parcel', async () => {
    const own = nearby([HOME_1], PARCELS.of('dwelling', [HOME_1]));
    expect(await at('listing', own.sameDwelling)).toEqual([{ id: '10' }]);
    expect(await at('registration', own.sameParcel)).toEqual([]);
    // With no dwelling known, everything on the parcel is.
    const none = nearby([], PARCELS.of('registration', ['STR1']));
    expect(await at('listing', none.sameDwelling)).toEqual([]);
    expect(await at('listing', none.sameParcel)).toEqual([{ id: '10' }]);
    expect(await at('dwelling', nearby([], PARCELS.one(null)).sameParcel)).toEqual([]);
  });

  it('is counted by type', async () => {
    const counts = await site.read(cardCountsSql([{ type: 'listing', where: 'true' }, { type: 'registration', where: placedWhere('registration', `parcel_id = '${PARCEL_3}'`) }]));
    expect(counts).toEqual(expect.arrayContaining([{ type: 'listing', n: 4 }, { type: 'registration', n: 1 }]));
  });
});

describe('why two records are linked', () => {
  const ways = async (from: [Parameters<typeof linksSql>[0]['type'], string], to: [Parameters<typeof linksSql>[0]['type'], string]) =>
    (await site.read(linksSql({ type: from[0], id: from[1] }, { type: to[0], id: to[1] }))).map((row) => linksOf(row).map((l) => l.basis));

  it('is the link a source gives', async () => {
    expect(await ways(['listing', '10'], ['host', '1'])).toEqual([['names_host']]);
    expect(await ways(['person', ANN], ['company', ACME])).toEqual([['member_of']]);
  });

  it('goes through other records, nearest first', async () => {
    expect((await ways(['listing', '10'], ['registration', 'STR1'])).slice(0, 2)).toEqual([['shows_number'], ['shown', 'address']]);
    expect(await ways(['listing', '10'], ['person', ANN])).toEqual([['shown', 'one_unit', 'name'], ['names_host', 'name']]);
  });

  it('goes from a listing to whom a co-host is through the co-host', async () => {
    expect(await ways(['listing', '30'], ['company', ACME])).toEqual([['names_cohost', 'name']]);
  });

  it('reads the same backwards', async () => {
    expect(await ways(['person', ANN], ['listing', '10'])).toEqual([['name', 'one_unit', 'shown'], ['name', 'names_host']]);
  });

  it('is nothing for records that are not', async () => {
    expect(await ways(['listing', '10'], ['registration', 'STR2'])).toEqual([]);
  });
});

describe('filters', () => {
  const source = (type: RecordType) => ({ columns: [...RECORDS[type].columns], idKey: 'id', labelKey: 'label' });
  const narrowed = async (type: RecordType, narrowing: Partial<Narrowing>, except = {}) => {
    const where = predicateSql(source(type), { filters: {}, search: '', bounds: null, linked: null, ...narrowing }, except);
    return (await site.rows<{ id: string }>(`SELECT id FROM ${recordsTable(type)} WHERE ${where} ORDER BY id`)).map((r) => r.id);
  };
  const listings = (filters: Filters) => narrowed('listing', { filters });

  it('keep rows with one of the values, or none', async () => {
    expect(await listings({ registration: { op: 'in', values: ['Registered', 'Id not on file'] } })).toEqual(['10', '20', '30']);
    expect(await listings({ registration_id: { op: 'in', values: [null] } })).toEqual(['21']);
    expect(await listings({ registration: { op: 'in', values: [] } })).toEqual([]);
  });

  it('find linked records by their names', async () => {
    expect(await listings({ owned_by: { op: 'contains', text: 'acme' } })).toEqual(['20']);
    expect(await listings({ host_id: { op: 'contains', text: 'Host 2' } })).toEqual(['20', '21']);
    // No one is matched to this owner, so the name on the parcel stands for them.
    expect(await narrowed('parcel', { filters: { owned_by: { op: 'contains', text: 'roe' } } })).toEqual([PARCEL_3]);
    expect(await listings({ label: { op: 'contains', text: "it's" } })).toEqual([]);
  });

  it('search listings by the names of their hosts and co-hosts', async () => {
    expect(await narrowed('listing', { search: 'pat' })).toEqual(['30']);
    // Host 2 hosts two of them and co-hosts the third.
    expect(await narrowed('listing', { search: 'host 2' })).toEqual(['20', '21', '30']);
    expect(await narrowed('listing', { search: 'nobody' })).toEqual([]);
  });

  it('keep a range, both ends included, and count links', async () => {
    expect(await listings({ last_seen_date: { op: 'range', min: '2026-12-02', max: '2026-12-02' } })).toHaveLength(4);
    expect(await listings({ last_seen_date: { op: 'range', min: '2026-12-03', max: null } })).toEqual([]);
    expect(await narrowed('host', { filters: { listing_ids: { op: 'range', min: 2, max: null } } })).toEqual(['2']);
  });

  it('keep rows with a value, and count a name with no match as one', async () => {
    expect(await listings({ owned_by: { op: 'filled', filled: true } })).toEqual(['10', '20']);
    expect(await narrowed('parcel', { filters: { owned_by: { op: 'filled', filled: false } } })).toEqual([]);
  });

  it('combine, and leave out what a chart asks them to', async () => {
    const filters: Filters = { registration: { op: 'in', values: ['Registered'] }, host_id: { op: 'contains', text: 'Host 2' } };
    expect(await narrowed('listing', { filters })).toEqual(['20']);
    expect(await narrowed('listing', { filters }, { column: 'registration' })).toEqual(['20', '21']);
    const elsewhere = { west: 0, east: 1, south: 0, north: 1 };
    expect(await narrowed('listing', { bounds: elsewhere })).toEqual([]);
    expect(await narrowed('listing', { bounds: elsewhere }, { bounds: true })).toHaveLength(4);
  });

  it("search the text columns, and follow one record's links", async () => {
    expect(await narrowed('parcel', { search: 'ACME' })).toEqual([PARCEL_2]);
    expect(await narrowed('listing', { linked: { type: 'host', id: '2', via: 'listing_ids' } })).toEqual(['20', '21']);
  });
});

describe('charts', () => {
  const columnOf = (type: RecordType, key: string) => RECORDS[type].columns.find((c) => c.key === key)!;
  const every = { table: 'records_listings', predicate: 'true' };

  it('count rows by value, saying how many more values there are', async () => {
    expect(await site.read(topValuesSql(columnOf('listing', 'registration'), every, 2))).toEqual([
      { v: 'Registered', n: 2, kinds: 3, total: 4 },
      { v: 'Id not on file', n: 1, kinds: 3, total: 4 },
    ]);
  });

  it('count rows with a value', async () => {
    expect(await site.one(filledSql(columnOf('listing', 'owned_by'), every))).toEqual({ n: 2, total: 4 });
    expect(await site.one(countSql({ ...every, predicate: `host_id = '2'` }))).toEqual({ n: 2 });
  });

  it('put every row in a bin, and mark the ones kept', async () => {
    const column = { key: 'x', label: 'X', kind: 'int' as const, help: '' };
    await site.run('CREATE OR REPLACE TABLE numbers AS SELECT unnest([1, 2, 2, 3, 9, 12, 500])::INTEGER AS x UNION ALL SELECT NULL');
    const extent: Extent = await site.one(extentSql(column, 'numbers'));
    const bins = binsOf(column, extent, 5, 10);
    expect(bins).toEqual({ lo: 0, step: 2, count: 6, capped: true });
    const rows = await site.read(histogramSql(column, 'numbers', bins, { kept: 'x < 10', own: 'x > 2' }));
    expect(rows.toSorted((a, b) => a.bin - b.bin)).toEqual([
      { bin: 0, every: 1, kept: 1, middle: 10.5 },
      { bin: 1, every: 3, kept: 3, middle: 10.5 },
      { bin: 4, every: 1, kept: 1, middle: 10.5 },
      { bin: 5, every: 2, kept: 0, middle: 10.5 },
    ]);
  });

  it('have one bin for each number of links', () => {
    const column = columnOf('host', 'listing_ids');
    expect(binsOf(column, { lo: 1, hi: 2, most: 2 }, 30)).toEqual({ lo: 0, step: 1, count: 3, capped: false });
    expect(binsOf(column, { lo: 0, hi: 90, most: 3 }, 30)).toEqual({ lo: 0, step: 1, count: 30, capped: true });
  });
});

describe('dashboards', () => {
  it('have a figure for each of their numbers', async () => {
    for (const { slug, preset } of DASHBOARDS) {
      for (const stat of preset?.stats ?? []) {
        const { n } = await site.one(figureSql(stat.sql, { table: recordsTable(stat.type), predicate: 'true' }));
        expect(n, `${slug}: ${stat.label}`).toEqual(expect.any(Number));
      }
    }
  });

  it('count registrations on listings as the report does', async () => {
    const listings = { table: recordsTable('listing'), predicate: 'true' };
    const count = async (condition: string) => (await site.one(figureSql(`count(*) FILTER (WHERE ${condition})`, listings))).n;
    const report = await site.one(SUPPLY_SUMMARY_SQL);
    expect(report).toEqual({ active: 4, entire: 4, registered: 2, noId: 1, exempt: 0, lodging: 0, matched: 0, registrations: 3, regsNotOnAirbnb: 1 });
    expect(await count(REGISTRATION_COUNTS.registered)).toBe(report.registered);
    expect(await count(REGISTRATION_COUNTS.showsNone)).toBe(report.noId);
  });
});

describe('the listings on each run', () => {
  it('are counted by day', async () => {
    await site.run(`CREATE OR REPLACE TABLE chosen AS SELECT listing_id::VARCHAR AS listing_id FROM est_listings`);
    const days = await site.read(listingsByDaySql({ table: 'chosen', predicate: `listing_id <> '30'` }));
    expect(days).toHaveLength(RUNS.length);
    expect(days[0]).toEqual({ day: day(RUNS[0]!), listings: 3, entire: 3 });
  });
});
