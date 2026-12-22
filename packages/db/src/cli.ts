/**
 * `anchorage-housing db <migrate|needs-migration|compact> [--db PATH]`:
 * maintenance of the database file. `packages/cli` calls `dbMain`.
 */

import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { describeError, log } from '@anchorage-housing/utils/log';

import { compact } from './compact.ts';
import { connect, needsMigration } from './connect.ts';

export const DB_USAGE = `usage: anchorage-housing db <command> [options]

commands:
  migrate          apply the migrations the database has not recorded and
                   recreate the views if they differ
  needs-migration  print true if migrate would change the schema or the views,
                   else false
  compact          rewrite the file without its unused space, after checking
                   that the copy holds everything the original does

options:
  --db PATH    the database (default: the repo's data/anchorage_housing.duckdb)
  -h, --help   show this message
`;

const COMMANDS = ['migrate', 'needs-migration', 'compact'] as const;
type Command = (typeof COMMANDS)[number];

function usageError(message: string): number {
  process.stderr.write(`${message}\n\n${DB_USAGE}`);
  return 2;
}

export async function dbMain(argv: string[], defaults: { db: string }): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      options: {
        db: { type: 'string', default: defaults.db },
        help: { type: 'boolean', short: 'h', default: false },
      },
      allowPositionals: true,
    });
  } catch (err) {
    return usageError(describeError(err));
  }
  const { values, positionals } = parsed;
  if (values.help) {
    process.stdout.write(DB_USAGE);
    return 0;
  }
  const [command, ...extra] = positionals;
  if (!COMMANDS.includes(command as Command)) {
    return usageError(command === undefined ? 'no db command given' : `unknown db command: ${command}`);
  }
  if (extra.length > 0) return usageError(`unexpected argument: ${extra[0]}`);

  const path = values.db;
  try {
    // Opening a missing file would create an empty database.
    if (!existsSync(path)) throw new Error(`no database at ${path}`);
    switch (command as Command) {
      case 'migrate':
        (await connect(path)).close();
        break;
      case 'needs-migration':
        process.stdout.write(`${await needsMigration(path)}\n`);
        break;
      case 'compact': {
        const { bytesBefore, bytesAfter } = await compact(path);
        process.stdout.write(`compacted ${path}: ${mebibytes(bytesBefore)} to ${mebibytes(bytesAfter)}\n`);
        break;
      }
    }
    return 0;
  } catch (err) {
    log.error(describeError(err));
    return 1;
  }
}

function mebibytes(bytes: number): string {
  return `${(bytes / 2 ** 20).toFixed(1)} MiB`;
}
