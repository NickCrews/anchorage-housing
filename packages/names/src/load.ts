/**
 * Loading the files into the database: check them, replace the `curated_`
 * tables, link by rule the names they leave, and log the load, in one
 * transaction. A file with a
 * problem leaves the tables as they were.
 */

import { execFileSync } from 'node:child_process';

import { defaultNamesData } from 'nicknames-curated';

import type { Database } from '@anchorage-housing/db/database';
import { recordCoverageSql } from '@anchorage-housing/db/linkageViews';
import { linkNamesSql } from '@anchorage-housing/db/nameViews';
import {
  curatedCohostLinks,
  curatedFormerIds,
  curatedHostLinks,
  curatedIgnoredNames,
  curatedMailDrops,
  curatedNameLinks,
  curatedNameLoadRuns,
  curatedOrgRelations,
  curatedOrgs,
  curatedPeople,
  nicknames,
} from '@anchorage-housing/db/schema';
import { todayUtc, toSqlTimestamp } from '@anchorage-housing/utils/dates';

import { checkFiles, NameFilesError, readFiles, type NameFiles } from './files.ts';

/** The commit `dir` is checked out at, or null outside a git checkout. */
function gitCommit(dir: string): string | null {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

/** Every pair of a first name and a nickname, each way. */
function nicknamePairs(): { name: string; nickname: string }[] {
  const pairs = new Map<string, { name: string; nickname: string }>();
  for (const [a, , b] of defaultNamesData()) {
    for (const [name, nickname] of [[a, b], [b, a]].map((pair) => pair.map((n) => n!.toUpperCase()))) {
      if (name !== nickname) pairs.set(`${name}=${nickname}`, { name: name!, nickname: nickname! });
    }
  }
  return [...pairs.values()];
}

const blank = (value: string) => (value.trim() === '' ? null : value);

/** Read, check and load the files in `dir`. Throws `NameFilesError` if they have problems. */
export async function loadNames(db: Database, dir: string): Promise<NameFiles> {
  const files = await readFiles(dir);
  const problems = checkFiles(files);
  if (problems.length) throw new NameFilesError(problems);

  await db.transaction(async () => {
    for (const table of [
      'curated_people',
      'curated_orgs',
      'curated_host_links',
      'curated_cohost_links',
      'curated_name_links',
      'curated_ignored_names',
      'curated_org_relations',
      'curated_mail_drops',
      'curated_former_ids',
      'nicknames',
    ]) {
      await db.run(`DELETE FROM ${table}`);
    }
    const noted = <T extends { note: string }>(row: T) => ({ ...row, note: blank(row.note) });
    await db.appendRows(curatedPeople, files.people.map((p) => ({ ...noted(p), name: blank(p.name) })));
    await db.appendRows(curatedOrgs, files.orgs.map((o) => ({ ...noted(o), kind: blank(o.kind), name: blank(o.name) })));
    await db.appendRows(curatedHostLinks, files.hostLinks.map((l) => ({ ...noted(l), hostId: BigInt(l.hostId) })));
    await db.appendRows(curatedCohostLinks, files.cohostLinks.map((l) => ({ ...noted(l), hostProfileId: BigInt(l.hostProfileId) })));
    await db.appendRows(
      curatedNameLinks,
      files.nameLinks.map((l) => ({ ...noted(l), exampleName: blank(l.exampleName), exampleAddress: blank(l.exampleAddress) })),
    );
    await db.appendRows(curatedIgnoredNames, files.ignoredNames.map(noted));
    await db.appendRows(curatedOrgRelations, files.orgRelations.map(noted));
    await db.appendRows(curatedMailDrops, files.mailDrops.map(noted));
    await db.appendRows(curatedFormerIds, files.formerIds);
    await db.appendRows(nicknames, nicknamePairs());
    await db.run(linkNamesSql());
    await db.orm.insert(curatedNameLoadRuns).values({
      loadedAt: toSqlTimestamp(new Date()),
      gitCommit: gitCommit(dir),
      facts: Object.values(files).reduce((sum, rows) => sum + rows.length, 0),
    });
    await db.run(recordCoverageSql(todayUtc()));
  });
  return files;
}
