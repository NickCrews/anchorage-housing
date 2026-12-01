import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { pgTable } from 'drizzle-orm/pg-core';
import { afterEach, describe, expect, it } from 'vitest';

import { bigint, day, varcharList } from '../src/columns.ts';
import { connect } from '../src/connect.ts';
import type { Database } from '../src/database.ts';
import { muniLicensePageReads, airbnbListingPhotos, muniStrRegistryRuns } from '../src/schema.ts';

const temporary: string[] = [];
const open: Database[] = [];

afterEach(async () => {
  for (const db of open.splice(0)) db.close();
  for (const dir of temporary.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function freshDb(): Promise<Database> {
  const dir = await mkdtemp(join(tmpdir(), 'anchorage-str-db-'));
  temporary.push(dir);
  const db = await connect(join(dir, 't.duckdb'));
  open.push(db);
  return db;
}

describe('appendRows', () => {
  it('writes dates, lists and structs of dates', async () => {
    const db = await freshDb();
    await db.appendRows(muniLicensePageReads, [
      {
        cityviewLicenseId: 13966,
        scrapeDate: '2026-09-14',
        licenseId: 'LC260500349',
        locations: [{ label: 'Property', value: '00123456789', link: null }],
        issuances: [
          {
            type: 'Registration',
            issued_date: '2026-05-01',
            expires_date: null,
            status: 'Issued',
            number: 'STR20260309',
          },
        ],
        submittals: [{ name: '1 Private Detective 10/13/2026', type: 'Private Detective', date: '2026-10-13', status: 'Pending' }],
      },
    ]);

    expect(await db.rows('SELECT * FROM muni_license_page_reads')).toEqual([
      {
        cityview_license_id: 13966,
        scrape_date: '2026-09-14',
        license_id: 'LC260500349',
        business_name: null,
        license_type: null,
        status: null,
        description: null,
        locations: [{ label: 'Property', value: '00123456789', link: null }],
        issuances: [
          {
            type: 'Registration',
            issued_date: '2026-05-01',
            expires_date: null,
            status: 'Issued',
            number: 'STR20260309',
          },
        ],
        submittals: [{ name: '1 Private Detective 10/13/2026', type: 'Private Detective', date: '2026-10-13', status: 'Pending' }],
      },
    ]);
  });

  it('writes naive UTC timestamps', async () => {
    const db = await freshDb();
    await db.appendRows(muniStrRegistryRuns, [
      { scrapeDate: '2026-09-14', runStartedAt: '2026-09-14 02:47:01', layerDataEditedAt: null },
    ]);

    expect(
      await db.rows(
        'SELECT run_started_at::VARCHAR AS started, layer_data_edited_at FROM muni_str_registry_runs',
      ),
    ).toEqual([{ started: '2026-09-14 02:47:01', layer_data_edited_at: null }]);
  });

  it('rejects a target with a different number of columns', async () => {
    const db = await freshDb();
    await db.run('DROP TABLE airbnb_listing_photos');
    await db.run('CREATE TABLE airbnb_listing_photos (listing_id BIGINT, photo_urls VARCHAR[])');

    await expect(
      db.appendRows(airbnbListingPhotos, [{ listingId: 1n, validFrom: '2026-09-14', photoUrls: [] }]),
    ).rejects.toThrow('`airbnb_listing_photos` has 2 columns; 3 are being appended');
  });
});

describe('createTempTable', () => {
  const staged = pgTable('stg', {
    listingId: bigint('listing_id').notNull(),
    nightDate: day('night_date'),
    urls: varcharList('urls'),
  });

  it('creates the declared columns, which appendRows and the query builder then use', async () => {
    const db = await freshDb();
    await db.createTempTable(staged);
    await db.appendRows(staged, [{ listingId: 1n, nightDate: '2026-09-14', urls: ['a.jpg'] }]);

    expect(
      await db.rows("SELECT column_name, data_type, is_nullable FROM duckdb_columns() WHERE table_name = 'stg'"),
    ).toEqual([
      { column_name: 'listing_id', data_type: 'BIGINT', is_nullable: false },
      { column_name: 'night_date', data_type: 'DATE', is_nullable: true },
      { column_name: 'urls', data_type: 'VARCHAR[]', is_nullable: true },
    ]);
    expect(await db.orm.select().from(staged)).toEqual([
      { listingId: 1n, nightDate: '2026-09-14', urls: ['a.jpg'] },
    ]);
  });

  it('replaces an earlier table of the same name', async () => {
    const db = await freshDb();
    await db.createTempTable(staged);
    await db.appendRows(staged, [{ listingId: 1n }]);
    await db.createTempTable(staged);

    expect(await db.orm.$count(staged)).toBe(0);
  });
});

describe('orm', () => {
  it('inserts through the same transaction as raw statements', async () => {
    const db = await freshDb();
    await expect(
      db.transaction(async () => {
        await db.orm.insert(muniStrRegistryRuns).values({
          scrapeDate: '2026-09-14',
          runStartedAt: '2026-09-14 02:47:01',
        });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    expect(await db.count('SELECT count(*) FROM muni_str_registry_runs')).toBe(0);
  });
});
