/** The state business scrape against fake downloads. No network. */

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { getTableColumns, getTableName } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { afterEach, describe, expect, it } from 'vitest';

import { connectTest, createTestDatabase } from '@anchorage-housing/db/testDatabase';
import { stateBusinessLicenses, stateEntities, stateEntityOfficials } from '@anchorage-housing/db/schema';

import { MIN_ROWS } from '../src/checks.ts';
import { scrapeStateBusiness, type Download } from '../src/scrape.ts';
import { CSV_COLUMNS, DOWNLOADS, outputColumns, type DownloadName, type OutputTable } from '../src/store.ts';

const temporary: string[] = [];
afterEach(async () => {
  for (const dir of temporary.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function dbPath(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-state-business-'));
  temporary.push(dir);
  const path = join(dir, 'db.duckdb');
  await createTestDatabase(path);
  return path;
}

type CsvRow = Record<string, string>;

const LICENSE: CsvRow = {
  Owners: 'Christina  Hardman; Jerry Hardman; ',
  BusinessName: 'Chugach Properties',
  Status: 'Active',
  IssueDate: '10/4/2016 8:25:04 PM',
  RenewDate: '',
  ExpireDate: '12/31/2027',
  HasTelemedicine: 'No',
  PhysicalCity: 'GIRDWOOD',
  PhysicalCountry: 'UNITED STATES',
  PhysicalLine1: '118 Lindblad Ave',
  PhysicalLine2: ' ',
  PhysicalState: 'AK',
  PhysicalZip: '99587',
  PhysicalZipPlus: '',
  MailingCity: 'SEATTLE',
  MailingCountry: 'UNITED STATES',
  MailingLine1: 'PO Box 1029',
  MailingLine2: '',
  MailingState: 'WA',
  MailingZip: '98101',
  MailingZipPlus: '1234',
};

const ENTITY: CsvRow = {
  CORPTYPE: 'Limited Liability Company',
  LEGALNAME: 'TRIPLE D, LLC',
  ASSUMEDNAME: '',
  STATUS: 'Good Standing',
  AKFORMEDDATE: '3/15/2019',
  DURATIONEXPIRATIONDATE: 'Perpetual',
  HOMESTATE: 'ALASKA',
  HOMECOUNTRY: 'UNITED STATES',
  NEXTBRDUEDATE: '1/2/2027',
  REGISTEREDAGENT: 'Veil Corporate Services, Inc.',
};

const OFFICIAL: CsvRow = {
  ParentEntityName: 'TRIPLE D, LLC',
  ParentRecordType: 'Limited Liability Company',
  OfficialEntityNumber: '',
  OfficialLastOrEntityName: 'Hardman',
  OfficialFirstName: 'Jerry ',
  OfficialTitle: 'Member',
};

function quote(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

/** A CSV with `header`, and `count` rows built by `row`. */
function csv(header: readonly string[], count: number, row: (i: number) => CsvRow): string {
  const lines = [header.map(quote).join(',')];
  for (let i = 0; i < count; i++) {
    const values = row(i);
    lines.push(header.map((column) => quote(values[column] ?? '')).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

function headerOf(name: DownloadName, drop: string[] = []): string[] {
  return CSV_COLUMNS[name].filter((column) => !drop.includes(column));
}

interface FakeOptions {
  /** Rows per download; default each download's minimum. */
  rows?: Partial<Record<DownloadName, number>>;
  /** Changes a license row. */
  license?: (row: CsvRow, i: number) => void;
  /** Columns left out of each download. */
  drop?: Partial<Record<DownloadName, string[]>>;
}

function fakeDownloads(options: FakeOptions = {}): Download {
  const count = (name: DownloadName) => options.rows?.[name] ?? MIN_ROWS[name];
  const bodies: Record<DownloadName, string> = {
    licenses: csv(headerOf('licenses', options.drop?.licenses), count('licenses'), (i) => {
      const row = { ...LICENSE, LicenseNumber: String(1_000_000 + i) };
      options.license?.(row, i);
      return row;
    }),
    entities: csv(headerOf('entities', options.drop?.entities), count('entities'), (i) => ({
      ...ENTITY,
      ENTITYNUMBER: i === 0 ? '50D' : String(10_000_000 + i),
      ENTITYMAILINGZIP: '99517-1628',
    })),
    officials: csv(headerOf('officials', options.drop?.officials), count('officials'), (i) => ({
      ...OFFICIAL,
      ParentEntityNumber: String(10_000_000 + (i % 1000)),
    })),
    agents: csv(headerOf('agents', options.drop?.agents), count('agents'), (i) => ({
      ...OFFICIAL,
      ParentEntityNumber: String(10_000_000 + i),
      OfficialEntityNumber: '10003052',
      OfficialLastOrEntityName: 'Veil Corporate Services, Inc.',
      OfficialFirstName: '',
      OfficialTitle: 'Registered Agent',
    })),
  };
  const byUrl = new Map<string, string>(
    Object.entries(DOWNLOADS).map(([name, url]) => [url, bodies[name as DownloadName]]),
  );
  return async (url, path) => {
    const body = byUrl.get(url);
    if (body === undefined) throw new Error(`no fake for ${url}`);
    await writeFile(path, body);
  };
}

describe('the staged columns', () => {
  it('are each table’s columns, in order, without scrape_date', () => {
    const tables: [OutputTable, PgTable][] = [
      ['state_business_licenses', stateBusinessLicenses],
      ['state_entities', stateEntities],
      ['state_entity_officials', stateEntityOfficials],
    ];
    for (const [name, table] of tables) {
      expect(getTableName(table)).toBe(name);
      const columns = Object.values(getTableColumns(table)).map((column) => column.name);
      expect(outputColumns(name)).toEqual(columns.filter((column) => column !== 'scrape_date'));
    }
  });
});

describe('scrapeStateBusiness', () => {
  it('replaces the tables with the downloads and logs the run', async () => {
    const path = await dbPath();
    expect(await scrapeStateBusiness({ dbPath: path, scrapeDate: '2026-12-14', download: fakeDownloads() })).toBe(true);
    // A second scrape replaces rather than appends.
    const more = fakeDownloads({ rows: { licenses: MIN_ROWS.licenses + 1 } });
    expect(await scrapeStateBusiness({ dbPath: path, scrapeDate: '2026-12-15', download: more })).toBe(true);
    const db = await connectTest(path);
    try {
      expect(await db.count('SELECT count(*) FROM state_business_licenses')).toBe(MIN_ROWS.licenses + 1);
      expect(await db.count('SELECT count(*) FROM state_entities')).toBe(MIN_ROWS.entities);
      expect(await db.count('SELECT count(*) FROM state_entity_officials')).toBe(MIN_ROWS.officials + MIN_ROWS.agents);

      const [license] = await db.rows("SELECT * FROM state_business_licenses WHERE license_number = '1000000'");
      expect(license).toMatchObject({
        owners: 'Christina  Hardman; Jerry Hardman;',
        issue_date: '2016-10-04',
        renew_date: null,
        expire_date: '2027-12-31',
        has_telemedicine: false,
        physical_line2: null,
        physical_zip: '99587',
        mailing_zip: '98101-1234',
        scrape_date: '2026-12-15',
      });

      const [entity] = await db.rows("SELECT * FROM state_entities WHERE entity_number = '50D'");
      expect(entity).toMatchObject({
        legal_name: 'TRIPLE D, LLC',
        assumed_name: null,
        ak_formed_date: '2019-03-15',
        duration_expiration_date: null,
        is_perpetual: true,
        next_biennial_report_due_date: '2027-01-02',
        mailing_zip: '99517-1628',
      });

      const titles = await db.rows(
        'SELECT official_title, official_first_name, count(*)::INTEGER AS n FROM state_entity_officials GROUP BY ALL ORDER BY 1',
      );
      expect(titles).toEqual([
        { official_title: 'Member', official_first_name: 'Jerry', n: MIN_ROWS.officials },
        { official_title: 'Registered Agent', official_first_name: null, n: MIN_ROWS.agents },
      ]);

      const runs = await db.rows(
        'SELECT licenses_written, entities_written, newest_license_issue_date, error_summary FROM state_scrape_runs ORDER BY scrape_date',
      );
      const run = { entities_written: MIN_ROWS.entities, newest_license_issue_date: '2016-10-04', error_summary: null };
      expect(runs).toEqual([
        { ...run, licenses_written: MIN_ROWS.licenses },
        { ...run, licenses_written: MIN_ROWS.licenses + 1 },
      ]);
    } finally {
      db.close();
    }
  });

  it('keeps entities that leave the file, with their officials, until they are in it again', async () => {
    const path = await dbPath();
    const last = MIN_ROWS.entities;
    const agents = { agents: Math.max(MIN_ROWS.agents, last + 1) };
    const former: unknown[] = [];
    for (const [i, entities] of [last + 1, last, last, last + 1].entries()) {
      const download = fakeDownloads({ rows: { ...agents, entities } });
      expect(await scrapeStateBusiness({ dbPath: path, scrapeDate: `2026-12-1${i}`, download })).toBe(true);
      const db = await connectTest(path);
      try {
        former.push([
          ...(await db.rows('SELECT entity_number, scrape_date::VARCHAR AS last_seen FROM former_state_entities')),
          ...(await db.rows('SELECT official_title, parent_entity_number, scrape_date::VARCHAR AS last_seen FROM former_state_entity_officials')),
        ]);
      } finally {
        db.close();
      }
    }
    const number = String(10_000_000 + last);
    const gone = [
      { entity_number: number, last_seen: '2026-12-10' },
      { official_title: 'Registered Agent', parent_entity_number: number, last_seen: '2026-12-10' },
    ];
    expect(former).toEqual([[], gone, gone, []]);
  });

  it('leaves the tables as they were when a download fails a check', async () => {
    const path = await dbPath();
    expect(await scrapeStateBusiness({ dbPath: path, scrapeDate: '2026-12-14', download: fakeDownloads() })).toBe(true);
    const failing: [string, Download][] = [
      ['short', fakeDownloads({ rows: { officials: 10 } })],
      ['duplicate', fakeDownloads({ license: (row, i) => i === 1 && (row.LicenseNumber = '1000000') })],
      ['missing column', fakeDownloads({ drop: { entities: ['LEGALNAME'] } })],
      ['bad date', fakeDownloads({ license: (row, i) => i === 3 && (row.ExpireDate = '2027-12-31') })],
    ];
    for (const [label, download] of failing) {
      expect(await scrapeStateBusiness({ dbPath: path, scrapeDate: '2026-12-15', download }), label).toBe(false);
    }
    const db = await connectTest(path);
    try {
      for (const table of ['state_business_licenses', 'state_entities', 'state_entity_officials']) {
        expect(await db.count(`SELECT count(*) FROM ${table} WHERE scrape_date <> '2026-12-14'`), table).toBe(0);
      }
      expect(await db.count('SELECT count(*) FROM state_business_licenses')).toBe(MIN_ROWS.licenses);
      const errors = await db.rows<{ error_summary: string }>(
        'SELECT error_summary FROM state_scrape_runs WHERE error_summary IS NOT NULL ORDER BY run_started_at',
      );
      expect(errors.map((run) => run.error_summary)).toEqual([
        expect.stringContaining('state_officials_count'),
        expect.stringContaining('state_business_licenses_key_unique'),
        expect.stringContaining('state_csv_columns'),
        expect.stringContaining('state_dates_parse'),
      ]);
    } finally {
      db.close();
    }
  });

  it('logs a failed download', async () => {
    const path = await dbPath();
    const failing: Download = async () => {
      throw new Error('boom');
    };
    expect(await scrapeStateBusiness({ dbPath: path, scrapeDate: '2026-12-14', download: failing })).toBe(false);
    const db = await connectTest(path);
    try {
      const [run] = await db.rows<{ error_summary: string }>('SELECT error_summary FROM state_scrape_runs');
      expect(run?.error_summary).toContain('boom');
    } finally {
      db.close();
    }
  });

  it('logs a download that is not a CSV', async () => {
    const path = await dbPath();
    const html: Download = async (_url, file) => writeFile(file, '<html><body>Access denied</body></html>');
    expect(await scrapeStateBusiness({ dbPath: path, scrapeDate: '2026-12-14', download: html })).toBe(false);
    const db = await connectTest(path);
    try {
      const [run] = await db.rows<{ error_summary: string | null }>('SELECT error_summary FROM state_scrape_runs');
      expect(run?.error_summary).toBeTruthy();
    } finally {
      db.close();
    }
  });
});
