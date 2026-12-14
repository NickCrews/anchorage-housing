/**
 * Loading the files into the database: check them, then replace the
 * `curated_` tables and log the load in one transaction. A file with a
 * problem leaves the tables as they were.
 */

import { execFileSync } from 'node:child_process';

import type { Database } from '@anchorage-housing/db/database';
import {
  curatedLoadRuns,
  curatedMailDrops,
  curatedParties,
  curatedPartyDecisions,
  curatedPartyRelations,
} from '@anchorage-housing/db/schema';
import { toSqlTimestamp } from '@anchorage-housing/utils/dates';

import { checkFiles, readFiles, type PartyFiles } from './files.ts';

export class PartyFilesError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`the parties files have ${problems.length} problem(s):\n${problems.join('\n')}`);
    this.name = 'PartyFilesError';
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

/** Read, check and load the files in `dir`. Throws `PartyFilesError` if they have problems. */
export async function loadParties(db: Database, dir: string): Promise<PartyFiles> {
  const files = await readFiles(dir);
  const problems = checkFiles(files);
  if (problems.length) throw new PartyFilesError(problems);

  await db.transaction(async () => {
    for (const table of ['curated_parties', 'curated_party_decisions', 'curated_party_relations', 'curated_mail_drops']) {
      await db.run(`DELETE FROM ${table}`);
    }
    await db.appendRows(curatedParties, files.parties.map((p) => ({ partyId: p.partyId, kind: p.kind, name: p.name, note: p.note || null })));
    await db.appendRows(
      curatedPartyDecisions,
      files.decisions.map((d, i) => ({
        seq: i + 1,
        decidedOn: d.decidedOn,
        decidedBy: d.decidedBy,
        nameKey: d.nameKey,
        addressKey: d.addressKey,
        verdict: d.verdict,
        partyId: d.partyId,
        exampleName: d.exampleName || null,
        exampleAddress: d.exampleAddress || null,
        note: d.note || null,
      })),
    );
    await db.appendRows(
      curatedPartyRelations,
      files.relations.map((r, i) => ({
        seq: i + 1,
        decidedOn: r.decidedOn,
        decidedBy: r.decidedBy,
        partyId: r.partyId,
        relation: r.relation,
        otherPartyId: r.otherPartyId,
        verdict: r.verdict,
        note: r.note || null,
      })),
    );
    await db.appendRows(
      curatedMailDrops,
      files.mailDrops.map((m) => ({ addressKey: m.addressKey, decidedOn: m.decidedOn, decidedBy: m.decidedBy, note: m.note || null })),
    );
    await db.orm.insert(curatedLoadRuns).values({
      loadedAt: toSqlTimestamp(new Date()),
      gitCommit: gitCommit(dir),
      parties: files.parties.length,
      decisions: files.decisions.length,
      relations: files.relations.length,
      mailDrops: files.mailDrops.length,
    });
  });
  return files;
}
