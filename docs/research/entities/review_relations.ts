/**
 * The fourth review: what each relation that rested on a shared mailing
 * address really is.
 *
 * An agent's review, recorded with decided_by 'claude'. Run after
 * `pnpm entities load`, from the repo root:
 *
 *     node docs/research/entities/review_relations.ts DB curated/entities [--write]
 *
 * Without --write it prints what it would decide and changes nothing.
 *
 * A mailing address in common shows two entities are connected, not that one
 * owns the other. For each member_of and trustee_of in force whose note cites
 * no more than that, or a State filing without its number, it looks for the person among the officials of the
 * company in the State's filings, by surname and first name:
 *
 * - a member, shareholder, partner or owner there stays member_of;
 * - a manager, officer or director with no share becomes manages_for;
 * - a trust whose name has the person's first name and surname keeps its
 *   trustee_of;
 * - anyone else becomes associated_with.
 */

import { connect } from '../../../packages/db/src/connect.ts';
import { nameKeyText } from '../../../packages/db/src/entityViews.ts';
import { appendRelations, readFiles, type Relation } from '../../../packages/entities/src/files.ts';

const [dbPath, dir, flag] = process.argv.slice(2);
if (!dbPath || !dir) throw new Error('usage: review_relations.ts DB ENTITIES_DIR [--write]');

/** The notes of relations that cite no document, or a State filing without its number. */
const UNSUPPORTED = [
  'Member in the state filing',
  'Member of Casa Rentals LLC in the state filing',
  "Member in the state's company filings",
  'proposed from a shared mailing address',
  'at its mailing address',
  'at its mailing address; the host of its listing',
  'co-owner named with the trust',
  'organizer in the state filing',
  'president of the company the trust is for',
];
const SHARE = ['Member', 'Shareholder', 'General Partner', 'Limited Partner', 'Owner'];
const FILING_ONLY = ['Registered Agent', 'Organizer', 'Incorporator', 'Alien Affiliate'];
const NICKNAMES: Record<string, string> = {
  MIKE: 'MICHAEL', JOE: 'JOSEPH', BOB: 'ROBERT', ROB: 'ROBERT', BILL: 'WILLIAM', JIM: 'JAMES', TOM: 'THOMAS',
  DAN: 'DANIEL', DAVE: 'DAVID', NICK: 'NICHOLAS', CHRIS: 'CHRISTOPHER', MATT: 'MATTHEW', TONY: 'ANTHONY', STEVE: 'STEVEN',
};

const words = (name: string) => name.toUpperCase().replace(/[^A-Z0-9 -]/g, ' ').split(/\s+/).filter(Boolean);
const first = (name: string) => NICKNAMES[words(name)[0]!] ?? words(name)[0]!;
const samePerson = (a: string, b: string) => first(a) === first(b) && words(a).at(-1) === words(b).at(-1);
const literals = (values: string[]) => values.map((v) => `'${v.replaceAll("'", "''")}'`).join(', ');

const db = await connect(dbPath);
type Weak = { entity_id: string; relation: 'member_of' | 'trustee_of'; other_entity_id: string; person: string; other: string; note: string };
const weak = (await db.rows(`
  SELECT r.entity_id, r.relation, r.other_entity_id, a.name AS person, b.name AS other, r.note
  FROM entity_relations r
  JOIN curated_entities a ON a.entity_id = r.entity_id JOIN curated_entities b ON b.entity_id = r.other_entity_id
  WHERE r.note IN (${literals(UNSUPPORTED)}) ORDER BY 3, 1`)) as Weak[];
const officials = (await db.rows(`
  WITH filed AS (SELECT ${nameKeyText('legal_name')} AS k, any_value(entity_number) AS number FROM state_entities
                 WHERE entity_type NOT ILIKE '%Name Reg%' GROUP BY 1 HAVING count(*) = 1),
       -- A host can go by its company's name without 'LLC'.
       named AS (SELECT entity_id, unnest([${nameKeyText('name')}, ${nameKeyText("name || ' LLC'")}]) AS k FROM curated_entities WHERE kind = 'company')
  SELECT DISTINCT e.entity_id, o.parent_entity_number AS number,
         trim(concat_ws(' ', o.official_first_name, o.official_last_or_entity_name)) AS name, o.official_title AS title
  FROM named e JOIN filed USING (k)
  JOIN state_entity_officials o ON o.parent_entity_number = filed.number
  WHERE o.official_title NOT IN (${literals(FILING_ONLY)})`)) as { entity_id: string; number: string; name: string; title: string }[];
db.close();

const today = new Date().toISOString().slice(0, 10) as Relation['decidedOn'];
const rows: Relation[] = [];
const counts: Record<string, number> = {};
for (const w of weak) {
  const held = officials.filter((o) => o.entity_id === w.other_entity_id && samePerson(o.name, w.person));
  const title = held.find((o) => SHARE.includes(o.title)) ?? held[0];
  const named = w.relation === 'trustee_of' && words(w.other).includes(words(w.person).at(-1)!) && words(w.other).some((x) => first(x) === first(w.person));
  const relation: Relation['relation'] = title ? (SHARE.includes(title.title) ? 'member_of' : 'manages_for') : named ? 'trustee_of' : 'associated_with';
  const note = title ? `${title.title} in state entity ${title.number}` : named ? 'named by the trust' : w.note.replace('proposed from a shared mailing address', 'shares its mailing address');
  const base = { decidedOn: today, decidedBy: 'claude', entityId: w.entity_id, otherEntityId: w.other_entity_id };
  if (relation !== w.relation) rows.push({ ...base, relation: w.relation, verdict: 'is_not', note: `${w.note}: no document says so` });
  rows.push({ ...base, relation, verdict: 'is', note });
  const change = `${w.relation} -> ${relation}`;
  counts[change] = (counts[change] ?? 0) + 1;
  if (flag !== '--write') console.log(change, '|', w.person, '|', w.other, '|', note);
}
console.log(counts);
if (flag === '--write') await appendRelations(dir, rows);
