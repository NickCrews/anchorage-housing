/**
 * The voter list load against generated CSV files shaped like the Division
 * of Elections'. No network.
 */

import { createReadStream } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';

import { afterEach, describe, expect, it } from 'vitest';

import { connectTest, createTestDatabase } from '@anchorage-housing/db/testDatabase';
import type { Database } from '@anchorage-housing/db/database';

/** The files here are small; one test keeps the real minimum. */
const VOTERS = 200;
const MIN_VOTERS = 100;
import { scrapeVoters } from '../src/scrape.ts';
import { DIVISION_COLUMNS, KEPT_COLUMNS, listDateFromName } from '../src/store.ts';
import { stripFile } from '../src/strip.ts';

const temporary: string[] = [];
const open: Database[] = [];

afterEach(async () => {
  for (const db of open.splice(0)) db.close();
  for (const dir of temporary.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-voters-'));
  temporary.push(dir);
  return dir;
}

async function opened(path: string): Promise<Database> {
  const db = await connectTest(path);
  open.push(db);
  return db;
}

interface FileShape {
  voters?: number;
  /** Overrides of a column's SQL expression over i, the row number from 0. */
  columns?: Partial<Record<(typeof DIVISION_COLUMNS)[number], string>>;
  /** Columns left out of the file. */
  without?: string[];
}

/** Every value quoted, as the Division writes them; addresses and cities padded with spaces, as theirs are. */
const DEFAULTS: Record<string, string> = {
  UN: "CASE WHEN i % 10 = 0 THEN '*' ELSE '' END",
  PARTY: "CASE WHEN i % 2 = 0 THEN 'R' ELSE 'U' END",
  DP: "'23-825'",
  LAST_NAME: "'VOTER' || i::VARCHAR",
  FIRST_NAME: "'JANE'",
  MIDDLE_NAME: "CASE WHEN i % 3 = 0 THEN 'Q' ELSE '' END",
  SUFFIX_NAME: "''",
  ASCENSION: '(1000000 + i)::VARCHAR',
  REG_DATE: "'06/02/2025'",
  ORG_REG_DATE: "'01/04/1975'",
  DIST_DATE: "'01/14/2000'",
  RESIDENCE_ADDRESS: "i::VARCHAR || '  CHICKALOON ST '",
  RESIDENCE_CITY: "CASE WHEN i % 2 = 0 THEN 'ANCHORAGE     ' ELSE 'EAGLE RIVER' END",
  RESIDENCE_ZIP: "CASE WHEN i % 2 = 0 THEN '99508' ELSE '99577' END",
  MAILING_ADDRESS1: "i::VARCHAR || ' CHICKALOON ST'",
  MAILING_ADDRESS2: "''",
  MAILING_ADDRESS3: "''",
  MAILING_CITY: "'EAGLE RIVER'",
  MAILING_STATE: "'AK'",
  MAILING_ZIP: "'99577-7220'",
  MAILING_COUNTRY: "''",
  GENDER: "'F'",
  VH1: "'25MOA M'",
  VH2: "CASE WHEN i % 2 = 0 THEN '24GENR E' ELSE '' END",
};

async function writeFile(db: Database, path: string, shape: FileShape = {}): Promise<void> {
  const select = DIVISION_COLUMNS.filter((c) => !shape.without?.includes(c))
    .map((c) => `${shape.columns?.[c] ?? DEFAULTS[c] ?? "''"} AS "${c}"`)
    .join(', ');
  await db.run(
    `COPY (SELECT ${select} FROM range(${shape.voters ?? VOTERS}) t(i)) ` +
      `TO '${path}' (HEADER, QUOTE '"', FORCE_QUOTE *)`,
  );
}

describe('listDateFromName', () => {
  it('reads the date in the file name', () => {
    expect(listDateFromName('voterlist20260408.csv')).toBe('2026-04-08');
    expect(listDateFromName('voterlist20260408.csv.gz')).toBe('2026-04-08');
    expect(listDateFromName('voters.csv')).toBeNull();
    expect(listDateFromName('voterlist20261399.csv')).toBeNull();
  });
});

describe('scrapeVoters', () => {
  it('replaces state_voters with the file, trimmed and dated', async () => {
    const dir = await tempDir();
    const dbPath = join(dir, 'db.duckdb');
    const file = join(dir, 'voterlist20260408.csv');
    await writeFile(await opened(dbPath), file);
    open.pop()?.close();

    expect(await scrapeVoters({ dbPath, sourcePath: file, scrapeDate: '2026-12-18', minVoters: MIN_VOTERS })).toBe(true);

    const db = await opened(dbPath);
    expect(await db.count('SELECT count(*) FROM state_voters')).toBe(VOTERS);
    const [first] = await db.rows<Record<string, unknown>>(
      "SELECT un, middle_name, registration_date::VARCHAR AS registration_date, residence_address, " +
        "residence_city, mailing_country, list_date::VARCHAR AS list_date FROM state_voters WHERE voter_id = '1000000'",
    );
    expect(first).toMatchObject({
      un: '*',
      middle_name: 'Q',
      registration_date: '2025-06-02',
      residence_address: '0  CHICKALOON ST',
      residence_city: 'ANCHORAGE',
      mailing_country: null,
      list_date: '2026-04-08',
    });
    expect(
      await db.rows("SELECT source_name, list_date::VARCHAR AS list_date, voters_written, error_summary FROM state_voter_list_loads"),
    ).toEqual([{ source_name: 'voterlist20260408.csv', list_date: '2026-04-08', voters_written: VOTERS, error_summary: null }]);
  });

  it('reads a gzipped list, as voter_lists/ keeps it', async () => {
    const dir = await tempDir();
    const dbPath = join(dir, 'db.duckdb');
    const file = join(dir, 'voterlist20260408.csv.gz');
    await writeFile(await opened(dbPath), file);
    open.pop()?.close();

    expect(await scrapeVoters({ dbPath, sourcePath: file, minVoters: MIN_VOTERS })).toBe(true);
    const db = await opened(dbPath);
    expect(await db.count('SELECT count(*) FROM state_voters')).toBe(VOTERS);
    expect(await db.value('SELECT list_date::VARCHAR FROM state_voter_list_loads')).toBe('2026-04-08');
  });

  it('loads a stripped file as it does the Division\'s', async () => {
    const dir = await tempDir();
    const file = join(dir, 'voterlist20260408.csv');
    const stripped = join(dir, 'stripped', 'voterlist20260408.csv.gz');
    await mkdir(join(dir, 'stripped'));
    await writeFile(await opened(join(dir, 'files.duckdb')), file);
    await stripFile(file, stripped);

    const loaded = [];
    for (const [name, sourcePath] of [['full', file], ['stripped', stripped]] as const) {
      const dbPath = join(dir, `${name}.duckdb`);
      await createTestDatabase(dbPath);
      expect(await scrapeVoters({ dbPath, sourcePath, minVoters: MIN_VOTERS })).toBe(true);
      loaded.push(await (await opened(dbPath)).rows('SELECT * FROM state_voters ORDER BY voter_id'));
    }
    expect(loaded[0]).toHaveLength(VOTERS);
    expect(loaded[1]).toEqual(loaded[0]);
  });

  it('commits no voter\'s party, gender or voting history', async () => {
    const lists = new URL('../voter_lists/', import.meta.url);
    const files = (await readdir(lists)).filter((name) => name.includes('.csv'));
    expect(files.length).toBeGreaterThan(0);
    for (const name of files) {
      const lines = createInterface({ input: createReadStream(new URL(name, lists)).pipe(createGunzip()) });
      for await (const header of lines) {
        expect(header.replaceAll('"', '').split(',')).toEqual(KEPT_COLUMNS);
        break;
      }
    }
  });

  it.each<[string, FileShape, string]>([
    ['a missing column', { voters: 10, without: ['LAST_NAME'] }, 'voter_file_header'],
    ['too few voters', { voters: 99 }, 'voter_count'],
    ['a date not MM/DD/YYYY', { columns: { REG_DATE: "CASE WHEN i = 5 THEN '2025-06-02' ELSE '06/02/2025' END" } }, 'voter_dates_parse'],
    ['a duplicated voter number', { columns: { ASCENSION: "CASE WHEN i = 1 THEN '1000000' ELSE (1000000 + i)::VARCHAR END" } }, 'voter_id_unique'],
    ['a registration after the list date', { columns: { REG_DATE: "'05/01/2026'" } }, 'voter_list_date_after_registrations'],
  ])('leaves state_voters as it was on %s', async (_, shape, failed) => {
    const dir = await tempDir();
    const dbPath = join(dir, 'db.duckdb');
    const file = join(dir, 'voterlist20260408.csv');
    await writeFile(await opened(dbPath), file, shape);
    open.pop()?.close();

    expect(await scrapeVoters({ dbPath, sourcePath: file, minVoters: MIN_VOTERS })).toBe(false);

    const db = await opened(dbPath);
    expect(await db.count('SELECT count(*) FROM state_voters')).toBe(0);
    expect(String(await db.value('SELECT error_summary FROM state_voter_list_loads'))).toContain(failed);
  });

  it('fails a file of fewer voters than the real minimum by default', async () => {
    const dir = await tempDir();
    const dbPath = join(dir, 'db.duckdb');
    const file = join(dir, 'voterlist20260408.csv');
    await writeFile(await opened(dbPath), file);
    open.pop()?.close();

    expect(await scrapeVoters({ dbPath, sourcePath: file })).toBe(false);
  });

  it('needs a list date, from the file name or the caller', async () => {
    const dir = await tempDir();
    const dbPath = join(dir, 'db.duckdb');
    const file = join(dir, 'voters.csv');
    await writeFile(await opened(dbPath), file);
    open.pop()?.close();

    expect(await scrapeVoters({ dbPath, sourcePath: file, minVoters: MIN_VOTERS })).toBe(false);
    expect(await scrapeVoters({ dbPath, sourcePath: file, listDate: '2026-04-08', minVoters: MIN_VOTERS })).toBe(true);
  });

  it('keeps voters who leave the list, until they are on it again', async () => {
    const dir = await tempDir();
    const dbPath = join(dir, 'db.duckdb');
    const lists = ['20260408', '20260508', '20260608', '20260708'].map((date) => join(dir, `voterlist${date}.csv`));
    const db = await opened(dbPath);
    const voters = [VOTERS, VOTERS - 1, VOTERS - 1, VOTERS];
    for (const [i, file] of lists.entries()) await writeFile(db, file, { voters: voters[i] });
    open.pop()?.close();

    const former: unknown[] = [];
    for (const sourcePath of lists) {
      expect(await scrapeVoters({ dbPath, sourcePath, minVoters: MIN_VOTERS })).toBe(true);
      const after = await opened(dbPath);
      former.push(await after.rows('SELECT voter_id, last_name, list_date::VARCHAR AS list_date FROM former_state_voters'));
      expect(await after.count('SELECT count(*) FROM state_voters')).toBe(voters[former.length - 1]);
      open.pop()?.close();
    }
    const gone = [{ voter_id: String(1000000 + VOTERS - 1), last_name: `VOTER${VOTERS - 1}`, list_date: '2026-04-08' }];
    expect(former).toEqual([[], gone, gone, []]);
  });

  it('refuses a list older than the one loaded', async () => {
    const dir = await tempDir();
    const dbPath = join(dir, 'db.duckdb');
    const newer = join(dir, 'voterlist20260408.csv');
    const older = join(dir, 'voterlist20260101.csv');
    const db = await opened(dbPath);
    await writeFile(db, newer);
    await writeFile(db, older, { columns: { REG_DATE: "'06/02/2025'" } });
    open.pop()?.close();

    expect(await scrapeVoters({ dbPath, sourcePath: newer, minVoters: MIN_VOTERS })).toBe(true);
    expect(await scrapeVoters({ dbPath, sourcePath: older, minVoters: MIN_VOTERS })).toBe(false);
    expect(await scrapeVoters({ dbPath, sourcePath: newer, minVoters: MIN_VOTERS })).toBe(true);
  });
});
