/**
 * `anchorage-housing names <command>`: review and record linking decisions.
 *
 * Every command that reads the database first loads the files into it, so
 * what it shows follows the files as they are now.
 */

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';

import { connect } from '@anchorage-housing/db/connect';
import type { Database } from '@anchorage-housing/db/database';
import { ORG_KINDS, ORG_RELATIONS, VERDICTS, type OrgKind, type OrgRelation, type Verdict } from '@anchorage-housing/db/nameViews';
import { todayUtc } from '@anchorage-housing/utils/dates';
import { describeError } from '@anchorage-housing/utils/log';

import {
  checkFiles,
  initFiles,
  mergeIds,
  NameFilesError,
  newOrgId,
  newPersonId,
  readFiles,
  setFact,
  writeFiles,
  type NameFiles,
  type Review,
} from './files.ts';
import { loadNames } from './load.ts';
import { exampleMentions, linkageStats, proposals, unknownStateIds, voterProposalGroups, type EvidenceKey } from './review.ts';

const KINDS = ['person', ...ORG_KINDS] as const;
type Kind = 'person' | OrgKind;

export const NAMES_USAGE = `usage: anchorage-housing names <command> [options]

An id is a voter's (psnvoter1234), a State filing's (orgstate1234), or one made
here for a person or organization the State does not list (psnmanual...,
orgmanual...).

commands:
  init        create the files under --dir if missing
  check       check the files; exit 1 on a problem
  load        check the files and load them into --db
  stats       mentions by source and role: linked, conflict, unlinked
  propose     unlinked evidence keys and who they might be, keys behind active
              short-term rentals first
                --council NAME   only keys with STR mentions in this community council
                --all            include keys behind no active STR
                --limit N        keys to show (default 50)
                --json           one JSON object per line
  voters      people made here and the voters they might be, people behind more
              active short-term rentals first
                --id ID          only this person
                --evidence       only voters with evidence beyond the name
                --limit N        people to show (default 50)
                --json           one JSON object per person and line: their
                                 names, mailing addresses and parcels, and
                                 the candidate voters, each with the line
                                 for apply that makes the two one
  decide      record who an evidence key names
                --name-key KEY          the key's name_key
                --address-key KEY | --any-address
                --id ID | --new-kind KIND --new-name NAME
                                        KIND: ${KINDS.join(', ')}
                --includes              it names this one among others,
                                        as 'SMITH JOHN & JANE' names two people
                --not                   it does not name this one
                                        (default: it names this one alone)
  apply FILE  record facts from a JSON-lines file, one per line:
                {"name_key", "address_key", "linked_id" | "new":
                 {"ref", "kind", "name", "note"?}, "verdict"?, "note"?}
                {"former_id", "linked_id", "note"?}, as merge
              verdict is is (the default), includes or is_not.
              Lines with the same new.ref share one new person or organization.
  ignore NAME_KEY
              record a name that names nobody
  mail-drop ADDRESS_KEY
              record an address key that unrelated people share
  relate ID RELATION ORG_ID
              record what a person or organization is to an organization:
              ${ORG_RELATIONS.join(', ')};
              --not to rule it out
  merge FROM INTO
              make FROM and INTO one, under the id INTO: everything recorded
              about FROM is about INTO, and FROM becomes a former id

A fact about the same thing as one already in the files replaces it. decide and
apply check each key against --db when it exists: a key no mention or voter
has is an error, and nothing is recorded.

options:
  --dir PATH   the files (default: the repo's curated/names/)
  --db PATH    the database (default: the repo's data/anchorage_housing.duckdb)
  --by WHO     who decides: a handle, or 'claude' for an agent (decide,
               apply, ignore, mail-drop, relate, merge)
  --note TEXT  why
  -h, --help   show this message
`;

export interface NamesPaths {
  dir: string;
  db: string;
}

function usageError(message: string): number {
  process.stderr.write(`${message}\n\n${NAMES_USAGE}`);
  return 2;
}

interface ApplyLine {
  name_key?: string;
  address_key?: string;
  linked_id?: string;
  new?: { ref: string; kind: Kind; name: string; note?: string };
  verdict?: Verdict;
  note?: string;
  former_id?: string;
}

interface Link extends EvidenceKey {
  linkedId: string;
  verdict: Verdict;
  review: Review;
}

/** Add a person or organization the State does not list, and give its id. */
function addNew(files: NameFiles, kind: Kind, name: string, review: Review): string {
  if (kind === 'person') {
    const personId = newPersonId();
    files.people.push({ personId, name, ...review });
    return personId;
  }
  const orgId = newOrgId();
  files.orgs.push({ orgId, kind, name, ...review });
  return orgId;
}

/** Record each link, in the file for host accounts, for co-hosts or for other names. */
function setLinks(files: NameFiles, links: readonly Link[], examples: Awaited<ReturnType<typeof exampleMentions>> | undefined): void {
  links.forEach(({ nameKey, addressKey, linkedId, verdict, review }, i) => {
    const hostId = /^AIRBNB HOST (\d+)$/.exec(nameKey)?.[1];
    const hostProfileId = /^AIRBNB COHOST (\d+)$/.exec(nameKey)?.[1];
    if (hostId !== undefined) setFact(files, 'hostLinks', { hostId, linkedId, verdict, ...review });
    else if (hostProfileId !== undefined) setFact(files, 'cohostLinks', { hostProfileId, linkedId, verdict, ...review });
    else {
      setFact(files, 'nameLinks', {
        nameKey, addressKey, linkedId, verdict,
        exampleName: examples?.[i]?.name ?? '',
        exampleAddress: examples?.[i]?.address ?? '',
        ...review,
      });
    }
  });
}

/** Run a `names` command. Resolves to the exit code. */
export async function namesMain(argv: string[], defaults: NamesPaths): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      options: {
        dir: { type: 'string', default: defaults.dir },
        db: { type: 'string', default: defaults.db },
        by: { type: 'string' },
        note: { type: 'string', default: '' },
        council: { type: 'string' },
        all: { type: 'boolean', default: false },
        limit: { type: 'string', default: '50' },
        json: { type: 'boolean', default: false },
        evidence: { type: 'boolean', default: false },
        'name-key': { type: 'string' },
        'address-key': { type: 'string' },
        'any-address': { type: 'boolean', default: false },
        id: { type: 'string' },
        'new-kind': { type: 'string' },
        'new-name': { type: 'string' },
        not: { type: 'boolean', default: false },
        includes: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
      allowPositionals: true,
    });
  } catch (err) {
    return usageError(describeError(err));
  }
  const { values, positionals } = parsed;
  if (values.help) {
    process.stdout.write(NAMES_USAGE);
    return 0;
  }
  const [command, ...args] = positionals;
  const dir = values.dir;
  const by = values.by?.trim() ?? '';
  const review: Review = { decidedOn: todayUtc(), decidedBy: by, note: values.note };
  const hasDb = existsSync(values.db);

  const withDb = async <T>(body: (db: Database) => Promise<T>): Promise<T> => {
    const db = await connect(values.db);
    try {
      await loadNames(db, dir);
      return await body(db);
    } finally {
      db.close();
    }
  };
  /** Say which of `ids` the State does not have, if any. */
  const reportUnknown = async (ids: string[]): Promise<boolean> => {
    const unknown = hasDb ? await withDb((db) => unknownStateIds(db, ids)) : [];
    if (unknown.length) process.stderr.write(`the State has no voter or filing: ${unknown.join(', ')}; nothing recorded\n`);
    return unknown.length > 0;
  };

  try {
    switch (command) {
      case 'init': {
        await initFiles(dir);
        return 0;
      }
      case 'check': {
        const problems = checkFiles(await readFiles(dir));
        for (const problem of problems) process.stderr.write(`${problem}\n`);
        if (problems.length === 0) process.stdout.write('the names files have no problems\n');
        return problems.length ? 1 : 0;
      }
      case 'load': {
        const files = await withDb(() => readFiles(dir));
        process.stdout.write(
          `loaded ${files.people.length} people, ${files.orgs.length} organizations, ${files.hostLinks.length} host links, ${files.cohostLinks.length} co-host links, ` +
            `${files.nameLinks.length} name links, ${files.orgRelations.length} relations\n`,
        );
        return 0;
      }
      case 'stats': {
        const rows = await withDb(linkageStats);
        process.stdout.write('source\trole\tmentions\tlinked\tlinked_by_rule\tconflict\tignored\tunlinked\tstr_mentions\tstr_linked\tstr_linked_by_rule\tstr_unlinked\n');
        for (const r of rows) {
          process.stdout.write(
            [r.source, r.role, r.mentions, r.linked, r.linked_by_rule, r.conflict, r.ignored, r.unlinked, r.str_mentions, r.str_linked, r.str_linked_by_rule, r.str_unlinked].join('\t') + '\n',
          );
        }
        return 0;
      }
      case 'propose': {
        const limit = Number(values.limit);
        if (!(Number.isInteger(limit) && limit > 0)) return usageError(`--limit: not a positive whole number: ${values.limit}`);
        const rows = await withDb((db) =>
          proposals(db, { limit, all: values.all, ...(values.council === undefined ? {} : { council: values.council }) }),
        );
        if (values.json) {
          for (const row of rows) process.stdout.write(`${JSON.stringify(row)}\n`);
          return 0;
        }
        let key = '';
        for (const r of rows) {
          const thisKey = `${r.name_key}\u0000${r.address_key}`;
          if (thisKey !== key) {
            key = thisKey;
            process.stdout.write(
              `\n${r.example_name}  |  ${r.example_address ?? ''}\n` +
                `  key: --name-key '${r.name_key}' --address-key '${r.address_key}'\n` +
                `  ${r.mentions} mentions (${r.str_mentions} behind active listings or registrations` +
                `${r.str_community_councils?.length ? ` in ${r.str_community_councils.join(', ')}` : ''}); ` +
                `${r.roles.join(', ')} in ${r.sources.join(', ')}\n`,
            );
          }
          if (r.rule === 'new') {
            process.stdout.write(`  nobody known${r.related_keys?.length ? `; related unlinked: ${r.related_keys.join('; ')}` : ''}\n`);
          } else {
            process.stdout.write(
              `  ${r.rule}${r.shares_word ? ' (shares a word)' : ''}: ${r.linked_id} ${r.linked_name} (${r.linked_kind})\n`,
            );
          }
        }
        return 0;
      }
      case 'voters': {
        const limit = Number(values.limit);
        if (!(Number.isInteger(limit) && limit > 0)) return usageError(`--limit: not a positive whole number: ${values.limit}`);
        const groups = await withDb((db) =>
          voterProposalGroups(db, { limit, evidence: values.evidence, ...(values.id === undefined ? {} : { personId: values.id }) }),
        );
        if (values.json) {
          for (const group of groups) process.stdout.write(`${JSON.stringify(group)}\n`);
          return 0;
        }
        for (const g of groups) {
          process.stdout.write(
            `\n${g.linked_id} ${g.linked_name}: ${g.name_matches} voters by name; ${g.str_holdings} STR parcels and listings hosted\n` +
              `  as ${g.names.join('; ')}\n` +
              (g.mailing_addresses.length ? `  mail ${g.mailing_addresses.join('; ')}\n` : '') +
              (g.owned_parcels.length
                ? `  owns ${g.owned_parcels.map((p) => `${p.address ?? p.parcel_id}${p.primary_residence_exemption ? ' (primary residence)' : ''}`).join('; ')}\n`
                : ''),
          );
          for (const r of g.candidates) {
            const residence = r.residence_address ? `${r.residence_address}, ${r.residence_city ?? ''} ${r.residence_zip ?? ''}` : 'PRIVATE';
            const middle = r.middle_name_agrees === null ? '' : r.middle_name_agrees ? '; middle name agrees' : '; middle name differs';
            process.stdout.write(
              `  voter ${r.voter_name}  |  lives ${residence}  |  mail ${r.mailing_address}\n` +
                `    ${r.evidence.length ? r.evidence.join(', ') : 'name only'}${middle}\n` +
                `    same person: merge ${g.linked_id} ${r.decision.linked_id}\n` +
                `    someone else: decide --name-key '${r.name_key}' --address-key '${r.address_key}' --id ${g.linked_id} --not\n`,
            );
          }
        }
        return 0;
      }
      case 'decide': {
        const nameKey = values['name-key'];
        if (!nameKey) return usageError('decide: --name-key is required');
        if (values['any-address'] === (values['address-key'] !== undefined)) {
          return usageError('decide: give one of --address-key or --any-address');
        }
        if (!by) return usageError('decide: --by is required');
        const addressKey = values['address-key'] ?? '';
        const isNew = values['new-kind'] !== undefined || values['new-name'] !== undefined;
        if (isNew === (values.id !== undefined)) return usageError('decide: give one of --id or --new-kind with --new-name');
        if (isNew && values.not) return usageError('decide: --not needs an existing --id');
        if (values.not && values.includes) return usageError('decide: give at most one of --includes and --not');
        const kind = values['new-kind'] as Kind;
        const newName = values['new-name']?.trim();
        if (isNew && !KINDS.includes(kind)) return usageError(`decide: --new-kind is one of ${KINDS.join(', ')}`);
        if (isNew && !newName) return usageError('decide: --new-name is required with --new-kind');
        const examples = hasDb ? await withDb((db) => exampleMentions(db, [{ nameKey, addressKey }])) : undefined;
        if (examples && !examples[0]) {
          process.stderr.write('decide: no mention or voter has this key; nothing recorded\n');
          return 1;
        }
        if (values.id !== undefined && (await reportUnknown([values.id]))) return 1;
        const files = await readFiles(dir);
        const linkedId = values.id ?? addNew(files, kind, newName!, { ...review, note: '' });
        const verdict = values.not ? 'is_not' : values.includes ? 'includes' : 'is';
        setLinks(files, [{ nameKey, addressKey, linkedId, verdict, review }], examples);
        await writeFiles(dir, files);
        process.stdout.write(`${verdict} ${linkedId}${isNew ? ' (new)' : ''}\n`);
        return 0;
      }
      case 'apply': {
        const [file] = args;
        if (!file) return usageError('apply: name the JSON-lines file');
        if (!by) return usageError('apply: --by is required');
        const lines = (await readFile(file, 'utf8'))
          .split('\n')
          .filter((line) => line.trim() !== '')
          .map((line) => JSON.parse(line) as ApplyLine);
        const files = await readFiles(dir);
        const created = new Map<string, string>();
        const links: (Link & { at: string })[] = [];
        const merges: [from: string, into: string, review: Review][] = [];
        for (const [index, line] of lines.entries()) {
          const at = `${file} line ${index + 1}`;
          if (line.former_id !== undefined) {
            if (!line.linked_id) return usageError(`${at}: former_id needs a linked_id`);
            merges.push([line.former_id, line.linked_id, { ...review, note: line.note ?? values.note }]);
            continue;
          }
          if (typeof line.name_key !== 'string' || typeof line.address_key !== 'string') {
            return usageError(`${at}: name_key and address_key are required`);
          }
          let linkedId = line.linked_id;
          if (line.new) {
            const { ref, kind, name, note } = line.new;
            if (!KINDS.includes(kind)) return usageError(`${at}: kind is one of ${KINDS.join(', ')}`);
            linkedId = created.get(ref) ?? addNew(files, kind, name, { ...review, note: note ?? '' });
            created.set(ref, linkedId);
          }
          if (!linkedId) return usageError(`${at}: give one of linked_id and new`);
          const verdict = line.verdict ?? 'is';
          if (!VERDICTS.includes(verdict)) return usageError(`${at}: verdict is one of ${VERDICTS.join(', ')}`);
          links.push({
            at, linkedId, verdict,
            nameKey: line.name_key,
            addressKey: line.address_key,
            review: { ...review, note: line.note ?? values.note },
          });
        }
        const examples = hasDb ? await withDb((db) => exampleMentions(db, links)) : undefined;
        const unmatched = examples ? links.filter((_, i) => !examples[i]) : [];
        if (unmatched.length) {
          process.stderr.write(`no mention or voter has the key of: ${unmatched.map((l) => l.at).join(', ')}; nothing recorded\n`);
          return 1;
        }
        if (await reportUnknown([...links.map((l) => l.linkedId), ...merges.map(([, into]) => into)])) return 1;
        setLinks(files, links, examples);
        for (const merge of merges) mergeIds(files, ...merge);
        await writeFiles(dir, files);
        process.stdout.write(`${links.length} links, ${merges.length} merges, ${created.size} new people and organizations\n`);
        return 0;
      }
      case 'ignore':
      case 'mail-drop': {
        const [key] = args;
        if (!key || !by) return usageError(`${command}: name the key and give --by`);
        const files = await readFiles(dir);
        if (command === 'ignore') setFact(files, 'ignoredNames', { nameKey: key, ...review });
        else setFact(files, 'mailDrops', { addressKey: key, ...review });
        await writeFiles(dir, files);
        return 0;
      }
      case 'relate': {
        const [linkedId, relation, orgId] = args;
        if (!linkedId || !relation || !orgId || !by) return usageError('relate: name ID RELATION ORG_ID and give --by');
        if (await reportUnknown([linkedId, orgId])) return 1;
        const files = await readFiles(dir);
        setFact(files, 'orgRelations', {
          linkedId,
          relation: relation as OrgRelation,
          orgId,
          verdict: values.not ? 'is_not' : 'is',
          ...review,
        });
        await writeFiles(dir, files);
        return 0;
      }
      case 'merge': {
        const [from, into] = args;
        if (!from || !into || !by) return usageError('merge: name FROM and INTO and give --by');
        if (await reportUnknown([into])) return 1;
        const files = await readFiles(dir);
        mergeIds(files, from, into, review);
        await writeFiles(dir, files);
        process.stdout.write(`${from} is now ${into}\n`);
        return 0;
      }
      case undefined:
        return usageError('no names command given');
      default:
        return usageError(`unknown names command: ${command}`);
    }
  } catch (err) {
    process.stderr.write(`${err instanceof NameFilesError ? err.message : describeError(err)}\n`);
    return 1;
  }
}
