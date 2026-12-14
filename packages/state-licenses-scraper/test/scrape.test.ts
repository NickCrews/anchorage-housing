/** The state business license scrape against a fake ArcGIS layer. No network. */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { connect } from '@anchorage-housing/db/connect';
import type { FetchJson } from '@anchorage-housing/muni-gis-client/arcgis';

import { MIN_LICENSES } from '../src/checks.ts';
import { scrapeStateLicenses } from '../src/scrape.ts';

const temporary: string[] = [];
afterEach(async () => {
  for (const dir of temporary.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function dbPath(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-state-licenses-'));
  temporary.push(dir);
  return join(dir, 'db.duckdb');
}

/** 2026-12-01 08:00 UTC: midnight in Anchorage. */
const ISSUED_MS = Date.UTC(2026, 11, 1, 8);

function feature(i: number) {
  return {
    attributes: {
      OBJECTID: i + 1,
      LicenseNumber: String(1_000_000 + i),
      Owners: i === 0 ? 'Christina  Hardman; Jerry Hardman;' : `OWNER ${i}, LLC`,
      BusinessName: `Business ${i}`,
      Status: 'Active',
      IssueDate: ISSUED_MS,
      RenewDate: null,
      ExpireDate: ISSUED_MS,
      PhysicalLine1: '118 Lindblad Ave',
      PhysicalLine2: ' ',
      PhysicalCity: 'Girdwood',
      PhysicalState: 'AK',
      PhysicalZipOut: '99587',
      PhysicalCountry: 'UNITED STATES',
      MailingLine1: 'PO Box 1029',
      MailingLine2: null,
      MailingCity: 'Girdwood',
      MailingState: 'AK',
      MailingZipOut: '99587',
      MailingCountry: 'UNITED STATES',
      CommunityName: 'Girdwood',
    },
    geometry: { x: -149.16, y: 60.96 },
  };
}

/** A layer of `count` licenses, paged by `resultOffset`/`resultRecordCount`. */
function fakeLayer(count: number, mutate: (f: ReturnType<typeof feature>) => void = () => {}): FetchJson {
  const features = Array.from({ length: count }, (_, i) => feature(i));
  features.forEach(mutate);
  return async (url) => {
    const params = new URL(url).searchParams;
    if (params.get('returnCountOnly') === 'true') return { count: features.length };
    const offset = Number(params.get('resultOffset'));
    const size = Number(params.get('resultRecordCount'));
    const page = features.slice(offset, offset + size);
    return { features: page, exceededTransferLimit: offset + size < features.length };
  };
}

describe('scrapeStateLicenses', () => {
  it('replaces the table with the layer and logs the run', async () => {
    const path = await dbPath();
    expect(await scrapeStateLicenses({ dbPath: path, scrapeDate: '2026-12-14', fetchJson: fakeLayer(MIN_LICENSES) })).toBe(true);
    // A second scrape replaces rather than appends.
    expect(await scrapeStateLicenses({ dbPath: path, scrapeDate: '2026-12-15', fetchJson: fakeLayer(MIN_LICENSES + 1) })).toBe(true);
    const db = await connect(path);
    try {
      expect(await db.count('SELECT count(*) FROM state_business_licenses')).toBe(MIN_LICENSES + 1);
      const [first] = await db.rows(
        "SELECT * FROM state_business_licenses WHERE license_number = '1000000'",
      );
      expect(first).toMatchObject({
        owners: 'Christina  Hardman; Jerry Hardman;',
        issue_date: '2026-12-01',
        renew_date: null,
        physical_line2: null,
        mailing_line1: 'PO Box 1029',
        lat: 60.96,
        lng: -149.16,
        scrape_date: '2026-12-15',
      });
      expect(await db.count('SELECT count(*) FROM state_business_license_scrape_runs WHERE licenses_written IS NOT NULL')).toBe(2);
    } finally {
      db.close();
    }
  });

  it('leaves the table as it was when the layer is short or has duplicates', async () => {
    const path = await dbPath();
    expect(await scrapeStateLicenses({ dbPath: path, scrapeDate: '2026-12-14', fetchJson: fakeLayer(MIN_LICENSES) })).toBe(true);
    expect(await scrapeStateLicenses({ dbPath: path, scrapeDate: '2026-12-15', fetchJson: fakeLayer(10) })).toBe(false);
    const duplicate = fakeLayer(MIN_LICENSES, (f) => {
      if (f.attributes.OBJECTID === 2) f.attributes.LicenseNumber = '1000000';
    });
    expect(await scrapeStateLicenses({ dbPath: path, scrapeDate: '2026-12-16', fetchJson: duplicate })).toBe(false);
    const db = await connect(path);
    try {
      expect(await db.count('SELECT count(*) FROM state_business_licenses')).toBe(MIN_LICENSES);
      expect(await db.count("SELECT count(*) FROM state_business_licenses WHERE scrape_date = '2026-12-14'")).toBe(MIN_LICENSES);
      expect(await db.count('SELECT count(*) FROM state_business_license_scrape_runs WHERE error_summary IS NOT NULL')).toBe(2);
    } finally {
      db.close();
    }
  });

  it('logs a failed fetch', async () => {
    const path = await dbPath();
    const failing: FetchJson = async () => {
      throw new Error('boom');
    };
    expect(await scrapeStateLicenses({ dbPath: path, scrapeDate: '2026-12-14', fetchJson: failing })).toBe(false);
    const db = await connect(path);
    try {
      const [run] = await db.rows<{ error_summary: string }>('SELECT error_summary FROM state_business_license_scrape_runs');
      expect(run?.error_summary).toContain('boom');
    } finally {
      db.close();
    }
  });
});
