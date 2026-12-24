/**
 * Loading the files into the database: check them, then replace the
 * `curated_dwelling`, `curated_lodging` and `curated_registration_matches` tables and log the load in one transaction. A file with
 * a problem leaves the tables as they were.
 */

import { execFileSync } from 'node:child_process';

import type { Database } from '@anchorage-housing/db/database';
import {
  curatedDwellingCorrections,
  curatedDwellingDecisions,
  curatedDwellingLoadRuns,
  curatedDwellingMerges,
  curatedDwellings,
  curatedLodgingDecisions,
  curatedLodgings,
  curatedRegistrationMatches,
} from '@anchorage-housing/db/schema';
import { toSqlTimestamp } from '@anchorage-housing/utils/dates';

import { checkFiles, readFiles, type DwellingFiles } from './files.ts';

export class DwellingFilesError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`the dwellings files have ${problems.length} problem(s):\n${problems.join('\n')}`);
    this.name = 'DwellingFilesError';
    this.problems = problems;
  }
}

/** The commit `dir` is checked out at, or null outside a git checkout. */
function gitCommit(dir: string): string | null {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

/** The dwelling ids the rules minted. */
export async function mintedIds(db: Database): Promise<Set<string>> {
  const rows = await db.rows<{ dwelling_id: string }>('SELECT dwelling_id FROM dwelling_ids');
  return new Set(rows.map((r) => r.dwelling_id));
}

/** Read the files in `dir` and their problems against `db`. */
export async function readAndCheck(db: Database, dir: string): Promise<{ files: DwellingFiles; problems: string[] }> {
  const files = await readFiles(dir);
  return { files, problems: checkFiles(files, await mintedIds(db)) };
}

const blank = (value: string) => (value.trim() === '' ? null : value);

/** Read, check and load the files in `dir`. Throws `DwellingFilesError` if they have problems. */
export async function loadDwellings(db: Database, dir: string): Promise<DwellingFiles> {
  const { files, problems } = await readAndCheck(db, dir);
  if (problems.length) throw new DwellingFilesError(problems);

  await db.transaction(async () => {
    for (const table of [
      'curated_dwellings',
      'curated_dwelling_decisions',
      'curated_dwelling_corrections',
      'curated_dwelling_merges',
      'curated_lodgings',
      'curated_lodging_decisions',
      'curated_registration_matches',
    ]) {
      await db.run(`DELETE FROM ${table}`);
    }
    await db.appendRows(
      curatedDwellings,
      files.dwellings.map((d) => ({
        dwellingId: d.dwellingId,
        createdOn: d.createdOn,
        createdBy: d.createdBy,
        street: blank(d.street),
        unit: blank(d.unit),
        parcelId: blank(d.parcelId),
        note: blank(d.note),
      })),
    );
    await db.appendRows(
      curatedDwellingDecisions,
      files.decisions.map((d, i) => ({
        seq: i + 1,
        decidedOn: d.decidedOn,
        decidedBy: d.decidedBy,
        source: d.source,
        sourceId: d.sourceId,
        verdict: d.verdict,
        dwellingId: d.dwellingId,
        room: blank(d.room),
        note: blank(d.note),
      })),
    );
    await db.appendRows(
      curatedDwellingCorrections,
      files.corrections.map((c, i) => ({
        seq: i + 1,
        decidedOn: c.decidedOn,
        decidedBy: c.decidedBy,
        dwellingId: c.dwellingId,
        field: c.field,
        value: c.value,
        note: blank(c.note),
      })),
    );
    await db.appendRows(
      curatedDwellingMerges,
      files.merges.map((m, i) => ({
        seq: i + 1,
        decidedOn: m.decidedOn,
        decidedBy: m.decidedBy,
        dwellingId: m.dwellingId,
        mergedInto: m.mergedInto,
        note: blank(m.note),
      })),
    );
    await db.appendRows(curatedLodgings, files.lodgings);
    await db.appendRows(
      curatedLodgingDecisions,
      files.lodgingDecisions.map((d, i) => ({ ...d, seq: i + 1, lodgingId: blank(d.lodgingId), note: blank(d.note) })),
    );
    await db.appendRows(
      curatedRegistrationMatches,
      files.registrationMatches.map((m, i) => ({
        seq: i + 1,
        decidedOn: m.decidedOn,
        decidedBy: m.decidedBy,
        listingId: BigInt(m.listingId),
        registrationId: m.registrationId,
        verdict: m.verdict,
        note: blank(m.note),
      })),
    );
    await db.orm.insert(curatedDwellingLoadRuns).values({
      loadedAt: toSqlTimestamp(new Date()),
      gitCommit: gitCommit(dir),
      dwellings: files.dwellings.length,
      decisions: files.decisions.length,
      corrections: files.corrections.length,
      merges: files.merges.length,
      registrationMatches: files.registrationMatches.length,
    });
  });
  return files;
}
