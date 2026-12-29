/** Which parcels `combineOwners` gives one owner, by each of its rules. No network. */

import { mkdir, rm } from 'node:fs/promises';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { Database } from '@anchorage-housing/db/database';

import { initFiles } from '../src/files.ts';
import { loadNames } from '../src/load.ts';

import { id, link, openEmpty, person, REVIEW, write } from './facts.ts';

let dir: string;
let db: Database;

beforeAll(async () => {
  ({ dir, db } = await openEmpty());
});

beforeEach(async () => {
  for (const table of ['property_parcels', 'state_entities', 'state_entity_officials']) await db.run(`DELETE FROM ${table}`);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir);
  await initFiles(dir);
});

afterAll(async () => {
  db.close();
  await rm(dir, { recursive: true, force: true });
});

const text = (value: string | null) => (value === null ? 'NULL' : `'${value.replaceAll("'", "''")}'`);

const parcel = (parcelId: string, owner: string, address: string, units = 1, landUse = 'Apartments - Garden') =>
  db.run(`INSERT INTO property_parcels (parcel_id, owner_name, owner_address, owner_zip, total_living_units, land_use, valid_from, scrape_date)
    VALUES ('${parcelId}', ${text(owner)}, ${text(address)}, '99501', ${units}, '${landUse}', '2026-01-01', '2026-01-01')`);

const company = (number: string, name: string, mail: string | null = null, type = 'Limited Liability Company') =>
  db.run(`INSERT INTO state_entities (entity_number, legal_name, entity_type, mailing_line1, mailing_zip, scrape_date) VALUES ('${number}', ${text(name)}, '${type}', ${text(mail)}, '99501', '2026-01-01')`);

const official = (parent: string, first: string | null, last: string, title = 'Member') =>
  db.run(`INSERT INTO state_entity_officials (parent_entity_number, official_first_name, official_last_or_entity_name, official_title, scrape_date)
    VALUES ('${parent}', ${text(first)}, ${text(last)}, '${title}', '2026-01-01')`);

interface Combined {
  parcels: string[];
  name: string;
  kinds: string[];
  rules: string[];
}
async function combined(): Promise<Combined[]> {
  await loadNames(db, dir);
  return db.rows<Combined>(`SELECT list(parcel_id ORDER BY parcel_id) AS parcels, any_value(combined_owner_name) AS name,
      list_sort(list_distinct(list(owner_kind))) AS kinds, list_sort(list_distinct(flatten(list(rules)))) AS rules
    FROM derived_combined_owners GROUP BY combined_owner_id ORDER BY 1`);
}
const sets = async () => (await combined()).map((c) => c.parcels);

describe('names', () => {
  it("joins a company's name at any address, but a person's only when it is long or the address is the same", async () => {
    await parcel('1', 'BIRCH HOMES LLC', '1 A ST');
    await parcel('2', 'Birch Homes, L.L.C.', '2 B ST');
    await parcel('3', 'SMITH JOHN', '3 C ST');
    await parcel('4', 'SMITH JOHN', '4 D ST');
    await parcel('5', 'SMITH JOHN', '3 C ST');
    await parcel('6', 'LEE ANN MARIE & BO', '5 E ST');
    await parcel('7', 'LEE ANN MARIE & BO', '6 F ST');
    expect(await sets()).toEqual([['1', '2'], ['3', '5'], ['4'], ['6', '7']]);
  });

  it('joins names that begin alike at one address', async () => {
    await parcel('1', 'LEE ANN & BO', '1 A ST');
    await parcel('2', 'LEE ANN M', '1 A ST');
    await parcel('3', 'LEE CY', '1 A ST');
    await parcel('4', 'ALDER POINT INVESTMENTS JEWEL', '2 B ST');
    await parcel('5', 'ALDER POINT INVESTMENTS LLC', '2 B ST');
    await parcel('6', 'ALDER POINT INVESTMENTS EAST LLC', '3 C ST');
    expect(await sets()).toEqual([['1', '2'], ['3'], ['4', '5'], ['6']]);
  });

  it('takes an address many share for nobody’s, and leaves out a parcel with no owner named', async () => {
    await parcel('1', 'SMITH JOHN', '1 A ST');
    await parcel('2', 'SMITH JOHN', '1 A ST');
    await parcel('3', 'OWNER OF RECORD', '1 A ST');
    await write(dir, { mailDrops: [{ addressKey: '1 A ST 99501', ...REVIEW }] } as never);
    expect(await sets()).toEqual([['1'], ['2']]);
  });

  it('joins what a reviewer linked to one person', async () => {
    await parcel('1', 'SMITH JOHN', '1 A ST');
    await parcel('2', 'SMITH JON', '2 B ST');
    await write(dir, { people: [person(1, 'John Smith')], nameLinks: [link('JOHN SMITH', '', id('psn', 1)), link('JON SMITH', '', id('psn', 1))] });
    expect(await combined()).toMatchObject([{ parcels: ['1', '2'], rules: ['linked'] }]);
  });
});

describe('State filings', () => {
  it('joins companies with a company above them in common, and names the owner after it', async () => {
    await parcel('1', 'BIRCH LLC', '1 A ST', 10);
    await parcel('2', 'SPRUCE LLC', '2 B ST', 20);
    await company('10', 'Birch, LLC');
    await company('20', 'Spruce, LLC');
    await company('30', 'Middle, LLC');
    await company('40', 'Top Holdings, LLC');
    await official('10', null, 'Top Holdings LLC');
    await official('20', null, 'Middle LLC');
    await official('30', null, 'Top Holdings LLC');
    expect(await combined()).toEqual([{ parcels: ['1', '2'], name: 'Top Holdings, LLC', kinds: ['company'], rules: ['state_filing'] }]);
  });

  it('does not join by a limited partner, a manager or a registered agent', async () => {
    await parcel('1', 'BIRCH LP', '1 A ST');
    await parcel('2', 'SPRUCE LP', '2 B ST');
    await company('10', 'Birch LP', null, 'Limited Partnership');
    await company('20', 'Spruce LP', null, 'Limited Partnership');
    for (const title of ['Limited Partner', 'Manager', 'Registered Agent']) for (const number of ['10', '20']) await official(number, null, 'Investor Fund LLC', title);
    expect(await sets()).toEqual([['1'], ['2']]);
  });

  it("joins a company to its member's own parcels only where the mail is the same", async () => {
    await parcel('1', 'BIRCH LLC', '1 A ST');
    await parcel('2', 'LEE ANN M & BO', '1 A ST');
    await parcel('3', 'LEE ANN', '9 Z ST');
    await company('10', 'Birch, LLC');
    await official('10', 'Ann', 'Lee');
    expect(await sets()).toEqual([['1', '2'], ['3']]);
  });

  it('finds the filing of a name the Muni cut short, unless two could be it', async () => {
    await parcel('1', 'BIRCH POINT INVESTMENTS IT LLC'.slice(0, 30), '1 A ST');
    await parcel('2', 'SPRUCE CREEK HEALTH HOLDINGS L', '2 B ST');
    await parcel('3', 'TOP LLC', '3 C ST');
    await parcel('4', 'ALDER VALLEY REAL ESTATE INVES', '4 D ST');
    await company('20', 'Spruce Creek Health Holdings, LLC');
    await company('30', 'Top, LLC');
    await company('41', 'Alder Valley Real Estate Investments, LLC');
    await company('42', 'Alder Valley Real Estate Investors, LLC');
    for (const number of ['20', '41', '42']) await official(number, null, 'Top LLC');
    expect(await sets()).toEqual([['1'], ['2', '3'], ['4']]);
  });
});

describe('a shared office', () => {
  const offices = async (joined: number, others: number) => {
    await company('90', 'Top, LLC');
    for (let n = 1; n <= joined; n++) {
      await parcel(`1${n}`, `JOINED ${n}X LLC`, '1 A ST');
      await company(`5${n}`, `Joined ${n}X, LLC`);
      await official(`5${n}`, null, 'Top LLC');
    }
    for (let n = 1; n <= others; n++) await parcel(`2${n}`, `OTHER ${n}Y LLC`, '1 A ST');
  };
  it('joins the companies there when most have one owner', async () => {
    await offices(4, 2);
    expect(await sets()).toEqual([['11', '12', '13', '14', '21', '22']]);
  });
  it('joins none when most do not', async () => {
    await offices(3, 3);
    expect(await sets()).toEqual([['11', '12', '13'], ['21'], ['22'], ['23']]);
  });
});

describe('the kind and the name', () => {
  it('tells people, trusts, companies, nonprofits and governments apart', async () => {
    await parcel('1', 'SMITH JOHN', '1 A ST');
    await parcel('2', 'SMITH FAMILY TRUST', '2 B ST');
    await parcel('3', 'BIRCH LLC', '3 C ST');
    await parcel('4', 'HELPING HANDS INC', '4 D ST');
    await parcel('5', 'STATE OF ALASKA', '5 E ST');
    await company('10', 'Helping Hands, Inc.', null, 'Nonprofit Corporation');
    expect((await combined()).map((c) => c.kinds)).toEqual([['person'], ['trust'], ['company'], ['nonprofit'], ['government']]);
  });

  it('gives what a nonprofit holds through companies its kind and name', async () => {
    await parcel('1', 'BIRCH LP', '1 A ST', 10);
    await parcel('2', 'HELPING HANDS INC % SMITH JOHN', '2 B ST', 1);
    await company('10', 'Birch LP', null, 'Limited Partnership');
    await company('20', 'Helping Hands Inc', null, 'Nonprofit Corporation');
    await official('10', null, 'Helping Hands Inc', 'General Partner');
    expect(await combined()).toMatchObject([{ parcels: ['1', '2'], name: 'HELPING HANDS INC', kinds: ['nonprofit'] }]);
  });

  it('does not name an owner after one of two companies that share its parcels', async () => {
    await parcel('1', 'BIRCH LLC', '1 A ST', 10);
    await company('10', 'Birch, LLC');
    await official('10', null, 'North LLC');
    await official('10', null, 'South LLC');
    expect(await combined()).toMatchObject([{ name: 'BIRCH LLC' }]);
  });
});
