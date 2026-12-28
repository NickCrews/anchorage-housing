/**
 * `node packages/voters-scraper/src/trim.ts <list> <out.csv.gz>`: write a list
 * from the Division of Elections, a CSV or a gzipped one, without party and
 * voting history, as `voter_lists/` keeps it.
 */

import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { connect } from '@anchorage-housing/db/connect';

import { writeKeptColumns } from './store.ts';

const [from, to] = process.argv.slice(2);
if (!from || !to) {
  process.stderr.write('usage: trim.ts <list> <out.csv.gz>\n');
  process.exit(2);
}

const scratch = join(tmpdir(), `voters-${process.pid}.duckdb`);
const db = await connect(scratch);
try {
  await writeKeptColumns(db, from, to);
} finally {
  db.close();
  await rm(scratch, { force: true });
}
