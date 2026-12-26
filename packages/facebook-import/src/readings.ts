/**
 * `pnpm readings unread`: write the posts in the private archive that have no
 * reading as batch files, in the archive's `unread/`.
 * `pnpm readings check`: report on the answers beside them, `<batch>.jsonl`.
 * `pnpm readings add`: add the usable ones to the committed readings.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { Database } from '@anchorage-housing/db/database';
import { readBundle } from '@anchorage-housing/facebook-export/bundle';
import { batches, batchText, checkBatch } from '@anchorage-housing/facebook-parser/batch';
import { READINGS_PATH, writeReadings } from '@anchorage-housing/facebook-parser/readings';
import type { PostText } from '@anchorage-housing/facebook-parser/types';

import { bundleDirs, DEFAULT_ARCHIVE_DIR, savedReadings } from './import.ts';
import { mergeBundles, postTexts } from './rows.ts';

/**
 * Who reads, and the version of INSTRUCTIONS.md. Bump the version when a
 * change there changes what a reading would say. To have old posts read again,
 * delete their readings.
 */
export const READER = 'claude@1';

const BATCH_CHARS = 40_000;

/** Write a batch file, and a private list of its posts, for every text without a reading. Returns the batch names. */
export async function writeUnread(archiveDir: string, readingsPath = READINGS_PATH): Promise<string[]> {
  const dir = join(archiveDir, 'unread');
  if (existsSync(dir) && readdirSync(dir).some((f) => f.endsWith('.jsonl'))) {
    throw new Error(`${dir} holds answers; add them, or delete the directory, first`);
  }
  const db = await Database.open(':memory:');
  let posts: PostText[];
  try {
    const bundles = [];
    for (const bundleDir of bundleDirs(archiveDir)) bundles.push(await readBundle(db, bundleDir));
    posts = postTexts(mergeBundles(bundles));
  } finally {
    db.close();
  }
  const known = savedReadings(readingsPath);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  return batches(posts.filter((p) => !known.has(p.textKey)), BATCH_CHARS).map((batch, i) => {
    const name = String(i + 1).padStart(3, '0');
    writeFileSync(join(dir, `${name}.txt`), batchText(batch));
    writeFileSync(join(dir, `${name}.posts.json`), JSON.stringify(batch));
    return name;
  });
}

/** Check every answered batch and, with `add`, save its readings and delete the batch. Returns the report's lines. */
export function checkAnswers(archiveDir: string, add: boolean, readingsPath = READINGS_PATH): string[] {
  const dir = join(archiveDir, 'unread');
  const readings = savedReadings(readingsPath);
  const names = readdirSync(dir).filter((f) => f.endsWith('.txt')).map((f) => f.slice(0, -4)).sort();
  const report: string[] = [];
  const count = { posts: 0, read: 0, rejected: 0, suspect: 0 };
  const done: string[] = [];
  for (const name of names) {
    const posts = JSON.parse(readFileSync(join(dir, `${name}.posts.json`), 'utf8')) as PostText[];
    count.posts += posts.length;
    const answers = join(dir, `${name}.jsonl`);
    if (!existsSync(answers)) {
      report.push(`${name}: not answered`);
      continue;
    }
    const checked = checkBatch(posts, readFileSync(answers, 'utf8'), READER);
    for (const reading of checked.readings) readings.set(reading.text_key, reading);
    report.push(...checked.rejected.map((r) => `${name}: rejected, ${r}`), ...checked.suspect.map((s) => `${name}: suspect, ${s}`));
    count.read += checked.readings.length;
    count.rejected += checked.rejected.length;
    count.suspect += checked.suspect.length;
    done.push(name);
  }
  if (add) {
    writeFileSync(readingsPath, writeReadings(readings));
    for (const name of done) for (const ext of ['txt', 'posts.json', 'jsonl']) rmSync(join(dir, `${name}.${ext}`));
  }
  report.push(`${count.read} of ${count.posts} posts read, ${count.rejected} rejected, ${count.suspect} suspect${add ? '; added' : ''}`);
  return report;
}

if (import.meta.main) {
  const [command, archiveDir = DEFAULT_ARCHIVE_DIR] = process.argv.slice(2);
  if (command === 'unread') {
    const names = await writeUnread(archiveDir);
    console.log(names.length ? `${names.length} batches in ${join(archiveDir, 'unread')}` : 'every post has a reading');
  } else if (command === 'check' || command === 'add') {
    console.log(checkAnswers(archiveDir, command === 'add').join('\n'));
  } else {
    console.error('usage: pnpm readings <unread|check|add> [archive directory]');
    process.exitCode = 2;
  }
}
