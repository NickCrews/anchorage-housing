/**
 * The export validator: the SQL in `../checks`, run in phases so that a
 * missing file or column stops the run with a failed check rather than a
 * DuckDB error. `../validate.sql` runs the same files from the DuckDB CLI,
 * which is how the upstream scraper checks a bundle before sending it.
 */

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { Database } from '@anchorage-housing/db/database';
import type { CheckResult, Severity } from '@anchorage-housing/utils/checks';
import { sqlLiteral } from '@anchorage-housing/utils/sql';

export const SPEC_PATH = fileURLToPath(new URL('../spec/v1.json', import.meta.url));

const PHASES = ['files', 'columns', 'values'] as const;

function phaseSql(phase: (typeof PHASES)[number]): Promise<string> {
  return readFile(fileURLToPath(new URL(`../checks/${phase}.sql`, import.meta.url)), 'utf8');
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
    for (const phase of PHASES) {
      await db.run(await phaseSql(phase));
      results = toResults(
        await db.rows<ValidationRow>('SELECT * FROM validation ORDER BY check_name'),
      );
      if (results.some((r) => !r.passed && r.severity === 'error')) break;
    }
    return results;
  } finally {
    db.close();
  }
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
