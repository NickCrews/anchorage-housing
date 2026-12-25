import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { migrate } from '@duckdbfan/drizzle-duckdb';

import { connect, LegacySchemaError, needsMigration } from '../src/connect.ts';
import { Database } from '../src/database.ts';

/** Migrations in `../drizzle`; every `connect` should end with exactly these applied. */
const MIGRATION_COUNT = 30;

const temporary: string[] = [];
const open: Database[] = [];

afterEach(async () => {
  for (const db of open.splice(0)) db.close();
  for (const dir of temporary.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function tempPath(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-'));
  temporary.push(dir);
  return join(dir, 't.duckdb');
}

/** A file with `sql` run in it and nothing else. */
async function preexisting(sql: string): Promise<string> {
  const path = await tempPath();
  const db = await Database.open(path);
  await db.run(sql);
  db.close();
  return path;
}

async function connected(path: string): Promise<Database> {
  const db = await connect(path);
  open.push(db);
  return db;
}

describe('connect', () => {
  it('creates the tables and views in an empty database', async () => {
    const db = await connected(await tempPath());

    expect(await db.count('SELECT count(*) FROM airbnb_listing_observations')).toBe(0);
    expect(await db.count('SELECT count(*) FROM listings_active_with_registration')).toBe(0);
    expect(await db.count('SELECT count(*) FROM drizzle.__drizzle_migrations')).toBe(MIGRATION_COUNT);
  });

  it('drops the views 0020 lists', async () => {
    const db = await connected(
      await preexisting(
        "CREATE VIEW host_portfolios AS SELECT 1 AS host_id; CREATE VIEW views_sql_hash AS SELECT 'x' AS hash;",
      ),
    );

    expect(
      await db.count(
        "SELECT count(*) FROM duckdb_views() WHERE view_name IN ('host_portfolios', 'views_sql_hash')",
      ),
    ).toBe(0);
  });

  it('changes views only by applying a migration', async () => {
    const path = await tempPath();
    const first = await connect(path);
    await first.run('CREATE OR REPLACE VIEW hosts AS SELECT 1 AS marker');
    first.close();

    const db = await connected(path);

    expect(await db.rows('SELECT * FROM hosts')).toEqual([{ marker: 1 }]);
  });

  it('applies each migration once across reopens', async () => {
    const path = await tempPath();
    (await connect(path)).close();
    const db = await connected(path);

    expect(await db.count('SELECT count(*) FROM drizzle.__drizzle_migrations')).toBe(MIGRATION_COUNT);
  });

  it('adopts tables that already match the schema', async () => {
    const baseline = await readFile(
      new URL('../drizzle/0000_baseline.sql', import.meta.url),
      'utf8',
    );
    const path = await preexisting(baseline.replaceAll('--> statement-breakpoint', ''));
    const seed = await Database.open(path);
    await seed.run(
      "INSERT INTO airbnb_scrape_runs (scrape_date, run_started_at, listings_seen) " +
        "VALUES ('2026-08-31', '2026-08-31 12:00:00', 5)",
    );
    seed.close();

    const db = await connected(path);

    expect(await db.rows('SELECT scrape_date, listings_seen FROM airbnb_scrape_runs')).toEqual([
      { scrape_date: '2026-08-31', listings_seen: 5 },
    ]);
    expect(await db.count('SELECT count(*) FROM drizzle.__drizzle_migrations')).toBe(MIGRATION_COUNT);
  });

  it('renames the published columns and keeps the rows', async () => {
    const baseline = await readFile(
      new URL('../drizzle/0000_baseline.sql', import.meta.url),
      'utf8',
    );
    const path = await preexisting(baseline.replaceAll('--> statement-breakpoint', ''));
    const seed = await Database.open(path);
    // Written under the names 0000 creates, as the published database has them.
    await seed.run(
      "INSERT INTO muni_str_registration_observations " +
        "(registration_number, scrape_date, application_number, location, business_name, status) " +
        "VALUES ('STR20260309', '2026-09-14', 'LC260500349', '257 ECHO RIDGE DR', 'Echo LLC', 'Active')",
    );
    await seed.run(
      "INSERT INTO airbnb_listing_observations " +
        "(listing_id, scrape_date, name, property_title, location_lat, location_lng, " +
        "price_qualifier, page_fetch_ok, str_registration_id, room_type, quote_label) " +
        "VALUES (1, '2026-09-14', 'Cabin A', 'Cabin in Girdwood', 61.1, -149.9, 'for 5 nights', " +
        "true, 'STR20260309', 'Entire home/apt', '$241 for 2 nights')",
    );
    await seed.run(
      "INSERT INTO muni_str_registry_runs " +
        "(scrape_date, run_started_at, registrations_seen, registrations_departed) " +
        "VALUES ('2026-09-14', '2026-09-14 12:00:00', 1, 0)",
    );
    await seed.run(
      "INSERT INTO muni_license_page_reads " +
        "(license_id, scrape_date, licensee_number, business_name, locations, issuances) " +
        "VALUES (13923, '2026-09-14', 'LC260500349', 'Echo LLC', [], [])",
    );
    seed.close();

    const db = await connected(path);

    expect(
      await db.rows(
        'SELECT registration_id, license_id, registered_address FROM registrations',
      ),
    ).toEqual([
      {
        registration_id: 'STR20260309',
        license_id: 'LC260500349',
        registered_address: '257 ECHO RIDGE DR',
      },
    ]);
    expect(
      await db.rows(
        'SELECT registration_id, registration_found FROM listings_active_with_registration',
      ),
    ).toEqual([{ registration_id: 'STR20260309', registration_found: true }]);
    expect(
      await db.rows('SELECT registrations_lapsed FROM muni_str_registry_runs'),
    ).toEqual([{ registrations_lapsed: 0 }]);
    // 0002 swaps the two: CityView's row id steps aside for the LC id.
    expect(
      await db.rows(
        'SELECT cityview_license_id, license_id FROM muni_license_page_reads',
      ),
    ).toEqual([{ cityview_license_id: 13923, license_id: 'LC260500349' }]);
    // 0003: Airbnb's word for it was room_type. 0009: airbnb-dlp's values,
    // with price_qualifier's text read as a number of nights, quote_label and
    // property_title dropped, and building_type added.
    expect(
      await db.rows(
        'SELECT listing_type, price_nights, building_type FROM airbnb_listing_observations',
      ),
    ).toEqual([{ listing_type: 'entire_home', price_nights: 5, building_type: null }]);
    expect(
      await db.count(
        'SELECT count(*) FROM information_schema.columns ' +
          "WHERE column_name IN ('quote_label', 'property_title')",
      ),
    ).toBe(0);
    // 0004: a read stored before submittals were has none recorded.
    expect(
      await db.rows('SELECT submittals FROM muni_license_page_reads'),
    ).toEqual([{ submittals: null }]);
    expect(await db.count('SELECT count(*) FROM muni_license_hidden_reads')).toBe(0);
    expect(await db.count('SELECT count(*) FROM muni_license_scrape_runs')).toBe(0);
    // 0005: the geocode table starts empty.
    expect(await db.count('SELECT count(*) FROM muni_address_geocodes')).toBe(0);
  });

  it('renames the run logs to <source>_scrape_runs and keeps the rows', async () => {
    // A database migrated through 0006, as the published one was before 0007.
    const folder = join(await mkdtemp(join(tmpdir(), 'anchorage-housing-migrations-')), 'drizzle');
    temporary.push(dirname(folder));
    await cp(fileURLToPath(new URL('../drizzle', import.meta.url)), folder, { recursive: true });
    const journalPath = join(folder, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: { tag: string }[] };
    const through = journal.entries.findIndex((entry) => entry.tag === '0006_property_parcels');
    journal.entries = journal.entries.slice(0, through + 1);
    await writeFile(journalPath, JSON.stringify(journal));

    const path = await tempPath();
    const seed = await Database.open(path);
    await migrate(seed.orm, { migrationsFolder: folder });
    await seed.run(
      'INSERT INTO muni_license_runs (scrape_date, run_started_at, pages_attempted) ' +
        "VALUES ('2026-11-10', '2026-11-10 08:00:00', 60)",
    );
    await seed.run(
      'INSERT INTO property_parcel_imports (import_date, run_started_at, parcels_imported) ' +
        "VALUES ('2026-11-14', '2026-11-14 16:00:00', 98500)",
    );
    await seed.run(
      "INSERT INTO property_parcels (parcel_id, property_type, imported_date) " +
        "VALUES ('07606227000', 'RESIDENTIAL', '2026-11-14')",
    );
    seed.close();

    const db = await connected(path);

    expect(await db.rows('SELECT scrape_date, pages_attempted FROM muni_license_scrape_runs')).toEqual([
      { scrape_date: '2026-11-10', pages_attempted: 60 },
    ]);
    expect(await db.rows('SELECT scrape_date, parcels_written FROM property_parcel_scrape_runs')).toEqual([
      { scrape_date: '2026-11-14', parcels_written: 98500 },
    ]);
    expect(await db.rows('SELECT parcel_id, scrape_date FROM property_parcels')).toEqual([
      { parcel_id: '07606227000', scrape_date: '2026-11-14' },
    ]);
    // 0011: anchorage-property's property_type is our parcel_type.
    expect(await db.rows('SELECT parcel_id, parcel_type FROM property_parcels')).toEqual([
      { parcel_id: '07606227000', parcel_type: 'RESIDENTIAL' },
    ]);
    expect(await db.count('SELECT count(*) FROM drizzle.__drizzle_migrations')).toBe(MIGRATION_COUNT);
  });

  it('gives a listing one kind of placement and keeps the rows', async () => {
    const folder = join(dirname(await tempPath()), 'drizzle');
    await cp(fileURLToPath(new URL('../drizzle', import.meta.url)), folder, { recursive: true });
    const journalPath = join(folder, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: { idx: number }[] };
    // The database before 0023.
    await writeFile(journalPath, JSON.stringify({ ...journal, entries: journal.entries.filter((e) => e.idx < 23) }));
    const path = await tempPath();
    const seed = await Database.open(path);
    await migrate(seed.orm, { migrationsFolder: folder });
    await seed.run(
      `INSERT INTO dwelling_assignments (assigned_on, source, source_id, dwelling_id, relation, rule, ended_on) VALUES
        ('2026-12-01', 'listing', '1', 'dwlA', 'is', 'printed_id@1', NULL),
        ('2026-12-01', 'listing', '1', 'dwlA', 'covers', 'combo@2', NULL),
        ('2026-12-01', 'listing', '1', 'dwlB', 'covers', 'combo@2', NULL),
        ('2026-12-01', 'listing', '2', 'dwlA', 'covers', 'combo@2', '2026-12-01'),
        ('2026-12-01', 'listing', '2', 'dwlA', 'is', 'combo@2', NULL)`,
    );
    await seed.run(
      `INSERT INTO curated_dwelling_decisions (seq, decided_on, decided_by, source, source_id, verdict, dwelling_id) VALUES
        (1, '2026-12-01', 'nick', 'listing', '3', 'covers', 'dwlA'),
        (2, '2026-12-01', 'nick', 'listing', '3', 'is_not', 'dwlB')`,
    );
    seed.close();

    (await connect(path)).close();
    const db = await connected(path);

    expect(await db.rows('SELECT source_id, dwelling_id, rule, ended_on FROM dwelling_assignments ORDER BY ALL')).toEqual([
      { source_id: '1', dwelling_id: 'dwlA', rule: 'combo@2', ended_on: null },
      { source_id: '1', dwelling_id: 'dwlA', rule: 'printed_id@1', ended_on: null },
      { source_id: '1', dwelling_id: 'dwlB', rule: 'combo@2', ended_on: null },
      { source_id: '2', dwelling_id: 'dwlA', rule: 'combo@2', ended_on: null },
    ]);
    expect(await db.rows('SELECT source_id, dwelling_id, record_dwellings, rule FROM dwelling_members ORDER BY ALL')).toEqual([
      { source_id: '1', dwelling_id: 'dwlA', record_dwellings: 2, rule: 'combo@2' },
      { source_id: '1', dwelling_id: 'dwlB', record_dwellings: 2, rule: 'combo@2' },
      { source_id: '2', dwelling_id: 'dwlA', record_dwellings: 1, rule: 'combo@2' },
      { source_id: '3', dwelling_id: 'dwlA', record_dwellings: 1, rule: 'decision' },
    ]);
  });

  it('rejects a database with listings as a table', async () => {
    const path = await preexisting('CREATE TABLE listings (listing_id BIGINT, is_current BOOLEAN)');

    await expect(connect(path)).rejects.toThrow(LegacySchemaError);
    await expect(connect(path)).rejects.toThrow(/tables the schema does not declare: `listings`/);
  });

  it('rejects tables named without their source prefix', async () => {
    const path = await preexisting(
      'CREATE TABLE scrape_runs (scrape_date DATE); CREATE TABLE registry_runs (scrape_date DATE)',
    );

    await expect(connect(path)).rejects.toThrow(
      'tables the schema does not declare: `registry_runs`, `scrape_runs`',
    );
  });

  it('rejects a table missing a column a view reads', async () => {
    const path = await preexisting(
      'CREATE TABLE airbnb_listing_first_reviews (listing_id BIGINT PRIMARY KEY, resolved_date DATE NOT NULL)',
    );

    await expect(connect(path)).rejects.toThrow(LegacySchemaError);
    await expect(connect(path)).rejects.toThrow(
      /the migrations do not apply to this database: .*"first_review_date"/,
    );
  });

  it('rejects a table with a column the schema does not declare', async () => {
    const path = await preexisting(
      'CREATE TABLE airbnb_listing_first_reviews (listing_id BIGINT PRIMARY KEY, first_review_date DATE, resolved_date DATE NOT NULL, extra INTEGER)',
    );

    await expect(connect(path)).rejects.toThrow(
      '`airbnb_listing_first_reviews` column 4 is `extra INTEGER`, not `nothing`',
    );
  });

  it('rejects a struct column with different fields', async () => {
    // Column names as `0000_baseline` creates them, since this file records no
    // migration and the renames run over it on the way through.
    const path = await preexisting(`
      CREATE TABLE muni_license_page_reads (
          license_id INTEGER NOT NULL,
          scrape_date DATE NOT NULL,
          licensee_number VARCHAR NOT NULL,
          business_name VARCHAR,
          license_type VARCHAR,
          status VARCHAR,
          description VARCHAR,
          locations STRUCT(label VARCHAR, value VARCHAR)[] NOT NULL,
          issuances STRUCT(
              type VARCHAR, issued_date DATE, expires_date DATE, status VARCHAR, number VARCHAR
          )[] NOT NULL,
          PRIMARY KEY (license_id, scrape_date)
      )
    `);

    await expect(connect(path)).rejects.toThrow(/`muni_license_page_reads` column 8 is `locations/);
  });
});

describe('needsMigration', () => {
  it('is false for a database connect has opened', async () => {
    const path = await tempPath();
    (await connect(path)).close();
    expect(await needsMigration(path)).toBe(false);
  });

  it('is true for a database with no migrations recorded', async () => {
    expect(await needsMigration(await preexisting('SELECT 1'))).toBe(true);
  });

  it('is true when the newest migration is not recorded', async () => {
    const path = await tempPath();
    const db = await connect(path);
    await db.run(
      'DELETE FROM drizzle.__drizzle_migrations WHERE created_at = (SELECT max(created_at) FROM drizzle.__drizzle_migrations)',
    );
    db.close();
    expect(await needsMigration(path)).toBe(true);
  });
});
