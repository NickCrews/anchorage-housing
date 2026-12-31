/**
 * The second review: who the unlinked hosts of active listings are.
 *
 * An agent's review, recorded with decided_by 'claude'. It decides only what
 * the rules below make clear and leaves the rest unlinked, for the backlog.
 * Run after `pnpm entities load`, from the repo root:
 *
 *     node docs/research/entities/review_hosts.ts DB curated/entities [--write]
 *
 * Without --write it prints what it would decide and changes nothing.
 *
 * Airbnb shows a host's first name. The people a listing gives are:
 *
 * - owner       the people the owner of record of its registration's parcel
 *               lists ('SMITH JOHN & JANE');
 * - registrant  its registrant, when that is a first name and surname a
 *               voter has;
 * - official    the members, managers and officers the State has for the
 *               company that is its registrant or its parcel's owner;
 * - licensee    the people holding the only state business license under
 *               its registrant's trade name, or the officials of the company
 *               holding it;
 * - shared surname and mail   a voter who has an owner's surname and that owner's mailing
 *               address as their residence or mailing address;
 * - resident    a voter of another surname at that address, unless it is one
 *               of more than MAX_RESIDENTS.
 *
 * A host is a person when, for each first name it shows (two joined by '&' or
 * 'And' are two people), exactly one surname goes with that first name among
 * the people of all its listings, and that person is given by at least half
 * of them. A person given by one listing counts for the host's others with the
 * same registrant name, unless it is a name like 'Airbnb'. When nobody has the
 * first name itself, a nickname ('Bob' for Robert) or a shortening ('Josh' for
 * Joshua) counts, under the same conditions. A host of
 * another shape is left unlinked: a first name matching
 * someone behind one home of many is not evidence of who manages the rest.
 *
 * Also decided, for the people so found:
 *
 * - an owner name listing them, for everyone it lists;
 * - a registrant name that is theirs, when one voter in the state has it;
 * - the company they are an official of, at any address, because Alaska
 *   requires distinguishable company names; they are member_of it when the
 *   State lists them as a member, shareholder or partner;
 * - the voter with their first name and surname at the mailing address of a
 *   parcel they own, when there is one such voter.
 *
 * Two people are the same when the first name and surname agree and they share
 * a mailing address, a company, a voter or a co-owner, or one voter in the
 * state has the name.
 */

import { connect } from '../../../packages/db/src/connect.ts';
import { addressKeyText, votersKeyedSql } from '../../../packages/db/src/entityViews.ts';
import {
  appendDecisions, appendEntities, appendRelations, nextEntityId, readFiles,
  type Decision, type Entity, type Relation,
} from '../../../packages/entities/src/files.ts';
import { sqlList } from '../../../packages/utils/src/sql.ts';

const [dbPath, dir, flag] = process.argv.slice(2);
if (!dbPath || !dir) throw new Error('usage: review_hosts.ts DB ENTITIES_DIR [--write]');
const MIN_COVERAGE = 0.5;
const MAX_RESIDENTS = 8;
const BY = 'claude';
const TODAY = new Date().toISOString().slice(0, 10) as Decision['decidedOn'];

const NOT_A_PERSON =
  /\b(LLC|INC|CORP|CO|LP|LLP|LTD|PLLC|PC|PARTNERSHIP|ASSOCIATION|ASSN|LIMITED|TRUST|TRUS|TRST|TRUSTEES?|TTEES?|TR|ESTATE|MUNICIPALITY|STATE|UNITED|BANK|CHURCH|GROUP|SERVICES?|ENTERPRISES?|CONSTRUCTION|COMPANY|REALTY|LODG(E|ING)|CABINS?|CHALETS?|RENTALS?|PROPERT(Y|IES)|MANAGEMENT|HOLDINGS|INVESTMENTS?|ALASKAN?|GIRDWOOD|ANCHORAGE|HOMES?|HOUSING|STAYS?|SUITES?|HOTEL|MOTEL|HOSTEL|INN|BNB|AIRBNB|RETREATS?|VACATIONS?|TEAM|DBA)\b/;
const SPLIT = /\s*(?:&|;|\bAND\b)\s*/;
/** Roles that say a person is behind a company, not that it hired them. */
const OWNER_TITLES = new Set(['Member', 'Shareholder', 'General Partner', 'Limited Partner', 'Owner']);
const OFFICIAL_TITLES = [...OWNER_TITLES, 'Manager', 'President', 'Vice President', 'Director', 'Secretary', 'Treasurer'];

/** Registrant names many unrelated people write. */
const GENERIC_REGISTRANT = /^(AIRBNB|ABNB|NONE|NA|VRBO|STR|RENTAL|SHORTTERMRENTALS?|TBD|SELF|OWNER|HOME)$/;

const NICKNAMES: Record<string, string[]> = {
  ABBY: ['ABIGAIL'], ANDY: ['ANDREW'], ANGIE: ['ANGELA'], BARB: ['BARBARA'], BECKY: ['REBECCA'], BETH: ['ELIZABETH'], BILL: ['WILLIAM'],
  BILLY: ['WILLIAM'], BOB: ['ROBERT'], BOBBY: ['ROBERT'], CATHY: ['CATHERINE', 'KATHLEEN'], CHUCK: ['CHARLES'], CINDY: ['CYNTHIA'],
  DAVE: ['DAVID'], DEB: ['DEBORAH', 'DEBRA'], DEBBIE: ['DEBORAH', 'DEBRA'], DICK: ['RICHARD'], JACK: ['JOHN'], JAKE: ['JACOB'],
  JENNY: ['JENNIFER'], JERRY: ['GERALD', 'JEROME'], JIM: ['JAMES'], JIMMY: ['JAMES'], JOE: ['JOSEPH'], JOEY: ['JOSEPH'], JUDY: ['JUDITH'],
  KATE: ['KATHERINE', 'CATHERINE', 'KATHRYN'], KATHY: ['KATHERINE', 'KATHLEEN', 'KATHRYN'], KATIE: ['KATHERINE', 'KATHRYN', 'KATHLEEN'], KATY: ['KATHERINE', 'KATHRYN'],
  KENNY: ['KENNETH'], LARRY: ['LAWRENCE'], LIBBY: ['ELIZABETH'], LIZ: ['ELIZABETH'], MAGGIE: ['MARGARET'], MANDY: ['AMANDA'],
  MIKE: ['MICHAEL'], MOLLY: ['MARY', 'MARGARET'], NICK: ['NICHOLAS'], PAT: ['PATRICIA', 'PATRICK'], PATTY: ['PATRICIA'], PEGGY: ['MARGARET'],
  RICK: ['RICHARD'], ROB: ['ROBERT'], RON: ['RONALD'], SANDY: ['SANDRA'], STEVE: ['STEVEN', 'STEPHEN'], SUE: ['SUSAN', 'SUZANNE'],
  TED: ['EDWARD', 'THEODORE'], TERRY: ['TERESA', 'TERRANCE', 'TERRENCE'], TINA: ['CHRISTINA'], TOM: ['THOMAS'], TONY: ['ANTHONY'], TRISH: ['PATRICIA'], WILL: ['WILLIAM'],
};

interface Person { surname: string; given: string[] }
type Source = 'owner' | 'registrant' | 'official' | 'licensee' | 'shared surname and mail' | 'resident';
interface Found { person: Person; sources: Set<Source>; listings: Set<string>; anchors: Set<string>; ownerKeys: Set<string>; companies: Set<string>; registrantKeys: Set<string> }

const plain = (s: string | null) =>
  (s ?? '').normalize('NFKD').toUpperCase().replace(/[\u0300-\u036f'’]/g, '').replace(/\d+(\.\d+)?\s*%/g, ' ')
    .replace(/%.*$/, ' ').replace(/\(TOD\)|\bETAL\b|\bET AL\b/g, ' ').replace(/[^A-Z0-9 &;-]/g, ' ').replace(/\s+/g, ' ').trim();
const compact = (s: string | null) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const SUFFIX = /^(JR|SR|II|III|IV)$/;
/** A name's words without a trailing 'Jr' or 'III'. */
const nameWords = (text: string) => text.split(' ').filter((w) => w && !SUFFIX.test(w));
const id = (p: Person) => `${p.surname}|${p.given[0]}`;
/**
 * Whether a host shown as `first` could be this person: 2 by first name, 1 by
 * nickname or shortening, 0 not. A shortening is rarer among voters than the
 * name it shortens, which keeps Robert from being Roberta.
 */
function fits(first: string, p: Person): 0 | 1 | 2 {
  const g = p.given[0]!;
  if (g === first) return 2;
  const shortens = first.length >= 3 && g.startsWith(first) && (asGiven.get(first) ?? 0) < (asGiven.get(g) ?? 0);
  return NICKNAMES[first]?.includes(g) || NICKNAMES[g]?.includes(first) || shortens ? 1 : 0;
}
const title = (s: string) => s.toLowerCase().replace(/(^|[ -])[a-z]/g, (c) => c.toUpperCase());

const db = await connect(dbPath);

// How often a word is a surname or a first name among the state's voters.
const asSurname = new Map<string, number>();
const asGiven = new Map<string, number>();
for (const [column, counts] of [['last_name', asSurname], ['first_name', asGiven]] as const)
  for (const r of await db.rows<{ name: string; n: number }>(`SELECT ${column} AS name, count(*)::INTEGER AS n FROM state_voters WHERE ${column} IS NOT NULL GROUP BY 1`))
    counts.set(plain(r.name), (counts.get(plain(r.name)) ?? 0) + r.n);

/** The people an owner of record lists, surname first; null when a part does not parse. */
function ownersOf(raw: string | null): Person[] | null {
  const text = plain(raw);
  if (!text || NOT_A_PERSON.test(text) || /\d/.test(text)) return null;
  const people: Person[] = [];
  let surname: string | undefined;
  for (const part of text.split(SPLIT)) {
    const words = nameWords(part);
    if (!words.length) continue;
    let given = words;
    if (surname === undefined || (words.length >= 2 && words[0]!.length > 1 &&
        (words[0] === surname || (asSurname.get(words[0]!) ?? 0) > (asGiven.get(words[0]!) ?? 0)))) {
      if (words.length < 2) return null;
      surname = words[0]!;
      given = words.slice(1);
    }
    if (given[0]!.length < 2 || given.length > 3) return null;
    people.push({ surname, given });
  }
  return people.length ? people : null;
}

/** A person written given name first, 'Jane M Smith'. */
function givenFirst(raw: string | null): Person | null {
  const text = plain(raw);
  if (!text || NOT_A_PERSON.test(text) || /[\d&;]/.test(text)) return null;
  const words = nameWords(text);
  if (words.length < 2 || words.length > 4 || words[0]!.length < 2 || words.at(-1)!.length < 2) return null;
  return { surname: words.at(-1)!, given: words.slice(0, -1) };
}

const listings = await db.rows<{
  host_id: string; host_name: string; listing_id: string; registrant: string | null; registrant_key: string | null;
  parcel_id: string | null; owner_name: string | null; owner_key: string | null; owner_address_key: string | null; owner_address: string | null;
}>(`
  WITH own AS (SELECT record_key, any_value(name) AS name, any_value(name_key) AS name_key, any_value(address_key) AS address_key, any_value(address) AS address
      FROM entity_mentions WHERE source = 'property_parcels' GROUP BY 1),
  reg AS (SELECT record_key, any_value(name) AS name, any_value(name_key) AS name_key FROM entity_mentions WHERE source = 'registrations' GROUP BY 1)
  SELECT l.host_id::VARCHAR AS host_id, h.name AS host_name, l.listing_id::VARCHAR AS listing_id, reg.name AS registrant, reg.name_key AS registrant_key,
      own.record_key AS parcel_id, own.name AS owner_name, own.name_key AS owner_key, own.address_key AS owner_address_key, own.address AS owner_address
  FROM listings_active_with_registration l
  JOIN hosts h ON h.host_id = l.host_id AND h.valid_to IS NULL
  LEFT JOIN reg ON reg.record_key = l.registration_id
  LEFT JOIN own ON own.record_key = l.registration_parcel_id
  ORDER BY host_id, listing_id`);

const files = await readFiles(dir);
const entityName = new Map(files.entities.map((e) => [e.entityId, e]));
const resolved = new Map<string, { status: string; ids: string[] }>();
for (const r of await db.rows<{ name_key: string; address_key: string; status: string; ids: string | null }>(
  `SELECT DISTINCT name_key, address_key, status, array_to_string(entity_ids, ',') AS ids FROM entity_mentions_resolved WHERE status <> 'unlinked'`,
)) resolved.set(`${r.name_key}@${r.address_key}`, { status: r.status, ids: (r.ids ?? '').split(',').filter(Boolean) });
// A voter's key is no mention's, so its decisions are read from the file.
const entityOfKey = new Map<string, string>();
for (const d of files.decisions) {
  if (d.verdict === 'is') entityOfKey.set(`${d.nameKey}@${d.addressKey}`, d.entityId);
  else if (d.verdict === 'is_not' && entityOfKey.get(`${d.nameKey}@${d.addressKey}`) === d.entityId) entityOfKey.delete(`${d.nameKey}@${d.addressKey}`);
}
const drops = new Set(files.mailDrops.map((d) => d.addressKey));

// Companies by name, letters and digits only; a name two entities have is no use.
const wanted = new Set(listings.flatMap((l) => [compact(l.registrant), compact(l.owner_name)]).filter(Boolean));
const licensees = new Map<string, Set<string>>();
for (const r of await db.rows<{ owners: string; business_name: string }>(
  "SELECT owners, business_name FROM state_business_licenses WHERE owners IS NOT NULL AND business_name IS NOT NULL",
)) {
  const key = compact(r.business_name);
  if (wanted.has(key) && key.length >= 8) (licensees.get(key) ?? licensees.set(key, new Set()).get(key)!).add(r.owners);
}

for (const holders of licensees.values()) if (holders.size === 1) wanted.add(compact([...holders][0]!));
const companies = new Map<string, { number: string; name: string }>();
const twice = new Set<string>();
for (const e of await db.rows<{ entity_number: string; legal_name: string }>(
  "SELECT entity_number, legal_name FROM state_entities WHERE legal_name IS NOT NULL AND entity_type NOT ILIKE '%name%'",
)) {
  const key = compact(e.legal_name);
  if (!wanted.has(key)) continue;
  if (companies.has(key)) twice.add(key);
  companies.set(key, { number: e.entity_number, name: e.legal_name });
}
for (const key of twice) companies.delete(key);
const officials = new Map<string, { person: Person; titles: Set<string> }[]>();
for (const o of await db.rows<{ n: string; first: string; last: string; title: string }>(
  `SELECT parent_entity_number AS n, official_first_name AS first, official_last_or_entity_name AS last, official_title AS title
   FROM state_entity_officials WHERE official_first_name IS NOT NULL AND official_title IN ${sqlList(OFFICIAL_TITLES)}
     AND parent_entity_number IN ${sqlList([...companies.values()].map((c) => c.number))}`,
)) {
  const given = nameWords(plain(o.first));
  const surname = nameWords(plain(o.last)).at(-1);
  if (!given[0] || !surname) continue;
  const list = officials.get(o.n) ?? officials.set(o.n, []).get(o.n)!;
  const known = list.find((x) => id(x.person) === id({ surname, given }));
  if (known) known.titles.add(o.title);
  else list.push({ person: { surname, given }, titles: new Set([o.title]) });
}
// Voters who could be any of these people, or at an owner's mailing address.
const surnames = new Set<string>();
const ownerAddresses = [...new Set(listings.map((l) => l.owner_address_key).filter((a): a is string => !!a && !drops.has(a)))];
const residents = new Map<string, Person[]>();
for (const v of await db.rows<{ first: string; last: string; address_key: string }>(
  `WITH v AS (SELECT first_name AS first, last_name AS last, ${addressKeyText("replace(replace(upper(residence_address), ' LP', ' LOOP'), ' WY', ' WAY')", 'residence_zip')} AS home,
      ${addressKeyText('mailing_address1', 'mailing_zip')} AS mail FROM state_voters WHERE first_name IS NOT NULL)
   SELECT DISTINCT first, last, address_key FROM (SELECT first, last, home AS address_key FROM v UNION ALL SELECT first, last, mail FROM v) WHERE address_key IN ${sqlList(ownerAddresses)}`,
)) (residents.get(v.address_key) ?? residents.set(v.address_key, []).get(v.address_key)!).push({ surname: plain(v.last), given: plain(v.first).split(' ') });
for (const list of residents.values()) if (list.length <= MAX_RESIDENTS) for (const p of list) surnames.add(p.surname);
for (const l of listings) {
  for (const p of ownersOf(l.owner_name) ?? []) surnames.add(p.surname);
  const r = givenFirst(l.registrant);
  if (r) surnames.add(r.surname);
  for (const c of [companies.get(compact(l.registrant)), companies.get(compact(l.owner_name))])
    for (const o of (c && officials.get(c.number)) ?? []) surnames.add(o.person.surname);
  for (const owners of licensees.get(compact(l.registrant)) ?? [])
    for (const part of owners.split(';')) { const p = givenFirst(part); if (p) surnames.add(p.surname); }
}
interface Voter { voter_id: string; first: string; last: string; name_key: string; address_key: string; mailing_key: string; raw: string; address: string }
const voters = new Map<string, Voter[]>();
for (const v of await db.rows<Voter>(
  `SELECT voter_id, first_name AS first, last_name AS last, name_key, address_key, ${addressKeyText('mailing_address1', 'mailing_zip')} AS mailing_key,
     concat_ws(' ', first_name, middle_name, last_name, suffix_name) AS raw,
     CASE WHEN upper(residence_address) = 'PRIVATE' THEN mailing_address1 ELSE residence_address END AS address
   FROM (${votersKeyedSql([...surnames].map((s) => `('${s.split('-')[0]}')`).join(',').replace(/^/, 'SELECT word FROM (VALUES ') + ') t(word)')}) WHERE first_name IS NOT NULL`,
)) {
  const p = { surname: plain(v.last), given: plain(v.first).split(' ') };
  (voters.get(id(p)) ?? voters.set(id(p), []).get(id(p))!).push(v);
}
const bySurname = new Map<string, [Person, Voter][]>();
for (const [key, vs] of voters) {
  const [surname, first] = key.split('|') as [string, string];
  const list = bySurname.get(surname) ?? bySurname.set(surname, []).get(surname)!;
  for (const v of vs) list.push([{ surname, given: [first] }, v]);
}

const decisions: Decision[] = [];
const entities: Entity[] = [];
const relations: Relation[] = [];
const decided = new Set<string>();
const anchorEntity = new Map<string, string>();
const uniqueEntity = new Map<string, string>();
const companyEntity = new Map<string, string>();

function newEntity(kind: Entity['kind'], name: string, note: string): string {
  const entityId = nextEntityId([...files.entities, ...entities]);
  entities.push({ entityId, kind, name, note });
  return entityId;
}
function decide(nameKey: string, addressKey: string, ids: string[], exampleName: string, exampleAddress: string, note: string): boolean {
  const key = `${nameKey}@${addressKey}`;
  if (decided.has(key) || resolved.has(key) || entityOfKey.has(key)) return false;
  decided.add(key);
  if (ids.length === 1) entityOfKey.set(key, ids[0]!);
  for (const entityId of ids)
    decisions.push({ decidedOn: TODAY, decidedBy: BY, nameKey, addressKey, verdict: ids.length === 1 ? 'is' : 'includes', entityId, exampleName, exampleAddress, note });
  return true;
}

// What earlier reviews linked: the person of that name behind the same owner name.
for (const l of listings) {
  const key = `${l.owner_key}@${l.owner_address_key}`;
  for (const entityId of resolved.get(key)?.ids ?? []) {
    const e = entityName.get(entityId);
    const p = e?.kind === 'person' ? givenFirst(e.name) : null;
    if (p) anchorEntity.set(`${id(p)}#own:${key}`, entityId);
  }
  const company = resolved.get(`${l.registrant_key}@`)?.ids ?? [];
  if (company.length === 1 && entityName.get(company[0]!)?.kind === 'company') companyEntity.set(compact(l.registrant), company[0]!);
}

for (const d of files.decisions) {
  const e = d.verdict !== 'is_not' && d.addressKey && !drops.has(d.addressKey) ? entityName.get(d.entityId) : undefined;
  const p = e?.kind === 'person' ? givenFirst(e.name) : null;
  if (p) anchorEntity.set(`${id(p)}#addr:${d.addressKey}`, d.entityId);
}

for (const e of files.entities) {
  const p = e.kind === 'person' ? givenFirst(e.name) : null;
  if (p && voters.get(id(p))?.length === 1) uniqueEntity.set(id(p), e.entityId);
}

const byHost = Map.groupBy(listings, (l) => l.host_id);
const tally = { person: 0, several: 0, thin: 0, none: 0, business: 0, conflict: 0 };
const lines: string[] = [];
const left: string[] = [];

for (const [hostId, own] of [...byHost].sort((a, b) => b[1].length - a[1].length)) {
  const hostKey = `AIRBNB HOST ${hostId}`;
  if (resolved.has(`${hostKey}@`)) continue;
  const name = plain(own[0]!.host_name);
  const firsts = [...new Set(name.split(SPLIT).map((p) => p.split(' ')[0] ?? '').filter((f) => f.length > 2))];
  if (!firsts.length || NOT_A_PERSON.test(name) || firsts.length > 2) { tally.business++; left.push(`business  ${own.length} ${own[0]!.host_name} ${hostId}`); continue; }

  const found = new Map<string, Found>();
  const add = (person: Person, source: Source, l: (typeof own)[number], more: { owner?: boolean; company?: string; registrant?: boolean; anchor?: string }) => {
    if (!firsts.some((f) => fits(f, person))) return;
    const f = found.get(id(person)) ?? found.set(id(person), {
      person, sources: new Set(), listings: new Set(), anchors: new Set(), ownerKeys: new Set(), companies: new Set(), registrantKeys: new Set(),
    }).get(id(person))!;
    if (person.given.length > f.person.given.length) f.person = person;
    f.sources.add(source);
    f.listings.add(l.listing_id);
    if (more.owner) { f.ownerKeys.add(l.parcel_id!); f.anchors.add(`own:${l.owner_key}@${l.owner_address_key}`); if (l.owner_address_key && !drops.has(l.owner_address_key)) f.anchors.add(`addr:${l.owner_address_key}`); }
    if (more.company) { f.companies.add(more.company); f.anchors.add(`co:${more.company}`); }
    if (more.registrant) f.registrantKeys.add(l.registrant_key!);
    if (more.anchor) f.anchors.add(more.anchor);
  };
  for (const l of own) {
    const owners = ownersOf(l.owner_name) ?? [];
    for (const p of owners) add(p, 'owner', l, { owner: true });
    const registrant = givenFirst(l.registrant);
    if (registrant && voters.has(id(registrant))) add(registrant, 'registrant', l, { registrant: true });
    for (const key of new Set([compact(l.registrant), compact(l.owner_name)])) {
      const c = companies.get(key);
      for (const o of (c && officials.get(c.number)) ?? []) add(o.person, 'official', l, { company: key });
    }
    const holders = licensees.get(compact(l.registrant));
    if (holders?.size === 1) for (const part of [...holders][0]!.split(';')) {
      const p = givenFirst(part);
      if (p) add(p, 'licensee', l, { anchor: `lic:${compact(l.registrant)}` });
      const c = companies.get(compact(part));
      for (const o of (c && officials.get(c.number)) ?? []) add(o.person, 'licensee', l, { anchor: `co:${compact(part)}` });
    }
    if (l.owner_address_key && !drops.has(l.owner_address_key))
      for (const surname of new Set(owners.map((p) => p.surname)))
        for (const [p, v] of bySurname.get(surname) ?? [])
          if (v.address_key === l.owner_address_key || v.mailing_key === l.owner_address_key)
            add(p, 'shared surname and mail', l, { anchor: `addr:${l.owner_address_key}` });
    const there = residents.get(l.owner_address_key ?? '') ?? [];
    if (there.length <= MAX_RESIDENTS) for (const p of there)
      if (!owners.some((o) => o.surname === p.surname)) add(p, 'resident', l, { anchor: `addr:${l.owner_address_key}` });
  }

  for (const f of found.values()) {
    const names = new Set(own.filter((l) => f.listings.has(l.listing_id)).map((l) => compact(l.registrant)).filter((r) => r && !GENERIC_REGISTRANT.test(r)));
    for (const l of own) if (names.has(compact(l.registrant))) f.listings.add(l.listing_id);
  }
  const matches = firsts.map((f) => {
    const exact = [...found.values()].filter((x) => fits(f, x.person) === 2);
    return exact.length ? exact : [...found.values()].filter((x) => fits(f, x.person) === 1);
  });
  const label = `${own.length} ${own[0]!.host_name} ${hostId}`;
  if (matches.some((m) => m.length === 0)) { tally.none++; left.push(`no-match  ${label} | ${[...new Set(own.map((l) => l.registrant))].slice(0, 4).join(', ')}`); continue; }
  if (matches.some((m) => m.length > 1)) { tally.several++; left.push(`several   ${label} | ${matches.flat().map((m) => id(m.person)).join(', ')}`); continue; }
  const people = matches.map((m) => m[0]!);
  if (people.some((p) => p.listings.size < own.length * MIN_COVERAGE)) { tally.thin++; left.push(`thin      ${label} | ${people.map((p) => `${id(p.person)} ${p.listings.size}/${own.length}`).join(', ')}`); continue; }

  // The voter each is: their name at the mailing address of a parcel their name or shared surname is on.
  const voterOf = people.map((p) => {
    const at = new Set(own.filter((l) => p.listings.has(l.listing_id) && (p.sources.has('owner') || p.sources.has('shared surname and mail') || p.sources.has('resident')))
      .map((l) => l.owner_address_key).filter((a) => a && !drops.has(a)));
    const namesakes = voters.get(id(p.person)) ?? [];
    const same = namesakes.filter((v) => at.has(v.address_key) || at.has(v.mailing_key));
    return same.length === 1 && namesakes.filter((v) => v.name_key === same[0]!.name_key && v.address_key === same[0]!.address_key).length === 1 ? same[0]! : undefined;
  });

  // The entity each person already is: by that voter, by what they share with one, or by a name one voter has.
  const known = people.map((p, i) => {
    const ids = new Set([...p.anchors].map((a) => anchorEntity.get(`${id(p.person)}#${a}`)).filter((x) => x !== undefined));
    const v = voterOf[i];
    const linked = v && entityOfKey.get(`${v.name_key}@${v.address_key}`);
    if (linked) ids.add(linked);
    if (!ids.size && voters.get(id(p.person))?.length === 1 && uniqueEntity.has(id(p.person))) ids.add(uniqueEntity.get(id(p.person))!);
    return ids;
  });
  if (known.some((k) => k.size > 1)) { tally.conflict++; left.push(`conflict  ${label} | ${known.map((k) => [...k].join('/')).join(', ')}`); continue; }

  const ids = people.map((p, i) => {
    const entityId = [...known[i]!][0] ?? newEntity('person', title(`${p.person.given.join(' ')} ${p.person.surname}`), '');
    for (const a of p.anchors) anchorEntity.set(`${id(p.person)}#${a}`, entityId);
    if (voters.get(id(p.person))?.length === 1) uniqueEntity.set(id(p.person), entityId);
    return entityId;
  });
  const why = people.map((p) => `${title(p.person.given[0]!)} ${title(p.person.surname)}: ${[...p.sources].join(', ')} of ${p.listings.size} of ${own.length} listings`).join('; ');
  decide(hostKey, '', ids, own[0]!.host_name, '', `the one person the host's first name fits behind its listings. ${why}`);
  tally.person++;
  lines.push(`${label} -> ${why}`);

  people.forEach((p, i) => {
    const entityId = ids[i]!;
    for (const l of own) {
      // The owner name that lists them, for everyone it lists.
      if (l.parcel_id && p.ownerKeys.has(l.parcel_id) && !decided.has(`${l.owner_key}@${l.owner_address_key}`) && !resolved.has(`${l.owner_key}@${l.owner_address_key}`)) {
        const anchor = `own:${l.owner_key}@${l.owner_address_key}`;
        const listed = [...new Map(ownersOf(l.owner_name)!.map((o) => [id(o), o])).values()].map((o) => {
          if (id(o) === id(p.person)) return entityId;
          const shared = [anchor, `with:${entityId}`, ...(l.owner_address_key && !drops.has(l.owner_address_key) ? [`addr:${l.owner_address_key}`] : [])].map((x) => `${id(o)}#${x}`);
          const e = shared.map((x) => anchorEntity.get(x)).find((x) => x !== undefined) ??
            (voters.get(id(o))?.length === 1 ? uniqueEntity.get(id(o)) : undefined) ?? newEntity('person', title(`${o.given.join(' ')} ${o.surname}`), '');
          for (const x of shared) anchorEntity.set(x, e);
          if (voters.get(id(o))?.length === 1) uniqueEntity.set(id(o), e);
          return e;
        });
        decide(l.owner_key!, l.owner_address_key!, [...new Set(listed)], l.owner_name!, l.owner_address ?? '', 'the people the owner name lists');
      }
      if (l.registrant_key && p.registrantKeys.has(l.registrant_key) && voters.get(id(p.person))!.length === 1)
        decide(l.registrant_key, '', [entityId], l.registrant!, '', 'registrant name; one voter in the state has it');
      for (const [key, nameKey, addressKey, raw, address] of [
        [compact(l.registrant), l.registrant_key, '', l.registrant, ''],
        [compact(l.owner_name), l.owner_key, l.owner_address_key, l.owner_name, l.owner_address],
      ] as const) {
        if (!p.companies.has(key) || !nameKey) continue;
        const c = companies.get(key)!;
        let company = companyEntity.get(key) ?? (resolved.get(`${nameKey}@${addressKey}`)?.ids ?? []).find((e) => entityName.get(e)?.kind === 'company');
        // An earlier review linked this name to something other than a company.
        if (!company && resolved.has(`${nameKey}@${addressKey}`)) continue;
        company ??= newEntity('company', c.name, `state entity ${c.number}`);
        companyEntity.set(key, company);
        decide(nameKey, '', [company], raw!, address ?? '', `company name; state entity ${c.number}`);
        const official = officials.get(c.number)!.find((o) => id(o.person) === id(p.person))!;
        const owns = [...official.titles].filter((t) => OWNER_TITLES.has(t));
        const relation = { entityId, relation: 'member_of' as const, otherEntityId: company };
        if (owns.length && ![...files.relations, ...relations].some((r) => r.entityId === entityId && r.otherEntityId === company && r.relation === 'member_of'))
          relations.push({ decidedOn: TODAY, decidedBy: BY, ...relation, verdict: 'is', note: `${owns.join(', ')} in state entity ${c.number}` });
      }
    }
    const v = voterOf[i];
    if (v) decide(v.name_key, v.address_key, [entityId], v.raw, v.address, "the voter of this name at the owner's mailing address");
  });
}

const show = process.env.SHOW ? Number(process.env.SHOW) : 25;
console.log(lines.slice(0, show).join('\n'));
console.log('--- left');
console.log(left.slice(0, show).join('\n'));
console.log(tally, `${entities.length} entities, ${decisions.length} decisions, ${relations.length} relations`);
if (flag === '--write') {
  await appendEntities(dir, entities);
  await appendDecisions(dir, decisions);
  await appendRelations(dir, relations);
}
db.close();
