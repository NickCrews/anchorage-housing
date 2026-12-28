/**
 * Reading the voter list file, and writes for the voter list load. The tables
 * are defined in `@anchorage-housing/db/schema`.
 */

import { basename } from 'node:path';

import type { Database } from '@anchorage-housing/db/database';
import { stateVoterListLoads } from '@anchorage-housing/db/schema';
import { parseIsoDate, type IsoDate } from '@anchorage-housing/utils/dates';
import { sqlLiteral } from '@anchorage-housing/utils/sql';

/** The file's columns, in its order. */
export const SOURCE_COLUMNS = [
  'UN',
  'PARTY',
  'DP',
  'LAST_NAME',
  'FIRST_NAME',
  'MIDDLE_NAME',
  'SUFFIX_NAME',
  'ASCENSION',
  'REG_DATE',
  'ORG_REG_DATE',
  'DIST_DATE',
  'RESIDENCE_ADDRESS',
  'RESIDENCE_CITY',
  'RESIDENCE_ZIP',
  'MAILING_ADDRESS1',
  'MAILING_ADDRESS2',
  'MAILING_ADDRESS3',
  'MAILING_CITY',
  'MAILING_STATE',
  'MAILING_ZIP',
  'MAILING_COUNTRY',
  'GENDER',
  ...Array.from({ length: 16 }, (_, i) => `VH${i + 1}`),
] as const;

/** Columns of the file that are never stored, in the database or in `voter_lists/`: party and voting history. */
export const LEFT_OUT_COLUMNS: readonly string[] = SOURCE_COLUMNS.filter((c) => c === 'PARTY' || c.startsWith('VH'));

/** The columns a list has once those are taken out, as `voter_lists/` keeps it. */
export const KEPT_COLUMNS: readonly string[] = SOURCE_COLUMNS.filter((c) => !LEFT_OUT_COLUMNS.includes(c));

/** The file's text columns and the `state_voters` column each becomes. */
const TEXT_COLUMNS: readonly (readonly [source: string, column: string])[] = [
  ['ASCENSION', 'voter_id'],
  ['UN', 'un'],
  ['DP', 'district_precinct'],
  ['LAST_NAME', 'last_name'],
  ['FIRST_NAME', 'first_name'],
  ['MIDDLE_NAME', 'middle_name'],
  ['SUFFIX_NAME', 'suffix_name'],
];

const DATE_COLUMNS: readonly (readonly [source: string, column: string])[] = [
  ['REG_DATE', 'registration_date'],
  ['ORG_REG_DATE', 'original_registration_date'],
  ['DIST_DATE', 'district_date'],
];

const ADDRESS_COLUMNS: readonly (readonly [source: string, column: string])[] = [
  ['RESIDENCE_ADDRESS', 'residence_address'],
  ['RESIDENCE_CITY', 'residence_city'],
  ['RESIDENCE_ZIP', 'residence_zip'],
  ['MAILING_ADDRESS1', 'mailing_address1'],
  ['MAILING_ADDRESS2', 'mailing_address2'],
  ['MAILING_ADDRESS3', 'mailing_address3'],
  ['MAILING_CITY', 'mailing_city'],
  ['MAILING_STATE', 'mailing_state'],
  ['MAILING_ZIP', 'mailing_zip'],
  ['MAILING_COUNTRY', 'mailing_country'],
  ['GENDER', 'gender'],
];

/** The temporary table a read stages the file's voters in, shaped like `state_voters`. */
export const STAGED_VOTERS = 'stg_state_voters';

/** The temporary table holding the file as read, every value text. */
export const RAW_VOTERS = 'stg_state_voters_raw';

export interface SourceRead {
  /** The file's name, without its directory. */
  sourceName: string;
  /** How the file's header differs from the Division's, with or without LEFT_OUT_COLUMNS; empty when it matches. */
  headerProblems: string[];
  /** The date the Division produced the list, from the file name; null when the name has none. */
  listDate: IsoDate | null;
}

/** 'voterlist20260408.csv' → '2026-04-08'; null when the name holds no date. */
export function listDateFromName(name: string): IsoDate | null {
  const match = /(20\d{2})(\d{2})(\d{2})/.exec(name);
  if (!match) return null;
  try {
    return parseIsoDate(`${match[1]}-${match[2]}-${match[3]}`);
  } catch {
    return null;
  }
}

const trimmed = (column: string) => `nullif(trim("${column}"), '')`;

/**
 * Read the file (a local path or an https URL) into `RAW_VOTERS`, compare its
 * header with the Division's, and, when it matches, stage its rows in
 * `STAGED_VOTERS` with the list date.
 */
export async function readSource(db: Database, path: string, listDate?: IsoDate): Promise<SourceRead> {
  const sourceName = basename(new URL(path, 'file:///').pathname);
  const date = listDate ?? listDateFromName(sourceName);
  await db.run(`DROP TABLE IF EXISTS ${RAW_VOTERS}`);
  await db.run(`DROP TABLE IF EXISTS ${STAGED_VOTERS}`);
  await db.run(
    `CREATE TEMP TABLE ${RAW_VOTERS} AS SELECT * FROM read_csv(?, header = true, all_varchar = true, quote = '"')`,
    [path],
  );
  const header = (
    await db.rows<{ column_name: string }>(
      'SELECT column_name FROM duckdb_columns() WHERE table_name = ? ORDER BY column_index',
      [RAW_VOTERS],
    )
  ).map((row) => row.column_name);
  const expected: readonly string[] = header.some((column) => LEFT_OUT_COLUMNS.includes(column)) ? SOURCE_COLUMNS : KEPT_COLUMNS;
  const headerProblems = [
    ...expected.filter((column, i) => header[i] !== column).map((column) => `expected ${column}`),
    ...header.slice(expected.length).map((column) => `unexpected ${column}`),
  ];
  if (headerProblems.length === 0 && date !== null) {
    await db.run(
      `CREATE TEMP TABLE ${STAGED_VOTERS} AS SELECT ` +
        [
          ...TEXT_COLUMNS.map(([source, column]) => `${trimmed(source)} AS ${column}`),
          ...DATE_COLUMNS.map(
            ([source, column]) => `try_strptime(${trimmed(source)}, '%m/%d/%Y')::DATE AS ${column}`,
          ),
          ...ADDRESS_COLUMNS.map(([source, column]) => `${trimmed(source)} AS ${column}`),
          `CAST(? AS DATE) AS list_date`,
        ].join(', ') +
        ` FROM ${RAW_VOTERS}`,
      [date],
    );
  }
  return { sourceName, headerProblems, listDate: date };
}

/** Write a list to `to`, gzipped, without LEFT_OUT_COLUMNS and otherwise as it is: every value quoted. */
export async function writeKeptColumns(db: Database, from: string, to: string): Promise<void> {
  await db.run(
    `COPY (SELECT ${KEPT_COLUMNS.map((c) => `"${c}"`).join(', ')} FROM read_csv(${sqlLiteral(from)}, header = true, all_varchar = true, quote = '"')) ` +
      `TO ${sqlLiteral(to)} (HEADER, QUOTE '"', FORCE_QUOTE *, COMPRESSION gzip)`,
  );
}

/**
 * Replace every row of `state_voters` with the staged voters. Returns how
 * many were written. Voters the file no longer has move to
 * `former_state_voters`, and those it has again leave it. Dropped and recreated from its own DDL, as
 * `property_parcels` is, so the old primary-key blocks do not stay in the file.
 */
export async function replaceVoters(db: Database): Promise<number> {
  const ddl = await db.value(
    'SELECT sql FROM duckdb_tables() ' +
      "WHERE database_name = current_database() AND schema_name = 'main' AND table_name = 'state_voters'",
  );
  if (typeof ddl !== 'string') throw new Error('state_voters does not exist');
  await db.run(`INSERT INTO former_state_voters BY NAME SELECT * FROM state_voters ANTI JOIN ${STAGED_VOTERS} USING (voter_id)`);
  await db.run(`DELETE FROM former_state_voters WHERE voter_id IN (SELECT voter_id FROM ${STAGED_VOTERS})`);
  await db.run('DROP TABLE state_voters');
  await db.run(ddl);
  await db.run(`INSERT INTO state_voters BY NAME SELECT * FROM ${STAGED_VOTERS}`);
  return db.count('SELECT count(*) FROM state_voters');
}

/** Every column, so a caller cannot leave one out by omission. */
export type RunRow = Required<typeof stateVoterListLoads.$inferInsert>;

export async function logRun(db: Database, run: RunRow): Promise<void> {
  await db.orm.insert(stateVoterListLoads).values(run);
}
