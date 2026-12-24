/**
 * The third review: who is behind the companies that own short-term rentals.
 *
 * An agent's review, recorded with decided_by 'claude'. Run after
 * `pnpm entities load`, from the repo root:
 *
 *     node docs/research/entities/review_companies.ts DB curated/entities [--write]
 *
 * Without --write it prints what it would decide and changes nothing.
 *
 * It takes each parcel with an active short-term rental whose owner of record
 * is one company in the State's filings (`parcel_owner_officials`), then that
 * company's parent companies, and records:
 *
 * - the company, at any address, because Alaska requires distinguishable
 *   company names;
 * - each member, shareholder, partner or owner as `member_of` it, and each
 *   manager who is none of those as `manages_for` it. Officers and directors
 *   who hold no share are not recorded: the filings and the view have them.
 *
 * An official is a person already recorded when the first name and surname
 * agree and that person is tied to the company or to its owner's mailing
 * address, or one voter in the state has the name. An official whose name a
 * recorded person has without such a tie is left out, since either answer
 * would be a guess. A name nobody recorded has is a new person.
 */

import { connect } from '../../../packages/db/src/connect.ts';
import { nameKeyText } from '../../../packages/db/src/entityViews.ts';
import {
  appendDecisions, appendEntities, appendRelations, nextEntityId, readFiles,
  type Decision, type Entity, type Relation,
} from '../../../packages/entities/src/files.ts';

const [dbPath, dir, flag] = process.argv.slice(2);
if (!dbPath || !dir) throw new Error('usage: review_companies.ts DB ENTITIES_DIR [--write]');
const BY = 'claude';
const TODAY = new Date().toISOString().slice(0, 10) as Decision['decidedOn'];
const OWNER_TITLES = ['Member', 'Shareholder', 'General Partner', 'Limited Partner', 'Owner'];
const COMPANY = /\b(LLC|L\.L\.C|INC|CORP|CORPORATION|COMPANY|CO|LP|L\.P|LLP|LLLP|LTD|LIMITED|PARTNERSHIP|HOLDINGS|PROPERTIES|INVESTMENTS|ENTERPRISES)\b/i;
const TRUST = /\b(TRUST|TRST|TRUSTEES?|TTEES?)\b/i;
const NOT_ONE_PERSON = /[&,;/\d]|\b(AND|OF|THE|ESTATE|IRA|AS|TENANTS|JTWROS|FAMILY|GROUP|AUTHORITY|BANK|FUND|ASSOCIATES)\b/i;

const compact = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
const words = (s: string) =>
  s.normalize('NFKD').toUpperCase().replace(/[\u0300-\u036f'’]/g, '').replace(/[^A-Z -]/g, ' ').split(/\s+/)
    .filter((w) => w && !/^(JR|SR|II|III|IV)$/.test(w));
/** 'SMITH|JANE' for 'Jane M Smith'. */
const personKey = (s: string): string | null => {
  const w = words(s);
  return w.length >= 2 && w.length <= 4 && w[0]!.length > 1 && w.at(-1)!.length > 1 ? `${w.at(-1)}|${w[0]}` : null;
};
const tidy = (s: string) =>
  /[a-z]/.test(s) && /[A-Z]/.test(s) ? s.trim() : s.trim().toLowerCase().replace(/(^|[ -])[a-z]/g, (c) => c.toUpperCase());

const db = await connect(dbPath);
const files = await readFiles(dir);
const drops = new Set(files.mailDrops.map((d) => d.addressKey));

interface Company { number: string; name: string; name_key: string }
const filed = new Map<string, Company>();
const byNameKey = new Map<string, Company[]>();
for (const c of await db.rows<Company>(
  `SELECT entity_number AS number, legal_name AS name, ${nameKeyText('legal_name')} AS name_key FROM state_entities
   WHERE legal_name IS NOT NULL AND entity_type NOT IN ('Business Name Registration', 'Name Reservation', 'Foreign Corporate Name Registration')`,
)) {
  filed.set(c.number, c);
  (byNameKey.get(c.name_key) ?? byNameKey.set(c.name_key, []).get(c.name_key)!).push(c);
}

interface Official { parent: string; name: string; split: boolean; titles: string[]; own: string | null; name_key: string }
const officials = Map.groupBy(
  await db.rows<Official>(
    `SELECT *, ${nameKeyText('name')} AS name_key FROM (
       SELECT parent_entity_number AS parent, trim(concat_ws(' ', official_first_name, official_last_or_entity_name)) AS name,
         official_first_name IS NOT NULL AS split, list(DISTINCT official_title ORDER BY official_title) AS titles, max(official_entity_number) AS own
       FROM state_entity_officials WHERE official_title IN ('Manager', ${OWNER_TITLES.map((t) => `'${t}'`).join(', ')}) GROUP BY 1, 2, 3)
     ORDER BY parent, name`,
  ),
  (o) => o.parent,
);

const owned = await db.rows<{ number: string; name: string; name_key: string; address_key: string; address: string; status: string; ids: string | null }>(
  `SELECT DISTINCT o.entity_number AS number, m.name, m.name_key, m.address_key, m.address, m.status, array_to_string(m.entity_ids, ',') AS ids
   FROM entity_mentions_resolved m JOIN (SELECT DISTINCT parcel_id, entity_number FROM parcel_owner_officials) o ON o.parcel_id = m.record_key
   WHERE m.source = 'property_parcels' AND m.str_active ORDER BY number, name`,
);

const voters = new Map<string, number>();
for (const v of await db.rows<{ first: string; last: string }>('SELECT first_name AS first, last_name AS last FROM state_voters WHERE first_name IS NOT NULL')) {
  const key = personKey(`${v.first.split(' ')[0]} ${v.last}`);
  if (key) voters.set(key, (voters.get(key) ?? 0) + 1);
}

const entities: Entity[] = [];
const decisions: Decision[] = [];
const relations: Relation[] = [];
const held: string[] = [];

const everyEntity = () => [...files.entities, ...entities];
function newEntity(kind: Entity['kind'], name: string, note: string): string {
  const entityId = nextEntityId(everyEntity());
  entities.push({ entityId, kind, name, note });
  return entityId;
}

// What is on record: the entities merged into another are named by no decision.
const live = new Map<string, Set<string>>();
for (const d of files.decisions) {
  const at = live.get(d.entityId) ?? live.set(d.entityId, new Set()).get(d.entityId)!;
  if (d.verdict === 'is_not') at.delete(`${d.nameKey}@${d.addressKey}`);
  else at.add(`${d.nameKey}@${d.addressKey}`);
}
const people = new Map<string, Set<string>>();
const companyOf = new Map<string, string>();
const tied = new Map<string, Set<string>>();
const tie = (entityId: string, to: string) => void (tied.get(entityId) ?? tied.set(entityId, new Set()).get(entityId)!).add(to);
for (const r of files.relations) if (r.verdict === 'is') tie(r.entityId, r.otherEntityId);
for (const e of files.entities) {
  const keys = live.get(e.entityId);
  if (!keys?.size && !tied.has(e.entityId)) continue;
  for (const k of keys ?? []) { const at = k.slice(k.indexOf('@') + 1); if (at && !drops.has(at)) tie(e.entityId, at); }
  if (e.kind === 'person') {
    const key = personKey(e.name);
    if (key) (people.get(key) ?? people.set(key, new Set()).get(key)!).add(e.entityId);
  } else companyOf.set(compact(e.name), e.entityId);
}

/** The entity of a filed company, recorded if it is not. */
function companyEntity(c: Company, known?: string): string {
  const entityId = known ?? companyOf.get(compact(c.name)) ?? newEntity('company', c.name, `state entity ${c.number}`);
  companyOf.set(compact(c.name), entityId);
  return entityId;
}

function personEntity(name: string, company: string, addresses: string[]): string | null {
  const key = personKey(name);
  if (!key || NOT_ONE_PERSON.test(name)) return null;
  const namesakes = [...(people.get(key) ?? [])];
  const near = namesakes.filter((e) => [company, ...addresses].some((t) => tied.get(e)?.has(t)));
  const match = near.length === 1 ? near : near.length === 0 && voters.get(key) === 1 ? namesakes : near;
  if (match.length > 1 || (match.length === 0 && namesakes.length > 0)) {
    held.push(`${name} of ${company}: ${namesakes.join('/')} has the name, ${voters.get(key) ?? 0} voters do`);
    return null;
  }
  const entityId = match[0] ?? newEntity('person', tidy(name), '');
  (people.get(key) ?? people.set(key, new Set()).get(key)!).add(entityId);
  return entityId;
}

const seen = new Set<string>();
function review(c: Company, entityId: string, addresses: string[]): void {
  if (seen.has(c.number)) return;
  seen.add(c.number);
  for (const o of officials.get(c.number) ?? []) {
    const owns = o.titles.filter((t) => OWNER_TITLES.includes(t));
    const named = byNameKey.get(o.name_key) ?? [];
    const parent = o.split ? undefined : ((o.own && filed.get(o.own)) || (named.length === 1 ? named[0] : undefined));
    let official: string | null;
    if (parent) {
      if (parent.number === c.number) continue;
      official = companyEntity(parent);
      review(parent, official, addresses);
    } else if (!o.split && (TRUST.test(o.name) || COMPANY.test(o.name))) {
      official = companyOf.get(compact(o.name)) ?? newEntity(TRUST.test(o.name) ? 'trust' : 'company', o.name.trim(), `named in state entity ${c.number}`);
      companyOf.set(compact(o.name), official);
    } else official = personEntity(o.name, entityId, addresses);
    if (!official) { if (NOT_ONE_PERSON.test(o.name)) held.push(`${o.name} of ${c.name}: not one name`); continue; }
    const relation = owns.length ? ('member_of' as const) : ('manages_for' as const);
    tie(official, entityId);
    for (const a of addresses) tie(official, a);
    if ([...files.relations, ...relations].some((r) => r.entityId === official && r.otherEntityId === entityId && r.relation === relation)) continue;
    relations.push({
      decidedOn: TODAY, decidedBy: BY, entityId: official, relation, otherEntityId: entityId, verdict: 'is',
      note: `${(owns.length ? owns : o.titles).join(', ')} in state entity ${c.number}`,
    });
  }
}

for (const [number, rows] of Map.groupBy(owned, (o) => o.number)) {
  const c = filed.get(number)!;
  const linked = [...new Set(rows.flatMap((r) => (r.status === 'linked' ? r.ids!.split(',') : [])))];
  const known = linked.filter((e) => files.entities.find((x) => x.entityId === e)?.kind !== 'person');
  if (linked.length !== known.length || known.length > 1) { held.push(`${c.name}: already linked to ${linked.join('/')}`); continue; }
  const entityId = companyEntity(c, known[0]);
  for (const r of rows)
    if (r.status === 'unlinked' && !decisions.some((d) => d.nameKey === r.name_key))
      decisions.push({
        decidedOn: TODAY, decidedBy: BY, nameKey: r.name_key, addressKey: '', verdict: 'is', entityId,
        exampleName: r.name, exampleAddress: r.address, note: `company name; state entity ${number}`,
      });
  review(c, entityId, [...new Set(rows.map((r) => r.address_key).filter((a) => a && !drops.has(a)))]);
}

const nameOf = new Map(everyEntity().map((e) => [e.entityId, e.name]));
const show = process.env.SHOW ? Number(process.env.SHOW) : 25;
console.log(relations.slice(0, show).map((r) => `${r.entityId} ${nameOf.get(r.entityId)} ${r.relation} ${nameOf.get(r.otherEntityId)} (${r.note})`).join('\n'));
console.log('--- held');
console.log(held.slice(0, show).join('\n'));
console.log(`${seen.size} companies; ${entities.length} entities, ${decisions.length} decisions, ${relations.length} relations; ${held.length} held`);
if (flag === '--write') {
  await appendEntities(dir, entities);
  await appendDecisions(dir, decisions);
  await appendRelations(dir, relations);
}
db.close();
