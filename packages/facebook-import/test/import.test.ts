import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';

import { connectTest, createTestDatabase } from '@anchorage-housing/db/testDatabase';
import { propertyParcels } from '@anchorage-housing/db/schema';
import { readReadings, writeReadings } from '@anchorage-housing/facebook-parser/readings';

import { cleanUpBundles, group, manifest, post, writeBundle } from '../../facebook-export/test/fixtures.ts';
import { geocodeSavedTables, loadFacebookTables, saveTables } from '../src/files.ts';
import { offerAddressQuery } from '../src/geocode.ts';
import { importFacebook } from '../src/import.ts';
import { checkAnswers, writeUnread } from '../src/readings.ts';
import { CABIN, CONDO, CONDO_UNIT, fixtureReadings, RENTAL } from './fixtureReadings.ts';

const roots: string[] = [mkdtempSync(join(tmpdir(), 'anchorage-housing-fb-readings-'))];
const readingsPath = join(roots[0]!, 'readings.jsonl');
writeFileSync(readingsPath, writeReadings(fixtureReadings));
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
  const dbPath = join(root, 'db.duckdb');
  await createTestDatabase(dbPath);
  return { archiveDir, dbPath };
}

const rental = post({ body: RENTAL });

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
      readingsPath,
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
    expect(asked).toEqual(['1234 Example St']);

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

    // A second import asks the geocoder nothing.
    asked.length = 0;
    expect(await importFacebook({ dbPath, readingsPath, archiveDir, importDate: '2026-12-07', geocode: { geocodeOne: async () => null, fetchCouncils: async () => [] } })).toBe(true);
    expect(asked).toEqual([]);
    const again = await connectTest(dbPath);
    try {
      expect(await again.rows('SELECT texts_parsed, parser FROM facebook_import_runs ORDER BY import_date DESC LIMIT 1')).toEqual([
        { texts_parsed: 1, parser: 'claude@1' },
      ]);
    } finally {
      again.close();
    }
  });

  it('writes nothing when a bundle fails validation', async () => {
    const bad = await writeBundle({ manifest: manifest({ spec_version: 99 }), postOccurrences: [rental] });
    const { archiveDir, dbPath } = await archiveWith([bad]);
    expect(await importFacebook({ dbPath, readingsPath, archiveDir, skipGeocoding: true })).toBe(false);
    const db = await connectTest(dbPath);
    try {
      expect(await db.count('SELECT count(*) FROM facebook_post_occurrences')).toBe(0);
      expect(await db.value('SELECT error_summary FROM facebook_import_runs')).toMatch(/failed validation/);
    } finally {
      db.close();
    }
  });
});

describe('unread posts', () => {
  it('are given to a reader once, and imported without offers until then', async () => {
    const unread = post({ facebook_id: '2000000000000002', body: 'Studio $800, or 1 bed $950. Both for rent in Muldoon' });
    const { archiveDir, dbPath } = await archiveWith([await writeBundle({ postOccurrences: [rental, unread], groups: [group()] })]);
    const path = join(archiveDir, 'readings.jsonl');
    cpSync(readingsPath, path);

    expect(await writeUnread(archiveDir, path)).toEqual(['001']);
    const batch = join(archiveDir, 'unread', '001');
    expect(readFileSync(`${batch}.txt`, 'utf8')).toBe(`=== POST 1 ===\n${unread.body}\n`);
    expect(await importFacebook({ dbPath, readingsPath: path, archiveDir, skipGeocoding: true })).toBe(true);

    writeFileSync(`${batch}.jsonl`, '{"n":1,"offers":[{"kind":"for_rent","beds":0,"rent":800},{"kind":"for_rent","beds":1,"rent":950}]}\n');
    await expect(writeUnread(archiveDir, path)).rejects.toThrow(/holds answers/);
    expect(checkAnswers(archiveDir, true, path)).toEqual(['1 of 1 posts read, 0 rejected, 0 suspect; added']);
    expect(existsSync(`${batch}.txt`)).toBe(false);
    expect(readReadings(readFileSync(path, 'utf8')).size).toBe(fixtureReadings.size + 1);
    expect(await writeUnread(archiveDir, path)).toEqual([]);

    const db = await connectTest(dbPath);
    try {
      expect(await db.rows('SELECT texts_parsed, offers_written FROM facebook_import_runs')).toEqual([{ texts_parsed: 1, offers_written: 1 }]);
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
    expect(await importFacebook({ dbPath, readingsPath, archiveDir, importDate: '2026-12-06', geocode, saveDir })).toBe(true);
    const imported = await contents(dbPath);
    expect(imported.offers).toHaveLength(1);
    expect(imported.geocodes).toHaveLength(1);

    const other = join(archiveDir, 'other.duckdb');
    await createTestDatabase(other);
    await loadFacebookTables({ dbPath: other, dir: saveDir });
    expect(await contents(other)).toEqual(imported);
    await loadFacebookTables({ dbPath: other, dir: saveDir });
    expect(await contents(other)).toEqual(imported);
  });

  it('geocodes the saved addresses without a match, and a load brings the match to a database that has the miss', async () => {
    const { archiveDir, dbPath } = await archiveWith([await writeBundle({ postOccurrences: [rental], groups: [group()] })]);
    const saveDir = join(archiveDir, 'saved');
    const miss = { geocodeOne: async () => null, fetchCouncils: async () => [] };
    await importFacebook({ dbPath, readingsPath, archiveDir, geocode: miss, saveDir });
    expect((await contents(dbPath)).geocodes).toMatchObject([{ matched_address: null }]);

    const scratch = join(archiveDir, 'scratch.duckdb');
    await createTestDatabase(scratch);
    await geocodeSavedTables({ dbPath: scratch, dir: saveDir, geocode });
    await loadFacebookTables({ dbPath, dir: saveDir });
    expect((await contents(dbPath)).geocodes).toMatchObject([{ address: '1234 Example St', matched_address: '1234 Example St, Anchorage, AK, 99501' }]);
  });

  it('refuses files whose posts are not the ones the import wrote', async () => {
    const { archiveDir, dbPath } = await archiveWith([await writeBundle({ postOccurrences: [rental], groups: [group()] })]);
    const saveDir = join(archiveDir, 'saved');
    await importFacebook({ dbPath, readingsPath, archiveDir, skipGeocoding: true });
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

describe('offerAddressQuery', () => {
  it('drops what the locator cannot read, and adds no town', () => {
    expect(offerAddressQuery('3701 Richmond Ave, Anchorage, AK 99508-1357, United States')).toBe('3701 Richmond Ave, Anchorage, AK 99508');
    expect(offerAddressQuery('160 Crystal Mountain Rd')).toBe('160 Crystal Mountain Rd');
  });
});

describe('facebook_offers_located', () => {
  /** The parcel columns for each rental address, at a building of two condos, 'A-01' and 'A-02'. */
  async function located(body: string, matchedAddress: string | null) {
    const { archiveDir, dbPath } = await archiveWith([await writeBundle({ postOccurrences: [post({ body })], groups: [group()] })]);
    const setup = await connectTest(dbPath);
    const condo = { parcelAddress: '500 EXAMPLE ST', parcelType: 'CONDO', totalLivingUnits: 1, scrapeDate: '2026-12-01', yearBuilt: 1980 };
    await setup.appendRows(propertyParcels, [
      { ...condo, parcelId: '1', condoUnitNumber: 'A-01', appraisedTotalValue: 100000, appraisedLandValue: 0, appraisedBuildingValue: 100000 },
      { ...condo, parcelId: '2', condoUnitNumber: 'A-02', appraisedTotalValue: 200000, appraisedLandValue: 0, appraisedBuildingValue: 200000 },
    ]);
    setup.close();
    const geocodeOne = async () => (matchedAddress ? { matchedAddress, lat: 61.2, lng: -149.9, score: 100, matchType: 'PointAddress' } : null);
    await importFacebook({ dbPath, readingsPath, archiveDir, geocode: { geocodeOne, fetchCouncils: async () => [] } });
    const db = await connectTest(dbPath);
    try {
      return await db.rows('SELECT parcel_match, parcel_id, parcel_appraised_total_value, parcels_at_address::INTEGER AS parcels_at_address, community_council FROM facebook_offers_located');
    } finally {
      db.close();
    }
  }

  it("matches a condo by the post's unit, however either writes it", async () => {
    expect(await located(CONDO_UNIT, '500 Example St, Anchorage, AK, 99501')).toEqual([
      { parcel_match: 'unit', parcel_id: '2', parcel_appraised_total_value: 200000, parcels_at_address: 2, community_council: null },
    ]);
  });

  it("gives a condo without a unit its building's median", async () => {
    expect(await located(CONDO, '500 Example St, Anchorage, AK, 99501')).toEqual([
      { parcel_match: 'building', parcel_id: null, parcel_appraised_total_value: 150000, parcels_at_address: 2, community_council: null },
    ]);
  });

  it('puts an offer that says only Girdwood in its council', async () => {
    expect(await located(CABIN, null)).toEqual([
      { parcel_match: null, parcel_id: null, parcel_appraised_total_value: null, parcels_at_address: null, community_council: 'Girdwood' },
    ]);
  });

  it('takes the most repeated amount as the rent asked, not a total or a fee', async () => {
    const { archiveDir, dbPath } = await archiveWith([await writeBundle({ postOccurrences: [post({ body: CABIN })], groups: [group()] })]);
    await importFacebook({ dbPath, readingsPath, archiveDir, skipGeocoding: true });
    const db = await connectTest(dbPath);
    try {
      await db.run('DELETE FROM facebook_offer_prices');
      await db.run(`INSERT INTO facebook_offer_prices (post_occurrence_id, offer_index, price_index, amount, role, period)
        SELECT post_occurrence_id, 0, p.i, p.amount, 'rent', 'month' FROM facebook_offers, (VALUES (0, 1250), (1, 1250), (2, 250), (3, 3750)) p(i, amount)`);
      expect(await db.rows('SELECT asking_monthly_rent, asking_sale_price FROM facebook_offers_located')).toEqual([{ asking_monthly_rent: 1250, asking_sale_price: null }]);
    } finally {
      db.close();
    }
  });
});
