/**
 * The export validator: the SQL in `../sql`, run in phases so that a missing
 * file, unreadable CSV or missing column stops the run with a failed check
 * rather than a DuckDB error. `../validate.sql` runs the same files from the
 * DuckDB CLI, which is how the upstream scraper checks a bundle before
 * sending it.
 */

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { Database } from '@anchorage-housing/db/database';
import type { CheckResult, Severity } from '@anchorage-housing/utils/checks';
import { sqlLiteral } from '@anchorage-housing/utils/sql';

export const SPEC_PATH = fileURLToPath(new URL('../spec/v1.json', import.meta.url));

/** Each phase's SQL files, run in order. */
const PHASES: readonly (readonly string[])[] = [['read', 'files'], ['columns'], ['tables', 'values']];

export function sqlFile(name: string): Promise<string> {
  return readFile(fileURLToPath(new URL(`../sql/${name}.sql`, import.meta.url)), 'utf8');
}

export interface ValidationRow {
  check_name: string;
  severity: Severity;
  rule: string;
  failures: string;
  examples: string[] | null;
}

/**
 * Run every check on the bundle in `bundleDir`, on a connection of its own.
 * A phase whose error-severity checks fail stops the run there.
 */
export async function validateBundle(bundleDir: string): Promise<CheckResult[]> {
  const db = await Database.open(':memory:');
  try {
    await db.run(`SET VARIABLE bundle = ${sqlLiteral(bundleDir.replace(/\/+$/, ''))}`);
    await db.run(`SET VARIABLE spec = ${sqlLiteral(SPEC_PATH)}`);
    let results: CheckResult[] = [];
    for (const files of PHASES) {
      try {
        for (const file of files) await db.run(await sqlFile(file));
      } catch (error) {
        return [...results, unreadable(error)];
      }
      results = toResults(await db.rows<ValidationRow>('SELECT * FROM validation ORDER BY check_name'));
      if (results.some((r) => !r.passed && r.severity === 'error')) break;
    }
    return results;
  } finally {
    db.close();
  }
}

function unreadable(error: unknown): CheckResult {
  const message = error instanceof Error ? error.message.split('\n')[0] : String(error);
  return {
    name: 'bundle_readable',
    severity: 'error',
    passed: false,
    detail: `the bundle's files could not be read as spec/v1.json describes: ${message}`,
  };
}

function toResults(rows: readonly ValidationRow[]): CheckResult[] {
  return rows.map((row) => {
    const failures = Number(row.failures);
    const examples = row.examples?.length ? `; e.g. ${row.examples.join(', ')}` : '';
    return {
      name: `bundle_${row.check_name}`,
      severity: row.severity,
      passed: failures === 0,
      detail: failures === 0 ? row.rule : `${failures} failing: ${row.rule}${examples}`,
    };
  });
}
