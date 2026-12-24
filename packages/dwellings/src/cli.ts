/**
 * `anchorage-housing dwellings <command>`: run the rules, review what they
 * found, and record decisions under curated/dwellings/.
 *
 * Every command that reads the database first loads the files into it, so
 * what it shows follows the files as they are now.
 */

import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { connect } from '@anchorage-housing/db/connect';
import type { Database } from '@anchorage-housing/db/database';
import {
  DWELLING_CORRECTABLE_FIELDS,
  DWELLING_SOURCES,
  type DwellingCorrectableField,
  type DwellingSource,
  type DwellingVerdict,
} from '@anchorage-housing/db/dwellingViews';
import { isIsoDate, todayUtc, type IsoDate } from '@anchorage-housing/utils/dates';
import { describeError } from '@anchorage-housing/utils/log';

import { assignDwellings } from './assign.ts';
import { appendCorrections, appendDecisions, appendDwellings, appendMerges, appendRegistrationMatches, initFiles } from './files.ts';
import { newDwellingId, newLodgingId } from './ids.ts';
import { DwellingFilesError, loadDwellings, readAndCheck } from './load.ts';

export const DWELLINGS_USAGE = `usage: anchorage-housing dwellings <command> [options]

commands:
  init        create the files under --dir if missing
  check       check the files against --db; exit 1 on a problem
  load        check the files and load them into --db
  assign      load the files, then run the rules and record what changed
                --on DATE        the date to record (default: today, UTC)
                --allow-large-change
                                 accept a large jump in the parcels' living units
  stats       dwellings by STR status, records by rule, conflicts by kind
  conflicts   dwellings the rules may have got wrong
                --kind KIND      only this kind
                --limit N        rows to show (default 50)
  show ID     a dwelling, its members and its history
  decide SOURCE SOURCE_ID
              record that a ${DWELLING_SOURCES.join(', ')} belongs to a dwelling;
              for a listing of several dwellings, run it for each
                --dwelling ID | --new (with --street, --unit, --parcel)
                --room ROOM      it is this room of the dwelling
                --not            it does not belong to it
  correct ID FIELD VALUE
              set a dwelling's ${DWELLING_CORRECTABLE_FIELDS.join(', ')}; '' clears it
  merge FROM INTO
              record that two dwellings are one; FROM resolves to INTO.
              merge FROM FROM undoes it.
  lodging-id  print a new id for a line in lodgings.csv
  match LISTING_ID REGISTRATION_ID
              record that a registration covers a listing whose page does not
              show it: it shows nothing, Exempt, or an id not on file
                --not            it does not cover it
  new         create a dwelling no rule found and print its id
                --street STREET  normalized: '400 TURPIN ST'
                --unit UNIT      the unit designator: '8'
                --parcel ID      its parcel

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

/** Whether `db` has the record a decision names. */
async function recordExists(db: Database, source: DwellingSource, sourceId: string): Promise<boolean> {
  const sql = {
    parcel: 'SELECT count(*) FROM property_parcels WHERE parcel_id = ?',
    registration: 'SELECT count(*) FROM registrations WHERE registration_id = ?',
    listing: 'SELECT count(*) FROM listings WHERE listing_id::VARCHAR = ?',
  }[source];
  return (await db.count(sql, [sourceId])) > 0;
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
        on: { type: 'string' },
        kind: { type: 'string' },
        limit: { type: 'string', default: '50' },
        'allow-large-change': { type: 'boolean', default: false },
        json: { type: 'boolean', default: false },
        dwelling: { type: 'string' },
        new: { type: 'boolean', default: false },
        room: { type: 'string', default: '' },
        not: { type: 'boolean', default: false },
        street: { type: 'string', default: '' },
        unit: { type: 'string', default: '' },
        parcel: { type: 'string', default: '' },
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
  const today = todayUtc();

  if (command === 'init') {
    await initFiles(dir);
    return 0;
  }

  if (command === 'lodging-id') {
    process.stdout.write(`${newLodgingId()}\n`);
    return 0;
  }
  const needsBy = ['decide', 'correct', 'merge', 'match', 'new'].includes(command);
  if (needsBy && !o.by) return usageError(`${command} needs --by`);
  if (!existsSync(o.db!) && command !== 'check') return usageError(`no database at ${o.db}`);
  const db = await connect(o.db!);
  try {
    switch (command) {
      case 'check': {
        const { problems } = await readAndCheck(db, dir);
        for (const p of problems) process.stderr.write(`${p}\n`);
        return problems.length ? 1 : 0;
      }
      case 'load': {
        const files = await loadDwellings(db, dir);
        process.stdout.write(
          `loaded ${files.dwellings.length} dwellings, ${files.decisions.length} decisions, ${files.corrections.length} corrections, ${files.merges.length} merges, ${files.registrationMatches.length} registration matches\n`,
        );
        return 0;
      }
      case 'assign': {
        const on = (o.on ?? today) as IsoDate;
        if (!isIsoDate(on)) return usageError(`--on ${on} is not YYYY-MM-DD`);
        await loadDwellings(db, dir);
        const result = await assignDwellings(db, on, { allowLargeChange: o['allow-large-change'] });
        process.stdout.write(`minted ${result.minted} dwellings, ${result.assigned} placements, ended ${result.ended}\n`);
        return 0;
      }
      case 'stats': {
        await loadDwellings(db, dir);
        printRows(await db.rows('SELECT str_status, count(*) AS dwellings FROM dwellings GROUP BY ALL ORDER BY ALL'), o.json);
        printRows(
          await db.rows('SELECT source, rule, count(*) AS records FROM dwelling_members GROUP BY ALL ORDER BY ALL'),
          o.json,
        );
        printRows(await db.rows('SELECT kind, count(DISTINCT dwelling_id) AS dwellings FROM dwelling_conflicts GROUP BY ALL ORDER BY ALL'), o.json);
        return 0;
      }
      case 'conflicts': {
        await loadDwellings(db, dir);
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
        await loadDwellings(db, dir);
        const redirect = await db.rows<{ redirect_to: string | null; reason: string; parcel_id: string | null }>(
          'SELECT redirect_to, reason, parcel_id FROM dwelling_redirects WHERE dwelling_id = ?',
          [id],
        );
        if (redirect[0]?.reason === 'retired') {
          process.stderr.write(`${id} was retired: the Muni counts fewer living units on parcel ${redirect[0].parcel_id}\n`);
          return 1;
        }
        if (redirect.length) process.stderr.write(`${id} was ${redirect[0]!.reason}; showing ${redirect[0]!.redirect_to ?? 'nothing'}\n`);
        const shown = redirect[0]?.redirect_to ?? (redirect.length ? null : id);
        if (!shown) return 1;
        const dwelling = await db.rows('SELECT * FROM dwellings WHERE dwelling_id = ?', [shown]);
        if (dwelling.length === 0) {
          process.stderr.write(`no dwelling ${shown}\n`);
          return 1;
        }
        if (o.json) process.stdout.write(`${json(dwelling[0])}\n`);
        else for (const [k, v] of Object.entries(dwelling[0]!)) process.stdout.write(`${k}: ${typeof v === 'object' && v !== null ? json(v) : v}\n`);
        process.stdout.write('\n');
        printRows(await db.rows('SELECT source, source_id, record_dwellings, room, rule, since FROM dwelling_members WHERE dwelling_id = ? ORDER BY ALL', [shown]), o.json);
        process.stdout.write('\n');
        printRows(await db.rows('SELECT on_date, event, actor, detail, recorded_dwelling_id FROM dwelling_history WHERE dwelling_id = ? ORDER BY on_date, event', [shown]), o.json);
        return 0;
      }
      case 'decide': {
        const [source, sourceId] = args as [DwellingSource | undefined, string | undefined];
        if (!source || !DWELLING_SOURCES.includes(source) || !sourceId) return usageError(`decide needs SOURCE (${DWELLING_SOURCES.join(', ')}) and SOURCE_ID`);
        if (Boolean(o.dwelling) === o.new) return usageError('decide needs one of --dwelling and --new');
        if (!(await recordExists(db, source, sourceId))) {
          process.stderr.write(`no ${source} ${sourceId} in ${o.db}; nothing recorded\n`);
          return 1;
        }
        const verdict: DwellingVerdict = o.not ? 'is_not' : 'is';
        let dwellingId = o.dwelling!;
        if (o.new) {
          dwellingId = newDwellingId();
          await appendDwellings(dir, [
            { dwellingId, createdOn: today, createdBy: o.by!, street: o.street!, unit: o.unit!, parcelId: o.parcel!, note: o.note! },
          ]);
        }
        await appendDecisions(dir, [
          { decidedOn: today, decidedBy: o.by!, source, sourceId, verdict, dwellingId, room: o.room!, note: o.note! },
        ]);
        process.stdout.write(`${source} ${sourceId} ${verdict} ${dwellingId}\n`);
        break;
      }
      case 'correct': {
        const [dwellingId, field, value] = args as [string | undefined, DwellingCorrectableField | undefined, string | undefined];
        if (!dwellingId || !field || value === undefined) return usageError('correct needs ID FIELD VALUE');
        await appendCorrections(dir, [{ decidedOn: today, decidedBy: o.by!, dwellingId, field, value, note: o.note! }]);
        break;
      }
      case 'merge': {
        const [from, into] = args;
        if (!from || !into) return usageError('merge needs FROM and INTO');
        await appendMerges(dir, [{ decidedOn: today, decidedBy: o.by!, dwellingId: from, mergedInto: into, note: o.note! }]);
        break;
      }
      case 'match': {
        const [listingId, registrationId] = args;
        if (!listingId || !registrationId) return usageError('match needs LISTING_ID and REGISTRATION_ID');
        for (const [source, id] of [['listing', listingId], ['registration', registrationId]] as const) {
          if (!(await recordExists(db, source, id))) {
            process.stderr.write(`no ${source} ${id} in ${o.db}; nothing recorded\n`);
            return 1;
          }
        }
        const verdict = o.not ? 'is_not' : 'is';
        await appendRegistrationMatches(dir, [{ decidedOn: today, decidedBy: o.by!, listingId, registrationId, verdict, note: o.note! }]);
        process.stdout.write(`listing ${listingId} ${verdict} ${registrationId}\n`);
        break;
      }
      case 'new': {
        if (!o.street && !o.parcel) return usageError('new needs --street or --parcel');
        const dwellingId = newDwellingId();
        await appendDwellings(dir, [
          { dwellingId, createdOn: today, createdBy: o.by!, street: o.street!, unit: o.unit!, parcelId: o.parcel!, note: o.note! },
        ]);
        process.stdout.write(`${dwellingId}\n`);
        break;
      }
      default:
        return usageError(`unknown command ${command}`);
    }
    // A command that wrote to the files checks them; a problem is reported, not left for CI.
    const { problems } = await readAndCheck(db, dir);
    for (const p of problems) process.stderr.write(`${p}\n`);
    return problems.length ? 1 : 0;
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
