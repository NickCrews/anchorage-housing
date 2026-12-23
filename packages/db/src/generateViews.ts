/**
 * `pnpm --filter @anchorage-housing/db generate-views --name <change>`:
 * write the migration that brings the migrated views in line with their
 * definitions, if they differ.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { MIGRATIONS_FOLDER } from './connect.ts';
import { viewMigrationStatements } from './viewMigration.ts';

const { name } = parseArgs({ options: { name: { type: 'string' } } }).values;
if (name === undefined) {
  process.stderr.write('usage: generate-views --name <change>\n');
  process.exit(2);
}

const statements = await viewMigrationStatements();
if (statements.length === 0) {
  process.stdout.write('the migrations already create the views as defined\n');
} else {
  // Adds an empty migration, with its journal entry and snapshot.
  execFileSync('pnpm', ['exec', 'drizzle-kit', 'generate', '--custom', '--name', name], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    stdio: 'inherit',
  });
  const journal = JSON.parse(readFileSync(join(MIGRATIONS_FOLDER, 'meta', '_journal.json'), 'utf8')) as {
    entries: { tag: string }[];
  };
  const path = join(MIGRATIONS_FOLDER, `${journal.entries.at(-1)!.tag}.sql`);
  writeFileSync(path, `${statements.join('\n--> statement-breakpoint\n')}\n`);
  process.stdout.write(`wrote ${statements.length} statements to ${path}\n`);
}
