/**
 * An audit of the live downloads, through the scrape itself: it downloads
 * all four files into a scratch database, then checks the shape,
 * completeness and distribution of what was written. Stricter than the
 * scrape's checks in `checks.ts`, which only guard a single scrape against a
 * broken download: a failure here means the files changed in a way the
 * tables, their docs or their readers may not expect. Needs the network;
 * downloads about 115 MB.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { connectTest } from '@anchorage-housing/db/testDatabase';
import type { Database } from '@anchorage-housing/db/database';

import { addDays, todayUtc } from '@anchorage-housing/utils/dates';

import { scrapeStateBusiness } from '../src/scrape.ts';

let dir: string;
let db: Database;
let passed: boolean;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-state-business-live-'));
  const dbPath = join(dir, 'db.duckdb');
  passed = await scrapeStateBusiness({ dbPath });
  db = await connectTest(dbPath);
}, 600_000);

afterAll(async () => {
  db?.close();
  await rm(dir, { recursive: true, force: true });
});

/** The share of `table`'s rows where `condition` holds. */
async function share(table: string, condition: string): Promise<number> {
  return Number(await db.value(`SELECT avg(CASE WHEN ${condition} THEN 1.0 ELSE 0.0 END) FROM ${table}`));
}

async function distinct(table: string, column: string): Promise<string[]> {
  const rows = await db.rows<{ value: string | null }>(`SELECT DISTINCT ${column} AS value FROM ${table} ORDER BY 1`);
  return rows.map((row) => row.value ?? 'NULL');
}

describe('the live state business downloads', { tags: ['network'] }, () => {
  it('pass the scrape’s checks', () => {
    expect(passed).toBe(true);
  });

  it('hold licenses issued in the last few days', async () => {
    // On 2026-12-14 (UTC) the newest was issued 2026-12-13: a nightly export.
    const newest = await db.value('SELECT newest_license_issue_date FROM state_scrape_runs');
    expect(newest).toBeTypeOf('string');
    expect(newest! >= addDays(todayUtc(), -3)).toBe(true);
  });

  describe('state_business_licenses', () => {
    const table = 'state_business_licenses';

    it('holds 60,000 to 130,000 licenses, numbered in digits', async () => {
      // 99,871 on 2026-12-14. A third expire on 2026-12-31, so January may dip.
      const count = await db.count(`SELECT count(*) FROM ${table}`);
      expect(count).toBeGreaterThan(60_000);
      expect(count).toBeLessThan(130_000);
      expect(await share(table, "regexp_full_match(license_number, '\\d+')")).toBe(1);
    });

    it('lists active licenses only', async () => {
      expect(await distinct(table, 'status')).toEqual(['Active']);
    });

    it('includes businesses outside Alaska', async () => {
      // 12% on 2026-12-14: the ArcGIS layer left these out.
      const outside = await share(table, "physical_state IS DISTINCT FROM 'AK'");
      expect(outside).toBeGreaterThan(0.05);
      expect(outside).toBeLessThan(0.25);
    });

    it('names an owner, a business and both street lines on all but a handful', async () => {
      for (const column of ['owners', 'business_name', 'physical_line1', 'mailing_line1']) {
        expect(await share(table, `${column} IS NOT NULL`), column).toBeGreaterThan(0.999);
      }
    });

    it('has an expiry date on every license and an issue date on nearly all, in order', async () => {
      expect(await share(table, 'expire_date IS NOT NULL')).toBe(1);
      // 1,082 had none on 2026-12-14, licenses issued before the records were digitized.
      expect(await share(table, 'issue_date IS NOT NULL')).toBeGreaterThan(0.98);
      expect(await db.count(`SELECT count(*) FROM ${table} WHERE issue_date > expire_date`)).toBe(0);
      expect(await db.count(`SELECT count(*) FROM ${table} WHERE renew_date > expire_date`)).toBe(0);
    });

    it('writes US zips as 99501 or 99501-1234', async () => {
      const us = `${table} WHERE physical_country = 'UNITED STATES'`;
      expect(await share(us, "regexp_full_match(physical_zip, '\\d{5}(-\\d{4})?')")).toBeGreaterThan(0.999);
    });

    it('says whether every license offers telemedicine', async () => {
      expect(await share(table, 'has_telemedicine IS NOT NULL')).toBe(1);
    });
  });

  describe('state_entities', () => {
    const table = 'state_entities';

    it('holds 90,000 to 140,000 entities', async () => {
      // 104,228 on 2026-12-14.
      const count = await db.count(`SELECT count(*) FROM ${table}`);
      expect(count).toBeGreaterThan(90_000);
      expect(count).toBeLessThan(140_000);
    });

    it('has the statuses the docs describe', async () => {
      expect(await distinct(table, 'status')).toEqual(['Active Name', 'Good Standing', 'Non-Compliant']);
    });

    it('is mostly LLCs and corporations', async () => {
      expect(await share(table, "entity_type = 'Limited Liability Company'")).toBeGreaterThan(0.5);
      expect(await share(table, "entity_type IN ('Limited Liability Company', 'Business Corporation')")).toBeGreaterThan(0.8);
    });

    it('is perpetual or has a duration expiration date, never both', async () => {
      expect(await db.count(`SELECT count(*) FROM ${table} WHERE is_perpetual AND duration_expiration_date IS NOT NULL`)).toBe(0);
      expect(await db.count(`SELECT count(*) FROM ${table} WHERE NOT is_perpetual AND duration_expiration_date IS NULL`)).toBe(0);
      // 12 had neither on 2026-12-14.
      expect(await share(table, 'is_perpetual IS NOT NULL')).toBeGreaterThan(0.999);
    });

    it('gives nearly every entity a name no other has, so a license can be linked by name', async () => {
      // 22 names (44 entities) were shared on 2026-12-14, and 13 licenses matched two entities.
      const shared = await db.count(
        `SELECT count(*) FROM (SELECT upper(legal_name) FROM ${table} GROUP BY 1 HAVING count(*) > 1)`,
      );
      expect(shared).toBeLessThan(100);
      const ambiguous = await db.count(
        'SELECT count(*) FROM (SELECT l.license_number FROM state_business_licenses l ' +
          'JOIN state_entities e ON upper(e.legal_name) = upper(l.owners) GROUP BY 1 HAVING count(*) > 1)',
      );
      expect(ambiguous).toBeLessThan(100);
    });

    it('has a legal name on every entity and a formation date on nearly all', async () => {
      expect(await share(table, 'legal_name IS NOT NULL')).toBe(1);
      expect(await share(table, 'ak_formed_date IS NOT NULL')).toBeGreaterThan(0.999);
    });
  });

  describe('state_entity_officials', () => {
    const table = 'state_entity_officials';

    it('holds 350,000 to 650,000 officials and agents', async () => {
      // 367,857 officials and 101,300 agents on 2026-12-14.
      const count = await db.count(`SELECT count(*) FROM ${table}`);
      expect(count).toBeGreaterThan(350_000);
      expect(count).toBeLessThan(650_000);
    });

    it('gives every official a name and a title', async () => {
      expect(await share(table, 'official_last_or_entity_name IS NOT NULL')).toBe(1);
      expect(await share(table, 'official_title IS NOT NULL')).toBe(1);
    });

    it('names a registered agent for nearly every entity', async () => {
      const agents = await db.count(
        "SELECT count(DISTINCT parent_entity_number) FROM state_entity_officials WHERE official_title = 'Registered Agent'",
      );
      const entities = await db.count('SELECT count(*) FROM state_entities');
      expect(agents / entities).toBeGreaterThan(0.9);
    });

    it('serves an entity in state_entities, or else a mark', async () => {
      const orphans = await distinct(
        `${table} o WHERE NOT EXISTS (SELECT 1 FROM state_entities e WHERE e.entity_number = o.parent_entity_number)`,
        'parent_entity_type',
      );
      // On 2026-12-14 the orphans were all marks; their owners are not entities.
      for (const type of orphans) expect(type).toMatch(/Mark$|^Trademark$/);
    });

    it('names an LLC’s members or managers for most LLCs', async () => {
      const covered = await share(
        "state_entities e WHERE entity_type = 'Limited Liability Company'",
        "EXISTS (SELECT 1 FROM state_entity_officials o WHERE o.parent_entity_number = e.entity_number AND o.official_title IN ('Member', 'Manager'))",
      );
      expect(covered).toBeGreaterThan(0.9);
    });
  });
});
