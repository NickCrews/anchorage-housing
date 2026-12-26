import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';

import { connectTest } from '@anchorage-housing/db/testDatabase';
import { propertyParcels } from '@anchorage-housing/db/schema';
import { rulesParser } from '@anchorage-housing/facebook-parser/rules';

import { cleanUpBundles, group, manifest, post, writeBundle } from '../../facebook-export/test/fixtures.ts';
import { loadFacebookTables, saveTables } from '../src/files.ts';
import { importFacebook } from '../src/import.ts';

const roots: string[] = [];
afterEach(cleanUpBundles);
afterAll(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })));

async function archiveWith(bundles: string[]): Promise<{ archiveDir: string; dbPath: string }> {
  const root = mkdtempSync(join(tmpdir(), 'anchorage-housing-fb-import-'));
  roots.push(root);
  const archiveDir = join(root, 'archive');
  bundles.forEach((dir, i) => {
    mkdirSync(join(archiveDir, 'exports'), { recursive: true });
    cpSync(dir, join(archiveDir, 'exports', `bundle-${i}`), { recursive: true });
  });
  return { archiveDir, dbPath: join(root, 'db.duckdb') };
}

const rental = post({ body: 'House for rent, 3 bed 2 bath, $2,100/mo. 1234 Example St, Anchorage' });

describe('importFacebook', () => {
  it('writes the tables, geocodes the rental, and matches its parcel', async () => {
    const { archiveDir, dbPath } = await archiveWith([await writeBundle({ postOccurrences: [rental], groups: [group()] })]);
    const setup = await connectTest(dbPath);
    await setup.appendRows(propertyParcels, [
      { parcelId: '00100100000', parcelAddress: '1234 EXAMPLE ST', parcelType: 'RESIDENTIAL', totalLivingUnits: 1, scrapeDate: '2026-12-01', appraisedTotalValue: 400000 },
    ]);
    setup.close();

    const asked: string[] = [];
    const ok = await importFacebook({
      dbPath,
      parser: rulesParser,
      archiveDir,
      importDate: '2026-12-06',
      geocode: {
        geocodeOne: async (address) => {
          asked.push(address);
          return { matchedAddress: '1234 Example St, Anchorage, AK, 99501', lat: 61.2, lng: -149.9, score: 100, matchType: 'PointAddress' };
        },
        fetchCouncils: async () => [],
      },
    });
    expect(ok).toBe(true);
    expect(asked).toEqual(['1234 Example St, Anchorage, AK']);

    const db = await connectTest(dbPath);
    try {
      expect(await db.count('SELECT count(*) FROM facebook_post_occurrences')).toBe(1);
      expect(
        await db.rows("SELECT offer_kind, bedrooms, address, geocoded_lat, parcel_id, parcel_appraised_total_value FROM facebook_offers_located"),
      ).toEqual([
        { offer_kind: 'for_rent', bedrooms: 3, address: '1234 Example St', geocoded_lat: 61.2, parcel_id: '00100100000', parcel_appraised_total_value: 400000 },
      ]);
      expect(await db.rows('SELECT post_occurrences_written, offers_written, texts_parsed, error_summary FROM facebook_import_runs')).toEqual([
        { post_occurrences_written: 1, offers_written: 1, texts_parsed: 1, error_summary: null },
      ]);
    } finally {
      db.close();
    }

    // A second import reads the parse from the cache and asks the geocoder nothing.
    asked.length = 0;
    expect(await importFacebook({ dbPath, parser: rulesParser, archiveDir, importDate: '2026-12-07', geocode: { geocodeOne: async () => null, fetchCouncils: async () => [] } })).toBe(true);
    expect(asked).toEqual([]);
    const again = await connectTest(dbPath);
    try {
      expect(await again.rows('SELECT texts_parsed, texts_from_cache FROM facebook_import_runs ORDER BY import_date DESC LIMIT 1')).toEqual([
        { texts_parsed: 0, texts_from_cache: 1 },
      ]);
    } finally {
      again.close();
    }
  });

  it('writes nothing when a bundle fails validation', async () => {
    const bad = await writeBundle({ manifest: manifest({ spec_version: 99 }), postOccurrences: [rental] });
    const { archiveDir, dbPath } = await archiveWith([bad]);
    expect(await importFacebook({ dbPath, parser: rulesParser, archiveDir, skipGeocoding: true })).toBe(false);
    const db = await connectTest(dbPath);
    try {
      expect(await db.count('SELECT count(*) FROM facebook_post_occurrences')).toBe(0);
      expect(await db.value('SELECT error_summary FROM facebook_import_runs')).toMatch(/failed validation/);
    } finally {
      db.close();
    }
  });
});

describe('saved tables', () => {
  const geocode = {
    geocodeOne: async () => ({ matchedAddress: '1234 Example St, Anchorage, AK, 99501', lat: 61.2, lng: -149.9, score: 100, matchType: 'PointAddress' }),
    fetchCouncils: async () => [],
  };

  async function contents(dbPath: string) {
    const db = await connectTest(dbPath);
    try {
      return {
        offers: await db.rows('SELECT * FROM facebook_offers_located'),
        prices: await db.rows('SELECT * FROM facebook_offer_prices ORDER BY ALL'),
        geocodes: await db.rows('SELECT * FROM muni_address_geocodes'),
        runs: await db.rows('SELECT * FROM facebook_import_runs'),
      };
    } finally {
      db.close();
    }
  }

  it('loads into another database what the import wrote, once', async () => {
    const { archiveDir, dbPath } = await archiveWith([await writeBundle({ postOccurrences: [rental], groups: [group()] })]);
    const saveDir = join(archiveDir, 'saved');
    expect(await importFacebook({ dbPath, parser: rulesParser, archiveDir, importDate: '2026-12-06', geocode, saveDir })).toBe(true);
    const imported = await contents(dbPath);
    expect(imported.offers).toHaveLength(1);
    expect(imported.geocodes).toHaveLength(1);

    const other = join(archiveDir, 'other.duckdb');
    await loadFacebookTables({ dbPath: other, dir: saveDir });
    expect(await contents(other)).toEqual(imported);
    await loadFacebookTables({ dbPath: other, dir: saveDir });
    expect(await contents(other)).toEqual(imported);
  });

  it('refuses files whose posts are not the ones the import wrote', async () => {
    const { archiveDir, dbPath } = await archiveWith([await writeBundle({ postOccurrences: [rental], groups: [group()] })]);
    const saveDir = join(archiveDir, 'saved');
    await importFacebook({ dbPath, parser: rulesParser, archiveDir, skipGeocoding: true });
    const before = await contents(dbPath);
    const db = await connectTest(dbPath);
    try {
      await db.run('UPDATE facebook_import_runs SET post_occurrences_written = 2');
      await saveTables(db, saveDir);
      await db.run('UPDATE facebook_import_runs SET post_occurrences_written = 1');
    } finally {
      db.close();
    }
    await expect(loadFacebookTables({ dbPath, dir: saveDir })).rejects.toThrow(/hold 1 posts, but their import wrote 2/);
    expect(await contents(dbPath)).toEqual(before);
  });
});
