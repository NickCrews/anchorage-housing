/**
 * `anchorage-housing parties <command>`: review and record linking decisions.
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
  PARTY_KINDS,
  PARTY_RELATIONS,
  type PartyKind,
  type PartyRelation,
  type Verdict,
} from '@anchorage-housing/db/partyViews';
import { todayUtc } from '@anchorage-housing/utils/dates';
import { describeError } from '@anchorage-housing/utils/log';

import {
  appendDecisions,
  appendMailDrops,
  appendParties,
  appendRelations,
  checkFiles,
  initFiles,
  nextPartyId,
  readFiles,
  type Decision,
  type Party,
} from './files.ts';
import { loadParties, PartyFilesError } from './load.ts';
import { decidedKeys, exampleMention, linkageStats, proposals } from './review.ts';

export const PARTIES_USAGE = `usage: anchorage-housing parties <command> [options]

commands:
  init        create the files under --dir if missing
  check       check the files; exit 1 on a problem
  load        check the files and load them into --db
  stats       mentions by source and role: linked, conflict, unlinked
  propose     unlinked evidence keys and the parties they might belong to,
              keys behind active short-term rentals first
                --council NAME   only keys behind STRs in this community council
                --all            include keys behind no active STR
                --limit N        keys to show (default 50)
                --json           one JSON object per line
  decide      record whether an evidence key belongs to a party
                --name-key KEY          the key's name_key
                --address-key KEY | --any-address
                --party ID | --new-kind KIND --new-name NAME
                --not                   it does not belong (default: it does)
  apply FILE  record decisions from a JSON-lines file, one per line:
                {"name_key", "address_key", "party_id" | "new_party":
                 {"ref", "kind", "name", "note"?}, "verdict"?, "note"?}
              Lines with the same new_party.ref share one new party.
  mail-drop ADDRESS_KEY
              record an address key that unrelated parties share
  relate PARTY RELATION OTHER
              record a relation: ${PARTY_RELATIONS.join(', ')}; --not to undo
  merge FROM INTO
              move every key decided for FROM to INTO

options:
  --dir PATH   the parties files (default: the repo's parties/)
  --db PATH    the database (default: the repo's data/anchorage_housing.duckdb)
  --by WHO     who decides: a handle, or 'claude' for an agent (decide,
               apply, mail-drop, relate, merge)
  --note TEXT  why
  -h, --help   show this message
`;

export interface PartiesPaths {
  dir: string;
  db: string;
}

function usageError(message: string): number {
  process.stderr.write(`${message}\n\n${PARTIES_USAGE}`);
  return 2;
}

interface ApplyLine {
  name_key: string;
  address_key: string;
  party_id?: string;
  new_party?: { ref: string; kind: PartyKind; name: string; note?: string };
  verdict?: Verdict;
  note?: string;
}

/** Run a `parties` command. Resolves to the exit code. */
export async function partiesMain(argv: string[], defaults: PartiesPaths): Promise<number> {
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
        'name-key': { type: 'string' },
        'address-key': { type: 'string' },
        'any-address': { type: 'boolean', default: false },
        party: { type: 'string' },
        'new-kind': { type: 'string' },
        'new-name': { type: 'string' },
        not: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
      allowPositionals: true,
    });
  } catch (err) {
    return usageError(describeError(err));
  }
  const { values, positionals } = parsed;
  if (values.help) {
    process.stdout.write(PARTIES_USAGE);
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
      await loadParties(db, dir);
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
        if (problems.length === 0) process.stdout.write('the parties files have no problems\n');
        return problems.length ? 1 : 0;
      }
      case 'load': {
        const db = await connect(values.db);
        try {
          const files = await loadParties(db, dir);
          process.stdout.write(
            `loaded ${files.parties.length} parties, ${files.decisions.length} decisions, ` +
              `${files.relations.length} relations, ${files.mailDrops.length} mail drops\n`,
          );
        } finally {
          db.close();
        }
        return 0;
      }
      case 'stats': {
        const rows = await withDb(linkageStats);
        process.stdout.write('source\trole\tmentions\tlinked\tconflict\tnot_a_party\tunlinked\tstr_mentions\tstr_linked\tstr_unlinked\n');
        for (const r of rows) {
          process.stdout.write(
            [r.source, r.role, r.mentions, r.linked, r.conflict, r.not_a_party, r.unlinked, r.str_mentions, r.str_linked, r.str_unlinked].join('\t') + '\n',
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
            process.stdout.write(`  new party${r.related_keys?.length ? `; related unlinked: ${r.related_keys.join('; ')}` : ''}\n`);
          } else {
            process.stdout.write(
              `  ${r.rule}${r.shares_word ? ' (shares a word)' : ''}: ${r.party_id} ${r.party_name} (${r.party_kind})\n`,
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
        if (isNew === (values.party !== undefined)) return usageError('decide: give one of --party or --new-kind with --new-name');
        if (isNew && values.not) return usageError('decide: --not needs an existing --party');
        const files = await readFiles(dir);
        let partyId = values.party;
        const created: Party[] = [];
        if (isNew) {
          const kind = values['new-kind'] as PartyKind;
          if (!PARTY_KINDS.includes(kind)) return usageError(`decide: --new-kind is one of ${PARTY_KINDS.join(', ')}`);
          if (!values['new-name']?.trim()) return usageError('decide: --new-name is required with --new-kind');
          partyId = nextPartyId(files.parties);
          created.push({ partyId, kind, name: values['new-name'].trim(), note: '' });
        } else if (!files.parties.some((p) => p.partyId === partyId)) {
          return usageError(`decide: ${partyId} is not in parties.csv`);
        }
        const example = existsSync(values.db) ? await withDb((db) => exampleMention(db, nameKey, addressKey)) : undefined;
        await appendParties(dir, created);
        await appendDecisions(dir, [
          {
            decidedOn: today,
            decidedBy: who,
            nameKey,
            addressKey,
            verdict: values.not ? 'is_not' : 'is',
            partyId: partyId!,
            exampleName: example?.name ?? '',
            exampleAddress: example?.address ?? '',
            note: values.note,
          },
        ]);
        process.stdout.write(`${values.not ? 'not ' : ''}${partyId}${created.length ? ' (new)' : ''}\n`);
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
        const known = new Set(files.parties.map((p) => p.partyId));
        const created = new Map<string, Party>();
        const all = [...files.parties];
        const decisions: Omit<Decision, 'exampleName' | 'exampleAddress'>[] = [];
        for (const [index, line] of lines.entries()) {
          const at = `${file} line ${index + 1}`;
          if (typeof line.name_key !== 'string' || typeof line.address_key !== 'string') {
            return usageError(`${at}: name_key and address_key are required`);
          }
          let partyId = line.party_id;
          if (line.new_party) {
            const { ref, kind, name, note } = line.new_party;
            if (!PARTY_KINDS.includes(kind)) return usageError(`${at}: kind is one of ${PARTY_KINDS.join(', ')}`);
            let party = created.get(ref);
            if (!party) {
              party = { partyId: nextPartyId(all), kind, name, note: note ?? '' };
              created.set(ref, party);
              all.push(party);
            }
            partyId = party.partyId;
          } else if (partyId === undefined || !known.has(partyId)) {
            return usageError(`${at}: party_id ${partyId} is not in parties.csv`);
          }
          decisions.push({
            decidedOn: today,
            decidedBy: who,
            nameKey: line.name_key,
            addressKey: line.address_key,
            verdict: line.verdict ?? 'is',
            partyId: partyId!,
            note: line.note ?? values.note,
          });
        }
        const examples = existsSync(values.db)
          ? await withDb((db) => Promise.all(decisions.map((d) => exampleMention(db, d.nameKey, d.addressKey))))
          : [];
        await appendParties(dir, [...created.values()]);
        await appendDecisions(
          dir,
          decisions.map((d, i) => ({ ...d, exampleName: examples[i]?.name ?? '', exampleAddress: examples[i]?.address ?? '' })),
        );
        process.stdout.write(`${decisions.length} decisions, ${created.size} new parties\n`);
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
        const [partyId, relation, otherPartyId] = args;
        const who = needBy();
        if (!partyId || !relation || !otherPartyId || !who) return usageError('relate: name PARTY RELATION OTHER and give --by');
        if (!PARTY_RELATIONS.includes(relation as PartyRelation)) {
          return usageError(`relate: RELATION is one of ${PARTY_RELATIONS.join(', ')}`);
        }
        await appendRelations(dir, [
          {
            decidedOn: today,
            decidedBy: who,
            partyId,
            relation: relation as PartyRelation,
            otherPartyId,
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
            { decidedOn: today, decidedBy: who, nameKey: k.name_key, addressKey: k.address_key, verdict: 'is_not' as const, partyId: from, exampleName: '', exampleAddress: '', note },
            { decidedOn: today, decidedBy: who, nameKey: k.name_key, addressKey: k.address_key, verdict: 'is' as const, partyId: into, exampleName: '', exampleAddress: '', note },
          ]),
        );
        process.stdout.write(`moved ${keys.length} keys from ${from} to ${into}\n`);
        return 0;
      }
      case undefined:
        return usageError('no parties command given');
      default:
        return usageError(`unknown parties command: ${command}`);
    }
  } catch (err) {
    if (err instanceof PartyFilesError) {
      process.stderr.write(`${err.message}\n`);
      return 1;
    }
    process.stderr.write(`${describeError(err)}\n`);
    return 1;
  }
}
