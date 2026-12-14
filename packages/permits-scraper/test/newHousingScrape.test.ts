/** The new-housing scrape against a fake dashboard. No network. */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { connect } from '@anchorage-housing/db/connect';
import type { Database } from '@anchorage-housing/db/database';
import type { Dashboard, NewHousingPermit } from '@anchorage-housing/permits-client/dashboard';

import { MIN_NEW_HOUSING_PERMITS } from '../src/checks.ts';
import { scrapeNewHousing } from '../src/newHousingScrape.ts';

const temporary: string[] = [];
const open: Database[] = [];

afterEach(async () => {
  for (const db of open.splice(0)) db.close();
  for (const dir of temporary.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function dbPath(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-new-housing-'));
  temporary.push(dir);
  return join(dir, 't.duckdb');
}

async function opened(path: string): Promise<Database> {
  const db = await connect(path);
  open.push(db);
  return db;
}

function permit(permitId: string, extra: Partial<NewHousingPermit> = {}): NewHousingPermit {
  return {
    permitId,
    permitName: null,
    applicationType: 'RESBLDG',
    workType: 'BldgNew',
    subWorkType: 'None',
    status: 'Issued',
    processedDate: '2026-10-02',
    issueDate: '2026-10-20',
    dwellingUnits: 1,
    proposedUse: 'R-3',
    existingUse: 'R-3',
    townHouse: 'N',
    ...extra,
  };
}

/** `MIN_NEW_HOUSING_PERMITS` filler permits, then `permits`. */
function dashboard(permits: NewHousingPermit[], refreshedAt = '2026-12-14 15:08:00'): Dashboard {
  const filler = Array.from({ length: MIN_NEW_HOUSING_PERMITS }, (_, i) => permit(`R11-${i}`, { status: 'Closed' }));
  return { modelId: 830106, refreshedAt, permits: [...filler, ...permits] };
}

const STORED = `
  SELECT permit_id, status, dwelling_units, strftime(valid_from, '%Y-%m-%d') AS valid_from,
    strftime(valid_to, '%Y-%m-%d') AS valid_to
  FROM muni_permit_new_housing WHERE permit_id LIKE 'R26-%' ORDER BY permit_id, valid_from`;

const RUNS = `
  SELECT strftime(scrape_date, '%Y-%m-%d') AS scrape_date,
    strftime(model_refreshed_at, '%Y-%m-%d %H:%M') AS refreshed, permits_read, permits_new,
    permits_changed, permits_removed, error_summary
  FROM muni_permit_new_housing_scrape_runs ORDER BY run_started_at`;

describe('scrapeNewHousing', () => {
  it('stores versions only when a permit changes or goes', async () => {
    const path = await dbPath();
    const scrape = (scrapeDate: string, permits: NewHousingPermit[]) =>
      scrapeNewHousing({ dbPath: path, scrapeDate, fetchDashboard: async () => dashboard(permits) });

    expect(await scrape('2026-12-12', [permit('R26-1', { status: 'Open', issueDate: null }), permit('R26-2')])).toBe(true);
    expect(await scrape('2026-12-13', [permit('R26-1', { status: 'Open', issueDate: null }), permit('R26-2')])).toBe(true);
    expect(await scrape('2026-12-14', [permit('R26-1'), permit('R26-3', { dwellingUnits: 4 })])).toBe(true);

    const db = await opened(path);
    expect(await db.rows(STORED)).toEqual([
      { permit_id: 'R26-1', status: 'Open', dwelling_units: 1, valid_from: '2026-12-12', valid_to: '2026-12-14' },
      { permit_id: 'R26-1', status: 'Issued', dwelling_units: 1, valid_from: '2026-12-14', valid_to: null },
      { permit_id: 'R26-2', status: 'Issued', dwelling_units: 1, valid_from: '2026-12-12', valid_to: '2026-12-14' },
      { permit_id: 'R26-3', status: 'Issued', dwelling_units: 4, valid_from: '2026-12-14', valid_to: null },
    ]);
    const read = MIN_NEW_HOUSING_PERMITS + 2;
    expect(await db.rows(RUNS)).toEqual([
      { scrape_date: '2026-12-12', refreshed: '2026-12-14 15:08', permits_read: read, permits_new: read, permits_changed: 0, permits_removed: 0, error_summary: null },
      { scrape_date: '2026-12-13', refreshed: '2026-12-14 15:08', permits_read: read, permits_new: 0, permits_changed: 0, permits_removed: 0, error_summary: null },
      { scrape_date: '2026-12-14', refreshed: '2026-12-14 15:08', permits_read: read, permits_new: 1, permits_changed: 1, permits_removed: 1, error_summary: null },
    ]);
    expect(await db.count('SELECT count(*) FROM new_housing_permits')).toBe(MIN_NEW_HOUSING_PERMITS + 2);
  });

  it('replaces its own writes when a day is scraped again', async () => {
    const path = await dbPath();
    const scrape = (scrapeDate: string, permits: NewHousingPermit[]) =>
      scrapeNewHousing({ dbPath: path, scrapeDate, fetchDashboard: async () => dashboard(permits) });

    await scrape('2026-12-13', [permit('R26-1', { status: 'Open' }), permit('R26-2')]);
    await scrape('2026-12-14', [permit('R26-1', { status: 'Issued' })]);
    await scrape('2026-12-14', [permit('R26-1', { status: 'Closed' }), permit('R26-2')]);

    const db = await opened(path);
    expect(await db.rows(STORED)).toEqual([
      { permit_id: 'R26-1', status: 'Open', dwelling_units: 1, valid_from: '2026-12-13', valid_to: '2026-12-14' },
      { permit_id: 'R26-1', status: 'Closed', dwelling_units: 1, valid_from: '2026-12-14', valid_to: null },
      { permit_id: 'R26-2', status: 'Issued', dwelling_units: 1, valid_from: '2026-12-13', valid_to: null },
    ]);
  });

  it('stores nothing from a dashboard that fails its checks', async () => {
    const path = await dbPath();
    const ok = await scrapeNewHousing({
      dbPath: path,
      scrapeDate: '2026-12-14',
      fetchDashboard: async () => dashboard([permit('R26-1'), permit('R26-1', { dwellingUnits: -2 })]),
    });

    expect(ok).toBe(false);
    const db = await opened(path);
    expect(await db.count('SELECT count(*) FROM muni_permit_new_housing')).toBe(0);
    const [run] = await db.rows<Record<string, unknown>>(RUNS);
    expect(run).toMatchObject({ permits_read: MIN_NEW_HOUSING_PERMITS + 2, permits_new: null });
    expect(run!.error_summary).toBe(
      '1 permit ids are listed more than once; e.g. R26-1; ' +
        '1 permits have dwelling units that are not whole numbers of at least 0; e.g. R26-1: -2',
    );
  });

  it('logs a dashboard it could not read, then rethrows', async () => {
    const path = await dbPath();
    const failing = scrapeNewHousing({
      dbPath: path,
      scrapeDate: '2026-12-14',
      fetchDashboard: async () => {
        throw new Error('HTTP 503 for the dashboard query');
      },
    });

    await expect(failing).rejects.toThrow('HTTP 503');
    const db = await opened(path);
    expect(await db.rows(RUNS)).toEqual([
      { scrape_date: '2026-12-14', refreshed: null, permits_read: null, permits_new: null, permits_changed: null, permits_removed: null, error_summary: 'Error: HTTP 503 for the dashboard query' },
    ]);
  });

  it('passes with a stale refresh, which only warns', async () => {
    const ok = await scrapeNewHousing({
      dbPath: await dbPath(),
      scrapeDate: '2026-12-14',
      fetchDashboard: async () => dashboard([permit('R26-1')], '2026-11-01 15:08:00'),
    });
    expect(ok).toBe(true);
  });
});
