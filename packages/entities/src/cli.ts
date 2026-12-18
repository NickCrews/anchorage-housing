/**
 * `anchorage-housing entities <command>`: review and record linking decisions.
 *
 * Every command that reads the database first loads the files into it, so
 * what it shows follows the files as they are now.
 */

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';

import { connect } from '@anchorage-housing/db/connect';
import type { Database } from '@anchorage-housing/db/database';
import {
  ENTITY_KINDS,
  ENTITY_RELATIONS,
  type EntityKind,
  type EntityRelation,
  VERDICTS,
  type Verdict,
} from '@anchorage-housing/db/entityViews';
import { todayUtc } from '@anchorage-housing/utils/dates';
import { describeError } from '@anchorage-housing/utils/log';

import {
  appendDecisions,
  appendMailDrops,
  appendEntities,
  appendRelations,
  checkFiles,
  initFiles,
  nextEntityId,
  readFiles,
  type Decision,
  type Entity,
} from './files.ts';
import { loadEntities, EntityFilesError } from './load.ts';
import { decidedKeys, exampleMention, linkageStats, proposals, voterProposalGroups } from './review.ts';

export const ENTITIES_USAGE = `usage: anchorage-housing entities <command> [options]

commands:
  init        create the files under --dir if missing
  check       check the files; exit 1 on a problem
  load        check the files and load them into --db
  stats       mentions by source and role: linked, conflict, unlinked
  propose     unlinked evidence keys and the entities they might belong to,
              keys behind active short-term rentals first
                --council NAME   only keys behind STRs in this community council
                --all            include keys behind no active STR
                --limit N        keys to show (default 50)
                --json           one JSON object per line
  voters      person entities with no linked voter and the voters in the
              state voter list they might be, entities behind more active
              short-term rentals first. A voter is linked by deciding its
              key: --name-key and --address-key, never --any-address.
                --entity ID      only this entity
                --evidence       only voters with evidence beyond the name
                --limit N        entities to show (default 50)
                --json           one JSON object per entity and line: its
                                 names, mailing addresses and parcels, and
                                 its candidate voters, each with the line
                                 for apply that links it
  decide      record whether an evidence key names an entity
                --name-key KEY          the key's name_key
                --address-key KEY | --any-address
                --entity ID | --new-kind KIND --new-name NAME
                --includes              it names this entity among others,
                                        as 'SMITH JOHN & JANE' names two people
                --not                   it does not name it
                                        (default: it names this entity alone)
  apply FILE  record decisions from a JSON-lines file, one per line:
                {"name_key", "address_key", "entity_id" | "new_entity":
                 {"ref", "kind", "name", "note"?}, "verdict"?, "note"?}
              verdict is is (the default), includes or is_not.
              The candidates' "decision" objects from voters --json are
              such lines.
              Lines with the same new_entity.ref share one new entity.
  mail-drop ADDRESS_KEY
              record an address key that unrelated entities share
  relate ENTITY RELATION OTHER
              record a relation: ${ENTITY_RELATIONS.join(', ')}; --not to undo
  merge FROM INTO
              move every key decided for FROM to INTO

decide and apply check each key against --db when it exists: a key no
mention or voter has is an error, and nothing is recorded.

options:
  --dir PATH   the entities files (default: the repo's entities/)
  --db PATH    the database (default: the repo's data/anchorage_housing.duckdb)
  --by WHO     who decides: a handle, or 'claude' for an agent (decide,
               apply, mail-drop, relate, merge)
  --note TEXT  why
  -h, --help   show this message
`;

export interface EntitiesPaths {
  dir: string;
  db: string;
}

function usageError(message: string): number {
  process.stderr.write(`${message}\n\n${ENTITIES_USAGE}`);
  return 2;
}

interface ApplyLine {
  name_key: string;
  address_key: string;
  entity_id?: string;
  new_entity?: { ref: string; kind: EntityKind; name: string; note?: string };
  verdict?: Verdict;
  note?: string;
}

/** Run an `entities` command. Resolves to the exit code. */
export async function entitiesMain(argv: string[], defaults: EntitiesPaths): Promise<number> {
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
        entity: { type: 'string' },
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
    process.stdout.write(ENTITIES_USAGE);
    return 0;
  }
  const [command, ...args] = positionals;
  const dir = values.dir;
  const today = todayUtc();
  const by = values.by?.trim();
  const needBy = (): string | undefined => (by ? by : undefined);

  const withDb = async <T>(body: (db: Database) => Promise<T>): Promise<T> => {
    const db = await connect(values.db);
    try {
      await loadEntities(db, dir);
      return await body(db);
    } finally {
      db.close();
    }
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
        if (problems.length === 0) process.stdout.write('the entities files have no problems\n');
        return problems.length ? 1 : 0;
      }
      case 'load': {
        const db = await connect(values.db);
        try {
          const files = await loadEntities(db, dir);
          process.stdout.write(
            `loaded ${files.entities.length} entities, ${files.decisions.length} decisions, ` +
              `${files.relations.length} relations, ${files.mailDrops.length} mail drops\n`,
          );
        } finally {
          db.close();
        }
        return 0;
      }
      case 'stats': {
        const rows = await withDb(linkageStats);
        process.stdout.write('source\trole\tmentions\tlinked\tconflict\tnot_an_entity\tunlinked\tstr_mentions\tstr_linked\tstr_unlinked\n');
        for (const r of rows) {
          process.stdout.write(
            [r.source, r.role, r.mentions, r.linked, r.conflict, r.not_an_entity, r.unlinked, r.str_mentions, r.str_linked, r.str_unlinked].join('\t') + '\n',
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
                `  ${r.mentions} mentions (${r.str_mentions} behind active STRs` +
                `${r.str_community_councils?.length ? ` in ${r.str_community_councils.join(', ')}` : ''}); ` +
                `${r.roles.join(', ')} in ${r.sources.join(', ')}\n`,
            );
          }
          if (r.rule === 'new') {
            process.stdout.write(`  new entity${r.related_keys?.length ? `; related unlinked: ${r.related_keys.join('; ')}` : ''}\n`);
          } else {
            process.stdout.write(
              `  ${r.rule}${r.shares_word ? ' (shares a word)' : ''}: ${r.entity_id} ${r.entity_name} (${r.entity_kind})\n`,
            );
          }
        }
        return 0;
      }
      case 'voters': {
        const limit = Number(values.limit);
        if (!(Number.isInteger(limit) && limit > 0)) return usageError(`--limit: not a positive whole number: ${values.limit}`);
        const groups = await withDb((db) =>
          voterProposalGroups(db, { limit, evidence: values.evidence, ...(values.entity === undefined ? {} : { entity: values.entity }) }),
        );
        if (values.json) {
          for (const group of groups) process.stdout.write(`${JSON.stringify(group)}\n`);
          return 0;
        }
        for (const g of groups) {
          process.stdout.write(
            `\n${g.entity_id} ${g.entity_name}: ${g.name_matches} voters by name; ${g.str_holdings} STR parcels and listings hosted\n` +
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
                `    key: --name-key '${r.name_key}' --address-key '${r.address_key}'\n`,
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
        const who = needBy();
        if (!who) return usageError('decide: --by is required');
        const addressKey = values['any-address'] ? '' : values['address-key']!;
        const isNew = values['new-kind'] !== undefined || values['new-name'] !== undefined;
        if (isNew === (values.entity !== undefined)) return usageError('decide: give one of --entity or --new-kind with --new-name');
        if (isNew && values.not) return usageError('decide: --not needs an existing --entity');
        if (values.not && values.includes) return usageError('decide: give at most one of --includes and --not');
        const files = await readFiles(dir);
        let entityId = values.entity;
        const created: Entity[] = [];
        if (isNew) {
          const kind = values['new-kind'] as EntityKind;
          if (!ENTITY_KINDS.includes(kind)) return usageError(`decide: --new-kind is one of ${ENTITY_KINDS.join(', ')}`);
          if (!values['new-name']?.trim()) return usageError('decide: --new-name is required with --new-kind');
          entityId = nextEntityId(files.entities);
          created.push({ entityId, kind, name: values['new-name'].trim(), note: '' });
        } else if (!files.entities.some((p) => p.entityId === entityId)) {
          return usageError(`decide: ${entityId} is not in entities.csv`);
        }
        const example = existsSync(values.db) ? await withDb((db) => exampleMention(db, nameKey, addressKey)) : undefined;
        if (existsSync(values.db) && !example) {
          process.stderr.write('decide: no mention or voter has this key; nothing recorded\n');
          return 1;
        }
        await appendEntities(dir, created);
        await appendDecisions(dir, [
          {
            decidedOn: today,
            decidedBy: who,
            nameKey,
            addressKey,
            verdict: values.not ? 'is_not' : values.includes ? 'includes' : 'is',
            entityId: entityId!,
            exampleName: example?.name ?? '',
            exampleAddress: example?.address ?? '',
            note: values.note,
          },
        ]);
        process.stdout.write(`${values.not ? 'not ' : values.includes ? 'includes ' : ''}${entityId}${created.length ? ' (new)' : ''}\n`);
        return 0;
      }
      case 'apply': {
        const [file] = args;
        if (!file) return usageError('apply: name the JSON-lines file');
        const who = needBy();
        if (!who) return usageError('apply: --by is required');
        const lines = (await readFile(file, 'utf8'))
          .split('\n')
          .filter((line) => line.trim() !== '')
          .map((line) => JSON.parse(line) as ApplyLine);
        const files = await readFiles(dir);
        const known = new Set(files.entities.map((p) => p.entityId));
        const created = new Map<string, Entity>();
        const all = [...files.entities];
        const decisions: Omit<Decision, 'exampleName' | 'exampleAddress'>[] = [];
        for (const [index, line] of lines.entries()) {
          const at = `${file} line ${index + 1}`;
          if (typeof line.name_key !== 'string' || typeof line.address_key !== 'string') {
            return usageError(`${at}: name_key and address_key are required`);
          }
          if (line.verdict !== undefined && !VERDICTS.includes(line.verdict)) {
            return usageError(`${at}: verdict is one of ${VERDICTS.join(', ')}`);
          }
          let entityId = line.entity_id;
          if (line.new_entity) {
            const { ref, kind, name, note } = line.new_entity;
            if (!ENTITY_KINDS.includes(kind)) return usageError(`${at}: kind is one of ${ENTITY_KINDS.join(', ')}`);
            let entity = created.get(ref);
            if (!entity) {
              entity = { entityId: nextEntityId(all), kind, name, note: note ?? '' };
              created.set(ref, entity);
              all.push(entity);
            }
            entityId = entity.entityId;
          } else if (entityId === undefined || !known.has(entityId)) {
            return usageError(`${at}: entity_id ${entityId} is not in entities.csv`);
          }
          decisions.push({
            decidedOn: today,
            decidedBy: who,
            nameKey: line.name_key,
            addressKey: line.address_key,
            verdict: line.verdict ?? 'is',
            entityId: entityId!,
            note: line.note ?? values.note,
          });
        }
        const examples = existsSync(values.db)
          ? await withDb(async (db) => {
              const found = [];
              for (const d of decisions) found.push(await exampleMention(db, d.nameKey, d.addressKey));
              return found;
            })
          : undefined;
        const unmatched = examples ? decisions.flatMap((_, i) => (examples[i] ? [] : [`${file} line ${i + 1}`])) : [];
        if (unmatched.length) {
          process.stderr.write(
            `no mention or voter has the key of: ${unmatched.join(', ')}; nothing recorded\n`,
          );
          return 1;
        }
        await appendEntities(dir, [...created.values()]);
        await appendDecisions(
          dir,
          decisions.map((d, i) => ({ ...d, exampleName: examples?.[i]?.name ?? '', exampleAddress: examples?.[i]?.address ?? '' })),
        );
        process.stdout.write(`${decisions.length} decisions, ${created.size} new entities\n`);
        return 0;
      }
      case 'mail-drop': {
        const [addressKey] = args;
        const who = needBy();
        if (!addressKey || !who) return usageError('mail-drop: name the address key and give --by');
        await appendMailDrops(dir, [{ addressKey, decidedOn: today, decidedBy: who, note: values.note }]);
        return 0;
      }
      case 'relate': {
        const [entityId, relation, otherEntityId] = args;
        const who = needBy();
        if (!entityId || !relation || !otherEntityId || !who) return usageError('relate: name ENTITY RELATION OTHER and give --by');
        if (!ENTITY_RELATIONS.includes(relation as EntityRelation)) {
          return usageError(`relate: RELATION is one of ${ENTITY_RELATIONS.join(', ')}`);
        }
        await appendRelations(dir, [
          {
            decidedOn: today,
            decidedBy: who,
            entityId,
            relation: relation as EntityRelation,
            otherEntityId,
            verdict: values.not ? 'is_not' : 'is',
            note: values.note,
          },
        ]);
        const problems = checkFiles(await readFiles(dir));
        for (const problem of problems) process.stderr.write(`${problem}\n`);
        return problems.length ? 1 : 0;
      }
      case 'merge': {
        const [from, into] = args;
        const who = needBy();
        if (!from || !into || !who) return usageError('merge: name FROM and INTO and give --by');
        const keys = await withDb((db) => decidedKeys(db, from));
        const note = values.note || `merged ${from} into ${into}`;
        await appendDecisions(
          dir,
          keys.flatMap((k) => [
            { decidedOn: today, decidedBy: who, nameKey: k.name_key, addressKey: k.address_key, verdict: 'is_not' as const, entityId: from, exampleName: '', exampleAddress: '', note },
            { decidedOn: today, decidedBy: who, nameKey: k.name_key, addressKey: k.address_key, verdict: k.verdict, entityId: into, exampleName: '', exampleAddress: '', note },
          ]),
        );
        process.stdout.write(`moved ${keys.length} keys from ${from} to ${into}\n`);
        return 0;
      }
      case undefined:
        return usageError('no entities command given');
      default:
        return usageError(`unknown entities command: ${command}`);
    }
  } catch (err) {
    if (err instanceof EntityFilesError) {
      process.stderr.write(`${err.message}\n`);
      return 1;
    }
    process.stderr.write(`${describeError(err)}\n`);
    return 1;
  }
}
