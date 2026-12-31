/**
 * `pnpm --filter @anchorage-housing/voters-scraper strip <voterlist.csv>`:
 * write the Division's file to `voter_lists/` without the columns that must not
 * be public (`KEPT_COLUMNS`), gzipped, under its own name.
 */

import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Database } from '@anchorage-housing/db/database';

import { KEPT_COLUMNS } from './store.ts';

/** Every value stays as the Division wrote it. */
export async function stripFile(from: string, to: string): Promise<void> {
  const db = await Database.open(':memory:');
  try {
    const columns = KEPT_COLUMNS.map((column) => `"${column}"`).join(', ');
    const path = to.replaceAll("'", "''");
    await db.run('SET preserve_insertion_order = true');
    await db.run(
      `CREATE TEMP TABLE voters AS SELECT ${columns} FROM read_csv(?, header = true, all_varchar = true, quote = '"', nullstr = '\\N')`,
      [from],
    );
    await db.run(`COPY voters TO '${path}' (FORMAT csv, HEADER, FORCE_QUOTE *, COMPRESSION gzip)`);
  } finally {
    db.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [from] = process.argv.slice(2);
  if (!from) {
    process.stderr.write('usage: strip <voterlist.csv>\n');
    process.exit(2);
  }
  const to = fileURLToPath(new URL(`../voter_lists/${basename(from).replace(/\.gz$/, '')}.gz`, import.meta.url));
  // pnpm runs a script in its package's folder, and says in INIT_CWD where it was called.
  await stripFile(resolve(process.env.INIT_CWD ?? '.', from), to);
  process.stdout.write(`wrote ${to}\n`);
}
