/**
 * Reads the Division's CSV downloads into staging tables, and the scrape's
 * writes. The tables are defined in `@anchorage-housing/db/schema`.
 *
 * DuckDB reads each CSV as text (`read_csv`, every column VARCHAR) into a raw
 * staging table; `stageDownloads` then converts those into one staging table
 * per output table, in SQL: text trimmed, blanks as NULL, dates parsed.
 */

import type { Database } from '@anchorage-housing/db/database';
import { stateScrapeRuns } from '@anchorage-housing/db/schema';
import type { IsoDate } from '@anchorage-housing/utils/dates';
import { sqlLiteral } from '@anchorage-housing/utils/sql';

const BASE_URL = 'https://www.commerce.alaska.gov/cbp/main/dbDownload';

/** The Division's four downloads, by the name the scrape gives each. */
export const DOWNLOADS = {
  licenses: `${BASE_URL}/BusinessLicenseDownload`,
  entities: `${BASE_URL}/CorporationsDownload`,
  officials: `${BASE_URL}/OfficialsDownload`,
  agents: `${BASE_URL}/AgentsDownload`,
} as const;

export type DownloadName = keyof typeof DOWNLOADS;

export const DOWNLOAD_NAMES = Object.keys(DOWNLOADS) as DownloadName[];

/** A CSV column, trimmed, blank as NULL. */
function text(column: string): string {
  return `nullif(trim("${column}"), '')`;
}

/**
 * A CSV date as a DATE. The files write `M/D/YYYY`; a few license dates
 * carry a local time of day after it (`10/4/2016 8:25:04 AM`), which is
 * dropped. NULL when blank or unparseable; `state_dates_parse` counts the
 * unparseable ones.
 */
function date(column: string): string {
  return `CAST(try_strptime(split_part(${text(column)}, ' ', 1), '%m/%d/%Y') AS DATE)`;
}

/** A zip and its `ZipPlus` column as `99501` or `99501-1234`. */
function zip(column: string, plus: string): string {
  return `${text(column)} || coalesce('-' || ${text(plus)}, '')`;
}

/**
 * Each output table's columns, in its order without `scrape_date`, with the
 * SQL that computes each from its CSV.
 */
type Columns = readonly (readonly [column: string, sql: string])[];

const LICENSE_COLUMNS: Columns = [
  ['license_number', text('LicenseNumber')],
  ['owners', text('Owners')],
  ['business_name', text('BusinessName')],
  ['status', text('Status')],
  ['issue_date', date('IssueDate')],
  ['renew_date', date('RenewDate')],
  ['expire_date', date('ExpireDate')],
  ['has_telemedicine', `CASE ${text('HasTelemedicine')} WHEN 'Yes' THEN true WHEN 'No' THEN false END`],
  ['physical_line1', text('PhysicalLine1')],
  ['physical_line2', text('PhysicalLine2')],
  ['physical_city', text('PhysicalCity')],
  ['physical_state', text('PhysicalState')],
  ['physical_zip', zip('PhysicalZip', 'PhysicalZipPlus')],
  ['physical_country', text('PhysicalCountry')],
  ['mailing_line1', text('MailingLine1')],
  ['mailing_line2', text('MailingLine2')],
  ['mailing_city', text('MailingCity')],
  ['mailing_state', text('MailingState')],
  ['mailing_zip', zip('MailingZip', 'MailingZipPlus')],
  ['mailing_country', text('MailingCountry')],
];

/** An address's six columns, from the CSV's columns with `prefix`. */
function address(column: string, prefix: string): Columns {
  return [
    [`${column}_line1`, text(`${prefix}ADDRESS1`)],
    [`${column}_line2`, text(`${prefix}ADDRESS2`)],
    [`${column}_city`, text(`${prefix}CITY`)],
    [`${column}_state`, text(`${prefix}STATEPROVINCE`)],
    [`${column}_zip`, text(`${prefix}ZIP`)],
    [`${column}_country`, text(`${prefix}COUNTRY`)],
  ];
}

const ENTITY_COLUMNS: Columns = [
  ['entity_number', text('ENTITYNUMBER')],
  ['entity_type', text('CORPTYPE')],
  ['legal_name', text('LEGALNAME')],
  ['assumed_name', text('ASSUMEDNAME')],
  ['status', text('STATUS')],
  ['ak_formed_date', date('AKFORMEDDATE')],
  ['duration_expiration_date', date('DURATIONEXPIRATIONDATE')],
  ['is_perpetual', `${text('DURATIONEXPIRATIONDATE')} = 'Perpetual'`],
  ['home_state', text('HOMESTATE')],
  ['home_country', text('HOMECOUNTRY')],
  ['next_biennial_report_due_date', date('NEXTBRDUEDATE')],
  ['registered_agent', text('REGISTEREDAGENT')],
  ...address('mailing', 'ENTITYMAILING'),
  ...address('physical', 'ENTITYPHYS'),
  ...address('agent_mailing', 'REGISTEREDMAIL'),
  ...address('agent_physical', 'REGISTEREDPHYS'),
];

/** The officials and agents files share these columns. */
const OFFICIAL_COLUMNS: Columns = [
  ['parent_entity_number', text('ParentEntityNumber')],
  ['parent_entity_name', text('ParentEntityName')],
  ['parent_entity_type', text('ParentRecordType')],
  ['official_entity_number', text('OfficialEntityNumber')],
  ['official_last_or_entity_name', text('OfficialLastOrEntityName')],
  ['official_first_name', text('OfficialFirstName')],
  ['official_title', text('OfficialTitle')],
];

/** The CSV columns each SQL expression reads. */
function sourceColumns(columns: Columns): string[] {
  return [...new Set(columns.flatMap(([, sql]) => [...sql.matchAll(/"(\w+)"/g)].map((m) => m[1]!)))];
}

/** Every CSV column the scrape reads, by download; a missing one fails `state_csv_columns`. */
export const CSV_COLUMNS: Record<DownloadName, readonly string[]> = {
  licenses: sourceColumns(LICENSE_COLUMNS),
  entities: sourceColumns(ENTITY_COLUMNS),
  officials: sourceColumns(OFFICIAL_COLUMNS),
  agents: sourceColumns(OFFICIAL_COLUMNS),
};

/** The date columns of each download, for `state_dates_parse`. */
export const CSV_DATE_COLUMNS: Partial<Record<DownloadName, readonly string[]>> = {
  licenses: ['IssueDate', 'RenewDate', 'ExpireDate'],
  entities: ['AKFORMEDDATE', 'DURATIONEXPIRATIONDATE', 'NEXTBRDUEDATE'],
};

/** Values of a date column that are not dates and are read as such: `Perpetual`. */
export const NON_DATE_VALUES = ['Perpetual'];

/** Each output table, its staging table, and the downloads it is read from. */
export const OUTPUTS = [
  { table: 'state_business_licenses', columns: LICENSE_COLUMNS, from: ['licenses'] },
  { table: 'state_entities', columns: ENTITY_COLUMNS, from: ['entities'] },
  { table: 'state_entity_officials', columns: OFFICIAL_COLUMNS, from: ['officials', 'agents'] },
] as const satisfies readonly { table: string; columns: Columns; from: readonly DownloadName[] }[];

export type OutputTable = (typeof OUTPUTS)[number]['table'];

/** The temporary table a download's CSV is read into, every column VARCHAR. */
export function rawTable(name: DownloadName): string {
  return `stg_state_raw_${name}`;
}

/** The temporary table an output table's rows are staged in. */
export function stagedTable(table: OutputTable): string {
  return `stg_${table}`;
}

/** The columns each output table takes, in order, without `scrape_date`; for tests. */
export function outputColumns(table: OutputTable): string[] {
  return OUTPUTS.find((output) => output.table === table)!.columns.map(([column]) => column);
}

export interface StagedRead {
  /** The CSV columns each download lacks. */
  missingColumns: Record<DownloadName, string[]>;
}

/**
 * Read each download's CSV at `paths` into its raw table, then, when no
 * download lacks a column, convert them into the staged output tables.
 */
export async function stageDownloads(db: Database, paths: Record<DownloadName, string>): Promise<StagedRead> {
  const missingColumns = {} as Record<DownloadName, string[]>;
  for (const name of DOWNLOAD_NAMES) {
    await db.run(`DROP TABLE IF EXISTS ${rawTable(name)}`);
    await db.run(
      `CREATE TEMP TABLE ${rawTable(name)} AS SELECT * FROM read_csv(${sqlLiteral(paths[name])}, ` +
        `header = true, all_varchar = true, delim = ',', quote = '"', escape = '"')`,
    );
    const present = new Set(
      (
        await db.rows<{ column_name: string }>(
          "SELECT column_name FROM duckdb_columns() WHERE database_name = 'temp' AND table_name = ?",
          [rawTable(name)],
        )
      ).map((row) => row.column_name),
    );
    missingColumns[name] = CSV_COLUMNS[name].filter((column) => !present.has(column));
  }
  if (Object.values(missingColumns).some((missing) => missing.length)) return { missingColumns };

  for (const { table, columns, from } of OUTPUTS) {
    const select = columns.map(([column, sql]) => `${sql} AS ${column}`).join(', ');
    await db.run(`DROP TABLE IF EXISTS ${stagedTable(table)}`);
    await db.run(
      `CREATE TEMP TABLE ${stagedTable(table)} AS ` +
        from.map((name) => `SELECT ${select} FROM ${rawTable(name)}`).join(' UNION ALL '),
    );
  }
  return { missingColumns };
}

/**
 * The latest issue date among the staged licenses. The downloads carry no
 * date of their own (no `Last-Modified` or `ETag`), and licenses are issued
 * every day, weekends included, so this is how current they are.
 */
export async function newestLicenseIssueDate(db: Database): Promise<IsoDate | null> {
  const value = await db.value(`SELECT max(issue_date) FROM ${stagedTable('state_business_licenses')}`);
  return typeof value === 'string' ? (value as IsoDate) : null;
}

/**
 * Replace every row of `table` with its staged rows. Returns how many were
 * written. The table is dropped and recreated from its own DDL rather than
 * emptied, as `property_parcels` is, so a primary-key index does not keep the
 * deleted keys.
 */
async function replaceTable(db: Database, table: OutputTable, scrapeDate: IsoDate): Promise<number> {
  const ddl = await db.value(
    'SELECT sql FROM duckdb_tables() ' +
      "WHERE database_name = current_database() AND schema_name = 'main' AND table_name = ?",
    [table],
  );
  if (typeof ddl !== 'string') throw new Error(`${table} does not exist`);
  const columns = [...outputColumns(table), 'scrape_date'].join(', ');
  await db.run(`DROP TABLE ${table}`);
  await db.run(ddl);
  await db.run(`INSERT INTO ${table} (${columns}) SELECT *, CAST(? AS DATE) FROM ${stagedTable(table)}`, [
    scrapeDate,
  ]);
  return db.count(`SELECT count(*) FROM ${table}`);
}

/**
 * Move the entities the staged file no longer has, and their officials, to the
 * former_ tables, and drop from those the entities it has again.
 */
async function keepDeparted(db: Database): Promise<void> {
  const staged = stagedTable('state_entities');
  const gone = `SELECT entity_number FROM state_entities ANTI JOIN ${staged} USING (entity_number)`;
  await db.run(`INSERT INTO former_state_entity_officials BY NAME SELECT * FROM state_entity_officials WHERE parent_entity_number IN (${gone})`);
  await db.run(`INSERT INTO former_state_entities BY NAME SELECT * FROM state_entities WHERE entity_number IN (${gone})`);
  await db.run(`DELETE FROM former_state_entity_officials WHERE parent_entity_number IN (SELECT entity_number FROM ${staged})`);
  await db.run(`DELETE FROM former_state_entities WHERE entity_number IN (SELECT entity_number FROM ${staged})`);
}

/** Replace every output table with its staged rows; the count written to each. */
export async function replaceTables(db: Database, scrapeDate: IsoDate): Promise<Record<OutputTable, number>> {
  await keepDeparted(db);
  const written = {} as Record<OutputTable, number>;
  for (const { table } of OUTPUTS) written[table] = await replaceTable(db, table, scrapeDate);
  return written;
}

/** Every column, so a caller cannot leave one out by omission. */
export type RunRow = Required<typeof stateScrapeRuns.$inferInsert>;

export async function logRun(db: Database, run: RunRow): Promise<void> {
  await db.orm.insert(stateScrapeRuns).values(run);
}
