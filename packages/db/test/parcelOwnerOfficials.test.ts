import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { connectTest } from '../src/testDatabase.ts';
import type { Database } from '../src/database.ts';

let dir: string;
let db: Database;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'officials-'));
  db = await connectTest(join(dir, 'db.duckdb'));
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true });
});

const text = (value: string | null) => (value === null ? 'NULL' : `'${value}'`);

const parcel = (id: string, owner: string) =>
  db.run(`INSERT INTO property_parcels (parcel_id, owner_name, valid_from, scrape_date) VALUES ('${id}', '${owner}', '2026-01-01', '2026-01-01')`);

const company = (number: string, name: string, type = 'Limited Liability Company') =>
  db.run(`INSERT INTO state_entities (entity_number, legal_name, entity_type, scrape_date) VALUES ('${number}', '${name}', '${type}', '2026-01-01')`);

const official = (parent: string, first: string | null, last: string, title = 'Member', number: string | null = null) =>
  db.run(`INSERT INTO state_entity_officials
    (parent_entity_number, official_first_name, official_last_or_entity_name, official_title, official_entity_number, scrape_date)
    VALUES ('${parent}', ${text(first)}, '${last}', '${title}', ${text(number)}, '2026-01-01')`);

const officialsOf = (parcelId: string) =>
  db.rows(`SELECT official_name, filed_as_person, titles, through FROM parcel_owner_officials WHERE parcel_id = '${parcelId}' ORDER BY official_name`);

describe('parcel_owner_officials', () => {
  it("gives a company owner's members and managers, not its registered agent", async () => {
    await parcel('1', 'BIRCH HOMES L.L.C.');
    await company('10', 'Birch Homes, LLC');
    await official('10', 'Ann', 'Lee');
    await official('10', 'Ann', 'Lee', 'Manager');
    await official('10', 'Bo', 'Agent', 'Registered Agent');
    expect(await officialsOf('1')).toEqual([{ official_name: 'Ann Lee', filed_as_person: true, titles: ['Manager', 'Member'], through: [] }]);
  });

  it('follows parent companies by number or by name', async () => {
    await parcel('1', 'BIRCH HOMES LLC');
    await company('10', 'Birch Homes, LLC');
    await company('20', 'Spruce Holdings, LLC');
    await company('30', 'Alder Inc.', 'Business Corporation');
    await official('10', null, 'Spruce Holdings LLC');
    await official('20', null, 'Alder', 'Member', '30');
    await official('30', 'Cy', 'Dow', 'President');
    expect(await officialsOf('1')).toEqual([
      { official_name: 'Cy Dow', filed_as_person: true, titles: ['President'], through: ['Spruce Holdings LLC', 'Alder'] },
    ]);
  });

  it('ends at a parent company the filings do not have, and at a company that owns itself', async () => {
    await parcel('1', 'BIRCH HOMES LLC');
    await company('10', 'Birch Homes, LLC');
    await company('20', 'Spruce Holdings, LLC');
    await official('10', null, 'Delaware Parent LP');
    await official('10', null, 'Spruce Holdings, LLC');
    await official('20', null, 'Birch Homes, LLC');
    await official('20', 'Ann', 'Lee');
    expect(await officialsOf('1')).toEqual([
      { official_name: 'Ann Lee', filed_as_person: true, titles: ['Member'], through: ['Spruce Holdings, LLC'] },
      { official_name: 'Delaware Parent LP', filed_as_person: false, titles: ['Member'], through: [] },
    ]);
  });

  it('leaves out an owner whose name two companies have', async () => {
    await parcel('1', 'BIRCH HOMES LLC');
    await company('10', 'Birch Homes, LLC');
    await company('11', 'BIRCH HOMES LLC');
    await official('10', 'Ann', 'Lee');
    expect(await officialsOf('1')).toEqual([]);
  });

  it("does not count a business name registration as a second company of the owner's name", async () => {
    await parcel('1', 'BIRCH HOMES LLC');
    await company('10', 'Birch Homes, LLC');
    await company('11', 'Birch Homes LLC', 'Business Name Registration');
    await official('10', 'Ann', 'Lee');
    expect(await officialsOf('1')).toHaveLength(1);
  });
});

describe('entity_filings', () => {
  it("gives a company the filing with its name or with a name decided to be its, and a person none", async () => {
    await company('10', 'Birch Homes, LLC');
    await company('20', 'Spruce Holdings, LLC');
    await db.run(`INSERT INTO curated_entities (entity_id, kind, name) VALUES ('E1', 'company', 'BIRCH HOMES LLC'), ('E2', 'company', 'Spruce'), ('E3', 'person', 'Birch Homes LLC')`);
    await db.run(`INSERT INTO curated_entity_decisions (seq, decided_on, decided_by, name_key, address_key, verdict, entity_id)
      VALUES (1, '2026-01-01', 'test', 'HOLDINGS LLC SPRUCE', '', 'is', 'E2')`);
    expect(await db.rows('SELECT entity_id, entity_number FROM entity_filings ORDER BY 1')).toEqual([
      { entity_id: 'E1', entity_number: '10' },
      { entity_id: 'E2', entity_number: '20' },
    ]);
  });
});
