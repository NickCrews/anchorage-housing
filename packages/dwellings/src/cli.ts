/**
 * `anchorage-housing dwellings <command>`: resolve which dwelling each record
 * belongs to, review the result, and record facts under curated/dwellings/.
 *
 * Every command that reads the database first loads the files into it, so
 * what it shows follows the files as they are now.
 */

import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { connect } from '@anchorage-housing/db/connect';
import { recordCoverageSql } from '@anchorage-housing/db/linkageViews';
import { todayUtc } from '@anchorage-housing/utils/dates';
import { describeError } from '@anchorage-housing/utils/log';

import { checkFiles, initFiles, readFiles, writeFacts, type Place, type Review } from './files.ts';
import { newLodgingId } from './ids.ts';
import { DwellingFilesError, loadDwellings, unknownRecords } from './load.ts';
import { resolveDwellings } from './resolve.ts';

export const DWELLINGS_USAGE = `usage: anchorage-housing dwellings <command> [options]

commands:
  init        create the files under --dir if missing
  check       check the files, then name the records in them that --db does not
              have; exit 1 on a problem with the files
  load        check the files and load them into --db
  resolve     load the files, then work out which dwelling each record
              belongs to
  stats       dwellings by STR status, records by rule, conflicts by kind
  conflicts   dwellings the rules may have got wrong
                --kind KIND      only this kind
                --limit N        rows to show (default 50)
  show ID     a dwelling and the records linked to it
  place listing|registration ID PLACE...
              record where a listing or registration is, over what was recorded
              before. PLACE is a parcel id, or a parcel id and a unit:
              00108335000_A. Only a listing of several dwellings takes several.
  cover LISTING_ID REGISTRATION_ID
              record that a registration covers a listing, whatever it shows
                --not            it does not cover it
  add PLACE   record a dwelling that no listing or registration shows
  lodging-id  print a new id for a line in lodgings.csv

To undo a fact, delete its row. Git has the history of every file.

options:
  --dir PATH   the dwellings files (default: the repo's curated/dwellings/)
  --db PATH    the database (default: the repo's data/anchorage_housing.duckdb)
  --by WHO     who decides: a handle, or 'claude' for an agent
  --note TEXT  why
  --json       one JSON object per line (stats, conflicts, show)
  -h, --help   show this message
`;

export interface DwellingsPaths {
  dir: string;
  db: string;
}

function usageError(message: string): number {
  process.stderr.write(`${message}\n\n${DWELLINGS_USAGE}`);
  return 2;
}

const json = (value: unknown) => JSON.stringify(value, (_, v) => (typeof v === 'bigint' ? v.toString() : v));

function printRows(rows: Record<string, unknown>[], asJson: boolean): void {
  if (asJson) {
    for (const row of rows) process.stdout.write(`${json(row)}\n`);
    return;
  }
  if (rows.length === 0) {
    process.stdout.write('(none)\n');
    return;
  }
  const columns = Object.keys(rows[0]!);
  const cell = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'object' ? json(v) : String(v));
  const widths = columns.map((c) => Math.min(60, Math.max(c.length, ...rows.map((r) => cell(r[c]).length))));
  const line = (values: string[]) => values.map((v, i) => v.slice(0, widths[i]).padEnd(widths[i]!)).join('  ').trimEnd();
  process.stdout.write(`${line(columns)}\n${line(widths.map((w) => '-'.repeat(w)))}\n`);
  for (const row of rows) process.stdout.write(`${line(columns.map((c) => cell(row[c])))}\n`);
}

/** '00108335000_A' as a parcel and a unit. */
function parsePlace(text: string): Place {
  const [parcelId, ...unit] = text.split('_');
  return { parcelId: parcelId!, unit: unit.join('_') };
}

/** Run a `dwellings` command. Resolves to the exit code. */
export async function dwellingsMain(argv: string[], defaults: DwellingsPaths): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        dir: { type: 'string', default: defaults.dir },
        db: { type: 'string', default: defaults.db },
        by: { type: 'string' },
        note: { type: 'string', default: '' },
        kind: { type: 'string' },
        limit: { type: 'string', default: '50' },
        json: { type: 'boolean', default: false },
        not: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
  } catch (err) {
    return usageError(describeError(err));
  }
  const { values: o, positionals } = parsed;
  const [command, ...args] = positionals;
  if (o.help || !command) {
    process.stdout.write(DWELLINGS_USAGE);
    return o.help ? 0 : 2;
  }
  const dir = o.dir!;

  if (command === 'init') {
    await initFiles(dir);
    return 0;
  }
  if (command === 'lodging-id') {
    process.stdout.write(`${newLodgingId()}\n`);
    return 0;
  }
  if (['place', 'cover', 'add'].includes(command)) {
    if (!o.by) return usageError(`${command} needs --by`);
    return recordFact(dir, command, args, { decidedOn: todayUtc(), decidedBy: o.by, note: o.note! }, o.not!);
  }

  if (!existsSync(o.db!)) return usageError(`no database at ${o.db}`);
  const db = await connect(o.db!);
  try {
    const files = await loadDwellings(db, dir);
    switch (command) {
      case 'check':
        for (const line of await unknownRecords(db)) process.stdout.write(`${line}\n`);
        return 0;
      case 'load': {
        const counts = Object.entries(files).map(([file, rows]) => `${rows.length} ${file.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`)}`);
        process.stdout.write(`loaded ${counts.join(', ')}\n`);
        return 0;
      }
      case 'resolve': {
        const result = await resolveDwellings(db);
        await db.transaction(() => db.run(recordCoverageSql(todayUtc())));
        process.stdout.write(`${result.dwellings} dwellings identified, ${result.links} links\n`);
        return 0;
      }
      case 'stats':
        printRows(await db.rows('SELECT str_status, count(*) AS dwellings FROM dwellings GROUP BY ALL ORDER BY ALL'), o.json);
        printRows(await db.rows('SELECT source, rule, count(*) AS links FROM dwelling_links GROUP BY ALL ORDER BY ALL'), o.json);
        printRows(await db.rows('SELECT kind, count(DISTINCT dwelling_id) AS dwellings FROM dwelling_conflicts GROUP BY ALL ORDER BY ALL'), o.json);
        return 0;
      case 'conflicts': {
        const limit = Number(o.limit);
        if (!Number.isInteger(limit) || limit < 1) return usageError(`--limit ${o.limit} is not a positive whole number`);
        const rows = await db.rows(
          `SELECT c.kind, c.dwelling_id, d.address, d.str_status, c.detail
           FROM dwelling_conflicts c LEFT JOIN dwellings d USING (dwelling_id)
           WHERE ? IS NULL OR c.kind = ?
           ORDER BY c.kind, d.address, c.dwelling_id
           LIMIT ${limit}`,
          [o.kind ?? null, o.kind ?? null],
        );
        printRows(rows, o.json);
        return 0;
      }
      case 'show': {
        const [id] = args;
        if (!id) return usageError('show needs a dwelling id');
        const dwelling = await db.rows('SELECT * FROM dwellings WHERE dwelling_id = ?', [id]);
        if (dwelling.length === 0) {
          process.stderr.write(`no dwelling ${id}\n`);
          return 1;
        }
        if (o.json) process.stdout.write(`${json(dwelling[0])}\n`);
        else for (const [k, v] of Object.entries(dwelling[0]!)) process.stdout.write(`${k}: ${typeof v === 'object' && v !== null ? json(v) : v}\n`);
        process.stdout.write('\n');
        printRows(await db.rows('SELECT source, source_id, room, rule, evidence, decided_by, note FROM dwelling_links WHERE dwelling_id = ? ORDER BY ALL', [id]), o.json);
        return 0;
      }
      default:
        return usageError(`unknown command ${command}`);
    }
  } catch (err) {
    if (err instanceof DwellingFilesError) {
      process.stderr.write(`${err.message}\n`);
      return 1;
    }
    throw err;
  } finally {
    db.close();
  }
}

/** Write one fact to its file, unless the files would then have a problem. */
async function recordFact(dir: string, command: string, args: string[], review: Review, not: boolean): Promise<number> {
  const files = await readFiles(dir);
  let write: () => Promise<void>;
  if (command === 'place') {
    const [source, id, ...places] = args;
    if (!id || places.length === 0) return usageError('place needs listing or registration, its id and a place');
    if (source === 'listing') {
      const facts = places.map((p) => ({ listingId: id, ...parsePlace(p), ...review }));
      files.listingDwellings = [...files.listingDwellings.filter((f) => f.listingId !== id), ...facts];
      write = () => writeFacts(dir, 'listingDwellings', files.listingDwellings);
    } else if (source === 'registration') {
      if (places.length > 1) return usageError('a registration is for one place');
      files.registrationDwellings = [...files.registrationDwellings.filter((f) => f.registrationId !== id), { registrationId: id, ...parsePlace(places[0]!), ...review }];
      write = () => writeFacts(dir, 'registrationDwellings', files.registrationDwellings);
    } else return usageError(`${source} is not listing or registration`);
  } else if (command === 'cover') {
    const [listingId, registrationId] = args;
    if (!listingId || !registrationId) return usageError('cover needs LISTING_ID and REGISTRATION_ID');
    files.listingRegistrations = [
      ...files.listingRegistrations.filter((f) => f.listingId !== listingId || f.registrationId !== registrationId),
      { listingId, registrationId, verdict: not ? 'is_not' : 'is', ...review },
    ];
    write = () => writeFacts(dir, 'listingRegistrations', files.listingRegistrations);
  } else {
    if (args.length !== 1) return usageError('add needs one place');
    const at = parsePlace(args[0]!);
    files.dwellings = [...files.dwellings.filter((f) => f.parcelId !== at.parcelId || f.unit !== at.unit), { ...at, ...review }];
    write = () => writeFacts(dir, 'dwellings', files.dwellings);
  }
  const problems = checkFiles(files);
  if (problems.length) {
    process.stderr.write(`${problems.join('\n')}\nnothing recorded\n`);
    return 1;
  }
  await write();
  return 0;
}
