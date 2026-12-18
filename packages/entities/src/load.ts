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
  curatedEntities,
  curatedEntityDecisions,
  curatedEntityRelations,
} from '@anchorage-housing/db/schema';
import { toSqlTimestamp } from '@anchorage-housing/utils/dates';

import { checkFiles, readFiles, type EntityFiles } from './files.ts';

export class EntityFilesError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`the entities files have ${problems.length} problem(s):\n${problems.join('\n')}`);
    this.name = 'EntityFilesError';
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

/** Read, check and load the files in `dir`. Throws `EntityFilesError` if they have problems. */
export async function loadEntities(db: Database, dir: string): Promise<EntityFiles> {
  const files = await readFiles(dir);
  const problems = checkFiles(files);
  if (problems.length) throw new EntityFilesError(problems);

  await db.transaction(async () => {
    for (const table of ['curated_entities', 'curated_entity_decisions', 'curated_entity_relations', 'curated_mail_drops']) {
      await db.run(`DELETE FROM ${table}`);
    }
    await db.appendRows(curatedEntities, files.entities.map((p) => ({ entityId: p.entityId, kind: p.kind, name: p.name, note: p.note || null })));
    await db.appendRows(
      curatedEntityDecisions,
      files.decisions.map((d, i) => ({
        seq: i + 1,
        decidedOn: d.decidedOn,
        decidedBy: d.decidedBy,
        nameKey: d.nameKey,
        addressKey: d.addressKey,
        verdict: d.verdict,
        entityId: d.entityId,
        exampleName: d.exampleName || null,
        exampleAddress: d.exampleAddress || null,
        note: d.note || null,
      })),
    );
    await db.appendRows(
      curatedEntityRelations,
      files.relations.map((r, i) => ({
        seq: i + 1,
        decidedOn: r.decidedOn,
        decidedBy: r.decidedBy,
        entityId: r.entityId,
        relation: r.relation,
        otherEntityId: r.otherEntityId,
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
      entities: files.entities.length,
      decisions: files.decisions.length,
      relations: files.relations.length,
      mailDrops: files.mailDrops.length,
    });
  });
  return files;
}
