/**
 * The entity views: who the people and organizations behind owners, hosts,
 * registrants and licensees are.
 *
 * A **mention** is one appearance of an entity in a source: a parcel's owner of
 * record, a registration's registrant, an Airbnb host account, a license's
 * licensee. Its **evidence key** is its normalized name and address
 * (`name_key`, `address_key`). Decisions in `curated_entity_decisions` are
 * made about evidence keys, not about mentions, so a new mention with a key
 * already decided (the same company at the same address, on a parcel bought
 * yesterday) is linked without anyone deciding again.
 *
 * Linking is never automatic. `entity_link_proposals` proposes; a person or
 * agent decides, by appending to `curated/entities/decisions.csv`.
 *
 * Changing `nameKeySql` or `addressKeySql` changes keys that decisions were
 * made about. Re-key the decisions file in the same change: each decision
 * keeps an example name and address for that.
 */

import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { boolean, integer, varchar } from 'drizzle-orm/pg-core';

import { day, id, varcharList } from './columnTypes.ts';
import {
  aliased,
  columnsOf,
  cte,
  defineView,
  omit,
  recursiveCte,
  renderQuery,
  replaceAll,
  select,
  selectDistinct,
  sqlText,
  union,
  unionAll,
  unnest,
  withCtes,
  type Query,
} from './query.ts';
import {
  curatedEntities,
  curatedEntityDecisions,
  curatedEntityRelations,
  curatedMailDrops,
  derivedAddressKeys,
  derivedNameKeys,
  propertyParcels,
  stateBusinessLicenses,
  stateEntities,
  stateEntityOfficials,
  stateVoters,
} from './schema.ts';
import {
  hosts,
  licenses,
  listingsActiveWithRegistration,
  livingUnits,
  registrations,
  registrationsActive,
  SHORT_TERM_RENTALS,
} from './views.ts';

/** The entity a decision links a key to when the key names no entity: 'Airbnb', 'None'. */
export const NOT_AN_ENTITY_ID = 'E000000';

/** One person or one organization each: a couple is two `person` entities. */
export const ENTITY_KINDS = ['person', 'company', 'trust', 'government', 'nonprofit', 'none'] as const;
export type EntityKind = (typeof ENTITY_KINDS)[number];

/**
 * What one entity can be to another. The first four say what a document says.
 * member_of: owns part of it, as a member, shareholder, partner or owner in a
 * company filing. trustee_of: named as a trustee, or as a person the trust is
 * for. manages_for: runs it, as a manager, officer or director with no share.
 * agent_for: its registered agent. associated_with: something other than a
 * document ties them, such as a shared mailing address, and what one is to the
 * other is not known.
 */
export const ENTITY_RELATIONS = ['member_of', 'trustee_of', 'manages_for', 'agent_for', 'associated_with'] as const;
export type EntityRelation = (typeof ENTITY_RELATIONS)[number];

/**
 * A decision's verdict about an evidence key and an entity. 'is': the key
 * names that entity alone. 'includes': it names that entity among others, as
 * 'SMITH JOHN & JANE' names two people. 'is_not': it does not name it.
 */
export const VERDICTS = ['is', 'includes', 'is_not'] as const;
export type Verdict = (typeof VERDICTS)[number];

/** A relation, or the columns of one, that has at least the columns `K`. */
type With<K extends string> = SQLWrapper & { readonly [P in K]: SQLWrapper };

const NULL = sql`NULL`;

/**
 * A mailing city and state as one place: 'Eagle River, AK' for 'EAGLE RIVER'
 * and ' eagle  river ' alike. Sources differ in capitals and spaces. Military
 * post offices and bases keep their capitals: 'APO, AP'.
 */
export function placeSql(city: SQLWrapper, state: SQLWrapper): SQL {
  const words = sql`list_filter(string_split_regex(lower(${city}), ${String.raw`\s+`}), lambda w: w <> '')`;
  const word = sql`CASE
      WHEN w IN ('apo', 'fpo', 'dpo', 'jber') THEN upper(w)
      WHEN regexp_matches(w, '^mc[a-z]{3}') THEN 'Mc' || upper(w[3]) || w[4:]
      ELSE upper(w[1]) || w[2:]
    END`;
  return sql`concat_ws(', ', nullif(array_to_string(list_transform(${words}, lambda w: ${word}), ' '), ''),
    upper(trim(${state})))`;
}

/**
 * A name's key: upper case, without apostrophes ('LET'S' is 'LETS'), shares ('50%'), care-of agents (after
 * '%'), private mailbox numbers, '(TOD)', punctuation, 'THE', 'AND' and '&',
 * with company suffixes spelled one way, and its words sorted and
 * deduplicated, so 'SMITH JOHN & JANE', 'Jane and John Smith' and 'SMITH
 * JANE & JOHN' share one key. NULL for a name with no words.
 */
export function nameKeySql(name: SQLWrapper): SQL {
  const cleaned = replaceAll(sql`upper(${name})`, [
    ["['’]", ''],
    [String.raw`\d+(\.\d+)?\s*%\s*(EACH\b|EA\b)?`, ' '],
    ['%.*$', ''],
    [String.raw`\bPMB\s*#?\s*\S+`, ' '],
    [String.raw`\(TOD\)`, ' '],
    ['[^A-Z0-9& ]', ' '],
    [String.raw`\bL L C\b|\bLIMITED LIABILITY (COMPANY|CO)\b|\bLTD LIABILITY (COMPANY|CO)\b`, 'LLC'],
    [String.raw`\bINCORPORATED\b`, 'INC'],
    [String.raw`\bCORPORATION\b`, 'CORP'],
    [String.raw`\bCOMPANY\b`, 'CO'],
    [String.raw`\b(THE|AND)\b|&`, ' '],
    [String.raw`\s+`, ' '],
  ]);
  return sql`nullif(array_to_string(list_sort(list_distinct(string_split(trim(${cleaned}), ' '))), ' '), '')`;
}

/**
 * An address's key: the street line, upper case, without punctuation and
 * unit words, with street types and directions abbreviated, then the 5-digit
 * zip, then 'PMB <n>' when the owner name carries one. '' when there is no
 * street line, so a decision with an empty address_key ("any address")
 * covers mentions with none.
 */
export function addressKeySql(line: SQLWrapper, zip: SQLWrapper, pmb: SQLWrapper = NULL): SQL {
  const street = replaceAll(sql`upper(${line})`, [
    ['[.,#]', ' '],
    [String.raw`\bP\s*O\s*BOX\b|\bPOST OFFICE BOX\b`, 'PO BOX'],
    [String.raw`\bAVENUE\b`, 'AVE'],
    [String.raw`\bSTREET\b`, 'ST'],
    [String.raw`\bDRIVE\b`, 'DR'],
    [String.raw`\bROAD\b`, 'RD'],
    [String.raw`\bCIRCLE\b`, 'CIR'],
    [String.raw`\bBOULEVARD\b`, 'BLVD'],
    [String.raw`\bLANE\b`, 'LN'],
    [String.raw`\bCOURT\b`, 'CT'],
    [String.raw`\bPLACE\b`, 'PL'],
    [String.raw`\bHIGHWAY\b`, 'HWY'],
    [String.raw`\bPARKWAY\b`, 'PKWY'],
    [String.raw`\bTERRACE\b`, 'TER'],
    [String.raw`\bNORTHEAST\b`, 'NE'],
    [String.raw`\bNORTHWEST\b`, 'NW'],
    [String.raw`\bSOUTHEAST\b`, 'SE'],
    [String.raw`\bSOUTHWEST\b`, 'SW'],
    [String.raw`\bNORTH\b`, 'N'],
    [String.raw`\bSOUTH\b`, 'S'],
    [String.raw`\bEAST\b`, 'E'],
    [String.raw`\bWEST\b`, 'W'],
    [String.raw`\b(SUITE|STE|UNIT|APT|APARTMENT|NO)\b`, ' '],
    [String.raw`\s+`, ' '],
  ]);
  const zip5 = sql`coalesce(left(regexp_replace(${zip}, '[^0-9]', '', 'g'), 5), '')`;
  return sql`CASE WHEN nullif(trim(${line}), '') IS NULL THEN ''
    ELSE trim(trim(${street}) || ' ' || ${zip5} || coalesce(' PMB ' || ${pmb}, '')) END`;
}

/** The private mailbox number an owner name carries ('JONES DONALD G  PMB 715'), or NULL. */
function mailboxSql(ownerName: SQLWrapper): SQL {
  return sql`nullif(regexp_extract(upper(${ownerName}), ${String.raw`\bPMB\s*#?\s*(\S+)`}, 1), '')`;
}

/**
 * A name key's distinctive words, as a space-separated string: without
 * company and trust words, place names and single letters. Two names that
 * share one are worth a reviewer's look; names that share only 'LLC' are not.
 */
function significantWordsSql(nameKey: SQLWrapper): SQL {
  return sql`trim(${replaceAll(nameKey, [
    [
      String.raw`\b(LLC|INC|CORP|CO|LP|LLP|LTD|TRUST|TRUSTEE|TRUSTEES|REVOCABLE|IRREVOCABLE|LIVING|FAMILY|ESTATE|PROPERTIES|PROPERTY|RENTALS|RENTAL|HOLDINGS|INVESTMENTS|GROUP|MANAGEMENT|ALASKA|AK|ANCHORAGE|GIRDWOOD|JR|SR|II|III|[A-Z0-9])\b`,
      ' ',
    ],
    [String.raw`\s+`, ' '],
  ])})`;
}

/** Whether two significant-words strings share a word. */
function sharesWordSql(a: SQLWrapper, b: SQLWrapper): SQL {
  return sql`(${a} <> '' AND ${b} <> '' AND len(list_intersect(string_split(${a}, ' '), string_split(${b}, ' '))) > 0)`;
}

/** Address keys at which more than this many distinct surnames get mail are proposed as mail drops. */
export const MAIL_DROP_MIN_SURNAMES = 8;

// --------------------------------------------------------------------------
// Mentions

/** One branch of `entity_mentions`: a source's records under one role. */
interface MentionSource {
  source: string;
  role: string;
  from: SQL;
  where: SQL;
  recordKey: SQLWrapper;
  name: SQLWrapper;
  /** For display: the address as the source gives it. */
  address: SQLWrapper;
  city: SQLWrapper;
  state: SQLWrapper;
  /** The street line, zip and private mailbox number the address key is made from. */
  line: SQLWrapper;
  zip: SQLWrapper;
  pmb: SQLWrapper;
  strActive: SQL;
  communityCouncil: SQLWrapper;
  parcelId: SQLWrapper;
}

/** Parcels with an active registration. A query over `MENTION_SOURCES` defines this CTE. */
const strParcels = (() => {
  const r = aliased(registrationsActive, 'r');
  return cte(
    'str_parcels',
    select(
      { parcelId: r.parcelId, communityCouncil: sql`min(${r.communityCouncil})` },
      sql`FROM ${r} WHERE ${r.parcelId} IS NOT NULL GROUP BY ${r.parcelId}`,
    ),
  );
})();

function parcelOwners(): MentionSource {
  const p = aliased(propertyParcels, 'p');
  return {
    source: 'property_parcels',
    role: 'owner',
    from: sql`${p} LEFT JOIN ${strParcels} ON ${strParcels.parcelId} = ${p.parcelId}`,
    where: sql`${p.ownerName} IS NOT NULL AND upper(${p.ownerName}) <> 'PROPERTY OWNER OF RECORD'`,
    recordKey: p.parcelId,
    name: p.ownerName,
    address: sql`concat_ws(', ', ${p.ownerAddress}, ${p.ownerCity}, concat_ws(' ', ${p.ownerState}, ${p.ownerZip}))`,
    city: p.ownerCity,
    state: p.ownerState,
    line: p.ownerAddress,
    zip: p.ownerZip,
    pmb: mailboxSql(p.ownerName),
    strActive: sql`${strParcels.parcelId} IS NOT NULL`,
    communityCouncil: strParcels.communityCouncil,
    parcelId: p.parcelId,
  };
}

function registrants(): MentionSource {
  const r = aliased(registrations, 'r');
  return {
    source: 'registrations',
    role: 'registrant',
    from: sql`${r}`,
    where: sql`${r.businessName} IS NOT NULL`,
    recordKey: r.registrationId,
    name: r.businessName,
    // The rental's address, not the registrant's, so it is shown but not
    // part of the key: two registrants of units in one building share
    // nothing but the building.
    address: r.registeredAddress,
    city: NULL,
    state: NULL,
    line: NULL,
    zip: NULL,
    pmb: NULL,
    strActive: sql`coalesce(${r.isActive}, false)`,
    communityCouncil: r.communityCouncil,
    parcelId: r.parcelId,
  };
}

function muniLicensees(): MentionSource {
  const l = aliased(licenses, 'l');
  return {
    source: 'licenses',
    role: 'licensee',
    from: sql`${l}`,
    where: sql`${l.businessName} IS NOT NULL AND ${l.licenseType} IS DISTINCT FROM ${SHORT_TERM_RENTALS}`,
    recordKey: sql`${l.cityviewLicenseId}::VARCHAR`,
    name: l.businessName,
    address: l.address,
    city: NULL,
    state: NULL,
    line: sql`split_part(${l.address}, ',', 1)`,
    zip: sql`regexp_extract(${l.address}, ${String.raw`(\d{5})(-\d{4})?\s*$`}, 1)`,
    pmb: NULL,
    strActive: sql`false`,
    communityCouncil: l.communityCouncil,
    parcelId: l.parcelId,
  };
}

/** A state business license's licensee, or the name the business trades under. */
function stateLicenseNames(role: 'licensee' | 'trade_name'): MentionSource {
  const s = aliased(stateBusinessLicenses, 's');
  const name = role === 'licensee' ? s.owners : s.businessName;
  return {
    source: 'state_business_licenses',
    role,
    from: sql`${s}`,
    where: sql`${name} IS NOT NULL`,
    recordKey: s.licenseNumber,
    name,
    address: sql`concat_ws(', ', ${s.mailingLine1}, ${s.mailingCity}, concat_ws(' ', ${s.mailingState}, ${s.mailingZip}))`,
    city: s.mailingCity,
    state: s.mailingState,
    line: s.mailingLine1,
    zip: s.mailingZip,
    pmb: NULL,
    strActive: sql`false`,
    communityCouncil: NULL,
    parcelId: NULL,
  };
}

const MENTION_SOURCES: readonly MentionSource[] = [
  parcelOwners(),
  registrants(),
  muniLicensees(),
  stateLicenseNames('licensee'),
  // entity_mentions drops a trade name whose key is the licensee's.
  stateLicenseNames('trade_name'),
];

const mentionColumns = {
  source: varchar('source'),
  recordKey: varchar('record_key'),
  role: varchar('role'),
  name: varchar('name'),
  address: varchar('address'),
  city: varchar('city'),
  state: varchar('state'),
  nameKey: varchar('name_key'),
  addressKey: varchar('address_key'),
  strActive: boolean('str_active'),
  communityCouncil: varchar('community_council'),
  parcelId: varchar('parcel_id'),
};

type MentionFields = Record<keyof typeof mentionColumns, SQLWrapper>;

/**
 * A source's mentions, with keys from the caches where they hold the value
 * and computed here where they do not. CASE runs the computation only for
 * the rows that need it.
 */
function mentionsOf(m: MentionSource): Query<MentionFields> {
  const nk = aliased(derivedNameKeys, 'nk');
  const ak = aliased(derivedAddressKeys, 'ak');
  return select(
    {
      source: sql`${m.source}`,
      recordKey: m.recordKey,
      role: sql`${m.role}`,
      name: m.name,
      address: m.address,
      city: m.city,
      state: m.state,
      nameKey: sql`CASE WHEN ${nk.name} IS NULL THEN ${nameKeySql(m.name)} ELSE ${nk.nameKey} END`,
      addressKey: sql`CASE WHEN ${ak.line} IS NULL THEN ${addressKeySql(m.line, m.zip, m.pmb)} ELSE ${ak.addressKey} END`,
      strActive: m.strActive,
      communityCouncil: m.communityCouncil,
      parcelId: m.parcelId,
    },
    sql`FROM ${m.from}
      LEFT JOIN ${nk} ON ${nk.name} = ${m.name}
      LEFT JOIN ${ak} ON ${ak.line} = coalesce(${m.line}, '') AND ${ak.zip} = coalesce(${m.zip}, '')
        AND ${ak.pmb} = coalesce(${m.pmb}, '')
      WHERE ${m.where}`,
  );
}

/**
 * Fill the key caches with every name and address the sources hold that
 * they lack. Run by `connect`, and before publishing, so the published file
 * needs no regexes to read `entity_mentions`.
 */
export function refreshEntityKeysSql(): string {
  const [first, ...rest] = MENTION_SOURCES.map((m) =>
    select({ name: m.name }, sql`FROM ${m.from} WHERE ${m.where}`),
  );
  const names = cte('names', union(first!, ...rest));
  const nk = aliased(derivedNameKeys, 'nk');
  const newNames = withCtes(
    [strParcels, names],
    select(
      { name: names.name, nameKey: nameKeySql(names.name) },
      sql`FROM ${names} WHERE ${names.name} NOT IN (SELECT ${nk.name} FROM ${nk})`,
    ),
  );

  const [firstAddress, ...restAddresses] = MENTION_SOURCES.map((m) =>
    select(
      {
        line: sql`coalesce(${m.line}, '')`,
        zip: sql`coalesce(${m.zip}, '')`,
        pmb: sql`coalesce(${m.pmb}, '')`,
      },
      sql`FROM ${m.from} WHERE ${m.where}`,
    ),
  );
  const a = cte('addresses', union(firstAddress!, ...restAddresses));
  const ak = aliased(derivedAddressKeys, 'ak');
  const newAddresses = withCtes(
    [strParcels, a],
    select(
      {
        ...columnsOf(a),
        addressKey: addressKeySql(sql`nullif(${a.line}, '')`, sql`nullif(${a.zip}, '')`, sql`nullif(${a.pmb}, '')`),
      },
      sql`FROM ${a} WHERE NOT EXISTS (
        SELECT 1 FROM ${ak} WHERE ${ak.line} = ${a.line} AND ${ak.zip} = ${a.zip} AND ${ak.pmb} = ${a.pmb}
      )`,
    ),
  );

  const column = (c: { name: string }) => sql.identifier(c.name);
  const { name, nameKey } = derivedNameKeys;
  const { line, zip, pmb, addressKey } = derivedAddressKeys;
  return [
    sql`INSERT INTO ${derivedNameKeys} (${column(name)}, ${column(nameKey)}) ${renderQuery(newNames)}`,
    sql`INSERT INTO ${derivedAddressKeys} (${column(line)}, ${column(zip)}, ${column(pmb)}, ${column(addressKey)})
      ${renderQuery(newAddresses)}`,
  ]
    .map((statement) => `${sqlText(statement)};`)
    .join('\n');
}

/**
 * One row per mention: an entity's appearance in a source, under a role. The
 * record_key identifies the record within its source.
 */
export const entityMentions = defineView(
  'entity_mentions',
  mentionColumns,
  () => {
    const l = aliased(listingsActiveWithRegistration, 'l');
    const hostCouncils = cte(
      'host_councils',
      select(
        { hostId: l.hostId, communityCouncil: sql`min(${l.registrationCommunityCouncil})` },
        sql`FROM ${l} WHERE ${l.hostId} IS NOT NULL GROUP BY ${l.hostId}`,
      ),
    );
    const h = aliased(hosts, 'h');
    // A host account is its own evidence: Airbnb shows only a first name.
    const hostMentions = select(
      {
        source: sql`'hosts'`,
        recordKey: sql`${h.hostId}::VARCHAR`,
        role: sql`'host'`,
        name: h.name,
        address: NULL,
        city: NULL,
        state: NULL,
        nameKey: hostNameKey(h.hostId),
        addressKey: sql`''`,
        strActive: sql`${h.isActive} AND ${hostCouncils.hostId} IS NOT NULL`,
        communityCouncil: hostCouncils.communityCouncil,
        parcelId: NULL,
      },
      sql`FROM ${h} LEFT JOIN ${hostCouncils} ON ${hostCouncils.hostId} = ${h.hostId} WHERE ${h.validTo} IS NULL`,
    );
    const [first, ...rest] = MENTION_SOURCES.map(mentionsOf);
    const m = cte('raw', unionAll(first!, ...rest, hostMentions));
    return withCtes(
      [strParcels, hostCouncils, m],
      select(
        columnsOf(m),
        // A trade name that is the licensee's own name adds nothing.
        sql`FROM ${m} WHERE ${m.nameKey} IS NOT NULL
          QUALIFY NOT (${m.role} = 'trade_name' AND bool_or(${m.role} = 'licensee') OVER (
            PARTITION BY ${m.source}, ${m.recordKey}, ${m.nameKey}
          ))`,
      ),
    );
  },
  {
    comment:
      'One row per appearance of a person or organization in a source (owner of record, registrant, licensee, Airbnb host, state business licensee or trade name), with its evidence key (name_key, address_key).',
  },
);

/** The evidence key of a host account. */
function hostNameKey(hostId: SQLWrapper): SQL {
  return sql`('AIRBNB HOST ' || ${hostId}::VARCHAR)`;
}

const decisionColumns = {
  seq: integer('seq'),
  decidedOn: day('decided_on'),
  decidedBy: varchar('decided_by'),
  nameKey: varchar('name_key'),
  addressKey: varchar('address_key'),
  verdict: varchar('verdict'),
  entityId: varchar('entity_id'),
  exampleName: varchar('example_name'),
  exampleAddress: varchar('example_address'),
  note: varchar('note'),
};

/** The decisions that hold: the latest for each (name_key, address_key, entity_id). */
export const entityDecisions = defineView('entity_decisions', decisionColumns, () => {
  const d = aliased(curatedEntityDecisions, 'd');
  return select(
    columnsOf(d),
    sql`FROM ${d} QUALIFY row_number() OVER (
      PARTITION BY ${d.nameKey}, ${d.addressKey}, ${d.entityId} ORDER BY ${d.seq} DESC
    ) = 1`,
  );
});

/**
 * Every mention with the entities its key is linked to. status: 'linked' to
 * entity_ids, one entity or the several a name lists; 'conflict' when the
 * decisions disagree, with the entities they name in conflict_entity_ids;
 * 'not_an_entity' when linked to NOT_AN_ENTITY_ID; 'unlinked' when no
 * decision covers its key.
 *
 * A decision about a name at one address is more specific than one about the
 * name at any address (address_key ''), and the most specific level with a
 * decision for an entity decides for that entity; an 'is_not' there cancels
 * an 'is' or 'includes' at the other. Among the entities linked, only those at
 * the most specific level count. The key is linked when they are one 'is', or
 * any number of 'includes' (a name listing several entities); anything else
 * is a conflict.
 */
export const entityMentionsResolved = defineView(
  'entity_mentions_resolved',
  {
    ...mentionColumns,
    entityIds: varcharList('entity_ids'),
    conflictEntityIds: varcharList('conflict_entity_ids'),
    linkedBy: varchar('linked_by'),
    status: varchar('status'),
  },
  () => {
    const m = cte('m', select(columnsOf(entityMentions), sql`FROM ${entityMentions}`));
    const k = cte('keys', selectDistinct({ nameKey: m.nameKey, addressKey: m.addressKey }, sql`FROM ${m}`));
    const d = aliased(entityDecisions, 'd');
    const c = cte(
      'candidates',
      select(
        {
          nameKey: k.nameKey,
          addressKey: k.addressKey,
          entityId: d.entityId,
          verdict: d.verdict,
          seq: d.seq,
          specificity: sql`CASE WHEN ${d.addressKey} = ${k.addressKey} THEN 2 ELSE 1 END`,
        },
        sql`FROM ${k} JOIN ${d}
          ON ${d.nameKey} = ${k.nameKey} AND (${d.addressKey} = ${k.addressKey} OR ${d.addressKey} = '')`,
      ),
    );
    const perEntity = cte(
      'per_entity',
      select(
        columnsOf(c),
        sql`FROM ${c} QUALIFY row_number() OVER (
          PARTITION BY ${c.nameKey}, ${c.addressKey}, ${c.entityId} ORDER BY ${c.specificity} DESC, ${c.seq} DESC
        ) = 1`,
      ),
    );
    const linked = cte(
      'linked',
      select(
        columnsOf(perEntity),
        sql`FROM ${perEntity} WHERE ${perEntity.verdict} IN ('is', 'includes')
          QUALIFY ${perEntity.specificity} = max(${perEntity.specificity}) OVER (
            PARTITION BY ${perEntity.nameKey}, ${perEntity.addressKey}
          )`,
      ),
    );
    const l = cte(
      'links',
      select(
        {
          nameKey: linked.nameKey,
          addressKey: linked.addressKey,
          entityIds: sql`list(${linked.entityId} ORDER BY ${linked.entityId})`,
          status: sql`CASE
            WHEN count(*) FILTER (${linked.verdict} = 'is') = 1 AND count(*) = 1 THEN
              CASE WHEN min(${linked.entityId}) = ${NOT_AN_ENTITY_ID} THEN 'not_an_entity' ELSE 'linked' END
            WHEN count(*) FILTER (${linked.verdict} = 'is') = 0 THEN 'linked'
            ELSE 'conflict'
          END`,
          linkedBy: sql`CASE max(${linked.specificity}) WHEN 2 THEN 'name_and_address' ELSE 'name' END`,
        },
        sql`FROM ${linked} GROUP BY ${linked.nameKey}, ${linked.addressKey}`,
      ),
    );
    return withCtes(
      [m, k, c, perEntity, linked, l],
      select(
        {
          ...columnsOf(m),
          entityIds: sql`CASE WHEN ${l.status} = 'linked' THEN ${l.entityIds} END`,
          conflictEntityIds: sql`CASE WHEN ${l.status} = 'conflict' THEN ${l.entityIds} END`,
          linkedBy: l.linkedBy,
          status: sql`coalesce(${l.status}, 'unlinked')`,
        },
        sql`FROM ${m} LEFT JOIN ${l} ON ${l.nameKey} = ${m.nameKey} AND ${l.addressKey} = ${m.addressKey}`,
      ),
    );
  },
  {
    comment:
      'entity_mentions with the entities the decisions in curated_entity_decisions link its evidence key to (entity_ids), and status: linked, conflict, not_an_entity or unlinked.',
  },
);

/**
 * One row per linked mention and entity: a mention of 'SMITH JOHN & JANE'
 * linked to both is two rows. entities_named is how many entities the
 * mention names.
 */
export const entityMentionLinks = defineView(
  'entity_mention_links',
  {
    ...mentionColumns,
    linkedBy: varchar('linked_by'),
    entityId: varchar('entity_id'),
    entitiesNamed: integer('entities_named'),
  },
  () => {
    const m = aliased(entityMentionsResolved, 'm');
    return select(
      {
        ...omit(columnsOf(m), 'entityIds', 'conflictEntityIds', 'status'),
        entityId: unnest(m.entityIds),
        entitiesNamed: sql`len(${m.entityIds})::INTEGER`,
      },
      sql`FROM ${m} WHERE ${m.status} = 'linked'`,
    );
  },
  { comment: 'One row per linked mention and entity: a name listing two people, linked to both, is two rows.' },
);

// --------------------------------------------------------------------------
// Voters' evidence keys

/** A voter name part's words, for matching against an entity's name: upper case, without apostrophes, split at anything else. */
function nameWordsSql(name: SQLWrapper): SQL {
  const words = replaceAll(sql`upper(coalesce(${name}, ''))`, [
    ["['’]", ''],
    ['[^A-Z0-9]+', ' '],
  ]);
  return sql`string_split(trim(${words}), ' ')`;
}

type VoterName = With<'firstName' | 'middleName' | 'lastName' | 'suffixName'>;
type VoterAddress = With<'residenceAddress' | 'residenceZip' | 'mailingAddress1' | 'mailingZip'>;

function voterNameSql(v: VoterName): SQL {
  return sql`concat_ws(' ', ${v.firstName}, ${v.middleName}, ${v.lastName}, ${v.suffixName})`;
}

/** A voter's residence street line, with the list's 'LP' and 'WY' spelled as owners and parcels spell them. */
function residenceSql(v: VoterAddress): SQL {
  return replaceAll(sql`upper(${v.residenceAddress})`, [
    [String.raw`\bLP\b`, 'LOOP'],
    [String.raw`\bWY\b`, 'WAY'],
  ]);
}

/** Whether the voter's residence is confidential. */
function residenceIsPrivate(v: VoterAddress): SQL {
  return sql`upper(${v.residenceAddress}) = 'PRIVATE'`;
}

/** The residence, or the mailing address where the residence is confidential ('PRIVATE'). */
function voterAddressKeySql(v: VoterAddress): SQL {
  return sql`CASE WHEN ${residenceIsPrivate(v)} OR nullif(trim(${v.residenceAddress}), '') IS NULL
    THEN ${addressKeySql(v.mailingAddress1, v.mailingZip)}
    ELSE ${addressKeySql(residenceSql(v), v.residenceZip)} END`;
}

function voterMailingAddressSql(
  v: With<
    | 'mailingAddress1'
    | 'mailingAddress2'
    | 'mailingAddress3'
    | 'mailingCity'
    | 'mailingState'
    | 'mailingZip'
    | 'mailingCountry'
  >,
): SQL {
  return sql`concat_ws(', ', ${v.mailingAddress1}, ${v.mailingAddress2}, ${v.mailingAddress3}, ${v.mailingCity},
    concat_ws(' ', ${v.mailingState}, ${v.mailingZip}), ${v.mailingCountry})`;
}

/**
 * Voters whose surname's first word is one of the words in `words` (a query
 * of one column), with their evidence keys. Computing keys for every
 * voter takes a second or two; this computes them for the voters a set of
 * decisions could name.
 */
function votersKeyed(words: SQL) {
  const v = aliased(stateVoters, 'v');
  return select(
    { ...columnsOf(v), nameKey: nameKeySql(voterNameSql(v)), addressKey: voterAddressKeySql(v) },
    sql`FROM ${v} WHERE ${nameWordsSql(v.lastName)}[1] IN (${words})`,
  );
}

/** `votersKeyed` as text, for a query built as a string. */
export function votersKeyedSql(words: string): string {
  return sqlText(renderQuery(votersKeyed(sql.raw(words))));
}

/** `nameKeySql` of a SQL expression as text, for a query built as a string. */
export function nameKeyText(name: string): string {
  return sqlText(nameKeySql(sql.raw(name)));
}

/** `addressKeySql` of SQL expressions as text, for a query built as a string. */
export function addressKeyText(line: string, zip: string): string {
  return sqlText(addressKeySql(sql.raw(line), sql.raw(zip)));
}

/** The distinct words of `keys`' name keys. */
function wordsOf(keys: With<'nameKey'>): SQL {
  return sql`SELECT DISTINCT unnest(string_split(${keys.nameKey}, ' ')) FROM ${keys}`;
}

/**
 * Decisions that match no mention and no voter: a typo, a key from before a
 * change to the normalization, or a record that left its source.
 */
export const entityDecisionsUnmatched = defineView('entity_decisions_unmatched', decisionColumns, () => {
  const d = aliased(entityDecisions, 'd');
  const m = aliased(entityMentions, 'm');
  const u = cte(
    'unmatched',
    select(
      columnsOf(d),
      sql`FROM ${d} WHERE NOT EXISTS (
        SELECT 1 FROM ${m}
        WHERE ${m.nameKey} = ${d.nameKey} AND (${d.addressKey} = '' OR ${m.addressKey} = ${d.addressKey})
      )`,
    ),
  );
  const voters = cte('voters', votersKeyed(wordsOf(u)));
  return withCtes(
    [u, voters],
    select(
      columnsOf(u),
      sql`FROM ${u} WHERE NOT EXISTS (
        SELECT 1 FROM ${voters} WHERE ${voters.nameKey} = ${u.nameKey} AND ${voters.addressKey} = ${u.addressKey}
      )`,
    ),
  );
});

// --------------------------------------------------------------------------
// Relations and groups

/** The relations that hold: the latest for each (entity, relation, other entity), if 'is'. */
export const entityRelations = defineView(
  'entity_relations',
  {
    entityId: varchar('entity_id'),
    relation: varchar('relation'),
    otherEntityId: varchar('other_entity_id'),
    decidedOn: day('decided_on'),
    decidedBy: varchar('decided_by'),
    note: varchar('note'),
  },
  () => {
    const r = aliased(curatedEntityRelations, 'r');
    return select(
      omit(columnsOf(r), 'seq', 'verdict'),
      sql`FROM ${r} QUALIFY row_number() OVER (
        PARTITION BY ${r.entityId}, ${r.relation}, ${r.otherEntityId} ORDER BY ${r.seq} DESC
      ) = 1 AND ${r.verdict} = 'is'`,
    );
  },
);

/**
 * Entities joined by member_of or trustee_of, transitively: a person, their
 * LLC and their trust form one group. group_id is the smallest entity_id in
 * it. An entity with no such relation is a group of one. The other relations
 * do not join groups: a manager's clients are not one owner, and neither are
 * all who share an address.
 */
export const entityGroups = defineView(
  'entity_groups',
  {
    entityId: varchar('entity_id'),
    groupId: varchar('group_id'),
  },
  () => {
    const r = aliased(entityRelations, 'r');
    const joining = sql`FROM ${r} WHERE ${r.relation} IN ('member_of', 'trustee_of')`;
    const edges = cte(
      'edges',
      union(
        select({ a: r.entityId, b: r.otherEntityId }, joining),
        select({ a: r.otherEntityId, b: r.entityId }, joining),
      ),
    );
    const c = aliased(curatedEntities, 'c');
    const reach = recursiveCte(
      'reach',
      select({ entityId: c.entityId, reached: c.entityId }, sql`FROM ${c}`),
      union,
      (self) =>
        select(
          { entityId: self.entityId, reached: edges.b },
          sql`FROM ${self} JOIN ${edges} ON ${edges.a} = ${self.reached}`,
        ),
    );
    return withCtes(
      [edges, reach],
      select(
        { entityId: reach.entityId, groupId: sql`min(${reach.reached})` },
        sql`FROM ${reach} GROUP BY ${reach.entityId}`,
      ),
    );
  },
);

// --------------------------------------------------------------------------
// The people behind the companies that own parcels

/** Registrations of a name alone. They have no members or officers, and can repeat a company's name. */
const NAME_REGISTRATIONS = [
  'Business Name Registration',
  'Name Reservation',
  'Foreign Corporate Name Registration',
] as const;

/** Titles of people hired to file for or represent a company, not to own or run it, and of its foreign affiliates. */
const FILING_TITLES = ['Registered Agent', 'Organizer', 'Incorporator', 'Alien Affiliate'] as const;

/** How many parent companies deep to look for people. */
const MAX_PARENTS = 6;

const literals = (values: readonly string[]): SQL =>
  sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  );

/**
 * The company each filed name belongs to. Alaska requires distinguishable
 * company names, so a name one company has is that company; a key several
 * share is left out.
 */
export const stateEntityNames = defineView(
  'state_entity_names',
  { nameKey: varchar('name_key'), entityNumber: varchar('entity_number') },
  () => {
    const se = aliased(stateEntities, 'se');
    const filed = cte(
      'filed',
      select(
        { entityNumber: se.entityNumber, nameKey: nameKeySql(se.legalName) },
        sql`FROM ${se} WHERE ${se.entityType} NOT IN (${literals(NAME_REGISTRATIONS)})`,
      ),
    );
    return withCtes(
      [filed],
      select(
        { nameKey: filed.nameKey, entityNumber: sql`any_value(${filed.entityNumber})` },
        sql`FROM ${filed} WHERE ${filed.nameKey} IS NOT NULL GROUP BY ${filed.nameKey} HAVING count(*) = 1`,
      ),
    );
  },
  { comment: "The State's company filing with each legal name (by entity_name_key), for names only one company has." },
);

/** The State's filing of each company entity: the one with its name, or with a name a decision says is its. */
export const entityFilings = defineView(
  'entity_filings',
  { entityId: varchar('entity_id'), entityNumber: varchar('entity_number') },
  () => {
    const c = aliased(curatedEntities, 'c');
    const d = aliased(entityDecisions, 'd');
    const names = cte(
      'names',
      union(
        select({ entityId: c.entityId, nameKey: nameKeySql(c.name) }, sql`FROM ${c} WHERE ${c.kind} = 'company'`),
        select(
          { entityId: d.entityId, nameKey: d.nameKey },
          sql`FROM ${d} JOIN ${c} ON ${c.entityId} = ${d.entityId} WHERE ${c.kind} = 'company' AND ${d.verdict} = 'is'`,
        ),
      ),
    );
    const n = aliased(stateEntityNames, 'n');
    return withCtes(
      [names],
      selectDistinct(
        { entityId: names.entityId, entityNumber: n.entityNumber },
        sql`FROM ${names} JOIN ${n} ON ${n.nameKey} = ${names.nameKey}`,
      ),
    );
  },
  { comment: "The State's filings (state_entities) of each company in entities, matched by name." },
);

/**
 * One row per parcel owned by a company and official of that company in the
 * State's filings, following officials that are themselves companies up to
 * their own officials. A company or trust at the end of a chain, whose
 * officials the filings do not give, is a row with filed_as_person false.
 *
 * It needs no decision: a parcel's owner is a filed company when exactly one
 * has its name, since Alaska requires distinguishable names. The officials are
 * names in a filing, not entities: one person can be spelled two ways.
 */
export const parcelOwnerOfficials = defineView(
  'parcel_owner_officials',
  {
    parcelId: varchar('parcel_id'),
    ownerName: varchar('owner_name'),
    entityNumber: varchar('entity_number'),
    companyName: varchar('company_name'),
    officialName: varchar('official_name'),
    filedAsPerson: boolean('filed_as_person'),
    titles: varcharList('titles'),
    through: varcharList('through'),
  },
  () => {
    const se = aliased(stateEntities, 'se');
    const filed = cte(
      'filed',
      select(
        { entityNumber: se.entityNumber, legalName: se.legalName },
        sql`FROM ${se}`,
      ),
    );
    const named = cte('named', select(columnsOf(stateEntityNames), sql`FROM ${stateEntityNames}`));
    const o = aliased(stateEntityOfficials, 'o');
    const officials = cte(
      'officials',
      select(
        {
          companyNumber: o.parentEntityNumber,
          name: sql`trim(concat_ws(' ', ${o.officialFirstName}, ${o.officialLastOrEntityName}))`,
          filedAsPerson: sql`${o.officialFirstName} IS NOT NULL`,
          ownNumber: sql`max(${o.officialEntityNumber})`,
          titles: sql`list(DISTINCT ${o.officialTitle} ORDER BY ${o.officialTitle})`,
        },
        sql`FROM ${o}
          WHERE ${o.officialTitle} NOT IN (${literals(FILING_TITLES)}) AND ${o.officialLastOrEntityName} IS NOT NULL
          GROUP BY 1, 2, 3`,
      ),
    );
    const companyOfficials = cte(
      'company_officials',
      select(
        { name: officials.name, ownNumber: officials.ownNumber, nameKey: nameKeySql(officials.name) },
        sql`FROM ${officials} WHERE NOT ${officials.filedAsPerson} GROUP BY ALL`,
      ),
    );
    const parents = cte(
      'parents',
      select(
        {
          companyNumber: officials.companyNumber,
          name: officials.name,
          // Only a company the filings give officials for can be followed.
          parentNumber: sql`coalesce(${companyOfficials.ownNumber}, ${named.entityNumber})`,
        },
        sql`FROM ${officials}
          JOIN ${companyOfficials} ON ${companyOfficials.name} = ${officials.name}
            AND ${companyOfficials.ownNumber} IS NOT DISTINCT FROM ${officials.ownNumber}
          LEFT JOIN ${named} ON ${named.nameKey} = ${companyOfficials.nameKey}
          WHERE NOT ${officials.filedAsPerson}
            AND coalesce(${companyOfficials.ownNumber}, ${named.entityNumber}) IN (
              SELECT ${officials.companyNumber} FROM ${officials})`,
      ),
    );
    const m = aliased(entityMentions, 'm');
    const owners = cte(
      'owners',
      select(
        { parcelId: m.recordKey, ownerName: m.name, entityNumber: named.entityNumber },
        sql`FROM ${m} JOIN ${named} ON ${named.nameKey} = ${m.nameKey} WHERE ${m.source} = 'property_parcels'`,
      ),
    );
    const reach = recursiveCte(
      'reach',
      selectDistinct(
        {
          entityNumber: owners.entityNumber,
          companyNumber: owners.entityNumber,
          numbers: sql`[${owners.entityNumber}]`,
          through: sql`[]::VARCHAR[]`,
        },
        sql`FROM ${owners}`,
      ),
      unionAll,
      (self) =>
        select(
          {
            entityNumber: self.entityNumber,
            companyNumber: parents.parentNumber,
            numbers: sql`list_append(${self.numbers}, ${parents.parentNumber})`,
            through: sql`list_append(${self.through}, ${parents.name})`,
          },
          sql`FROM ${self} JOIN ${parents} ON ${parents.companyNumber} = ${self.companyNumber}
            WHERE NOT list_contains(${self.numbers}, ${parents.parentNumber}) AND len(${self.through}) < ${sql.raw(String(MAX_PARENTS))}`,
        ),
    );
    const found = cte(
      'found',
      select(
        {
          entityNumber: reach.entityNumber,
          name: officials.name,
          filedAsPerson: officials.filedAsPerson,
          titles: officials.titles,
          through: reach.through,
        },
        sql`FROM ${reach} JOIN ${officials} ON ${officials.companyNumber} = ${reach.companyNumber}
          WHERE ${officials.filedAsPerson} OR NOT EXISTS (
            SELECT 1 FROM ${parents}
            WHERE ${parents.companyNumber} = ${officials.companyNumber} AND ${parents.name} = ${officials.name})
          QUALIFY row_number() OVER (
            PARTITION BY ${reach.entityNumber}, upper(${officials.name})
            ORDER BY len(${reach.through}), ${reach.through}, ${officials.name}) = 1`,
      ),
    );
    return withCtes(
      [filed, named, officials, companyOfficials, parents, owners, reach, found],
      select(
        {
          parcelId: owners.parcelId,
          ownerName: owners.ownerName,
          entityNumber: owners.entityNumber,
          companyName: filed.legalName,
          officialName: found.name,
          filedAsPerson: found.filedAsPerson,
          titles: found.titles,
          through: found.through,
        },
        sql`FROM ${owners} JOIN ${filed} ON ${filed.entityNumber} = ${owners.entityNumber}
          JOIN ${found} ON ${found.entityNumber} = ${owners.entityNumber}`,
      ),
    );
  },
  {
    comment:
      "One row per parcel owned by a company and member, manager, officer or partner of it in the State's filings, following parent companies to the people behind them.",
    columnComments: {
      filedAsPerson: 'Whether the filing gives a first name. Where false, the official is mostly a company or trust whose own officials the filings do not give, but some filers put a person’s whole name in one field.',
      titles: 'The titles held at the owner, or at the last company in through.',
      through: 'The parent companies between the owner and the official, nearest the owner first; empty for an official of the owner itself.',
    },
  },
);

// --------------------------------------------------------------------------
// What entities hold

/** A CTE of all of entity_mention_links, so a view reads it once: each read of a view binds all the views under it. */
const allMentionLinks = (name: string) =>
  cte(name, select(columnsOf(entityMentionLinks), sql`FROM ${entityMentionLinks}`));

/**
 * CTEs ending in `listing_links`: one row per active listing, role ('host' or
 * 'owner') and linked entity, from the CTE `links` of entity_mention_links
 * rows. Built from that CTE, not from listings_active_with_entities, so a view
 * reads entity_mention_links once.
 */
function listingLinksCtes(links: ReturnType<typeof allMentionLinks>) {
  const l = aliased(listingsActiveWithRegistration, 'l');
  const activeListings = cte(
    'active_listings',
    select(
      { listingId: l.listingId, hostId: l.hostId, registrationParcelId: l.registrationParcelId },
      sql`FROM ${l}`,
    ),
  );
  const listingLinks = cte(
    'listing_links',
    unionAll(
      select(
        { listingId: activeListings.listingId, role: sql`'host'`, entityId: links.entityId },
        sql`FROM ${activeListings} JOIN ${links}
          ON ${links.source} = 'hosts' AND ${links.recordKey} = ${activeListings.hostId}::VARCHAR`,
      ),
      select(
        { listingId: activeListings.listingId, role: sql`'owner'`, entityId: links.entityId },
        sql`FROM ${activeListings} JOIN ${links}
          ON ${links.source} = 'property_parcels' AND ${links.recordKey} = ${activeListings.registrationParcelId}`,
      ),
    ),
  );
  return { activeListings, listingLinks };
}

/**
 * Each active listing with the entities behind it: its host's, and through
 * the registration it shows, its registrant's and its parcel's owners'. Each
 * is a list, empty where the mention is not linked: a parcel owned by a
 * couple has two owner entities.
 */
export const listingsActiveWithEntities = defineView(
  'listings_active_with_entities',
  {
    listingId: id('listing_id'),
    name: varchar('name'),
    listingType: varchar('listing_type'),
    hostId: id('host_id'),
    registrationId: varchar('registration_id'),
    parcelId: varchar('parcel_id'),
    communityCouncil: varchar('community_council'),
    hostEntityIds: varcharList('host_entity_ids'),
    registrantEntityIds: varcharList('registrant_entity_ids'),
    ownerEntityIds: varcharList('owner_entity_ids'),
  },
  () => {
    const m = aliased(entityMentionsResolved, 'm');
    const ids = cte(
      'ids',
      select(
        { source: m.source, recordKey: m.recordKey, entityIds: m.entityIds },
        sql`FROM ${m}
          WHERE ${m.source} IN ('hosts', 'registrations', 'property_parcels') AND ${m.status} = 'linked'`,
      ),
    );
    const l = aliased(listingsActiveWithRegistration, 'l');
    const h = aliased(ids, 'h');
    const r = aliased(ids, 'r');
    const o = aliased(ids, 'o');
    return withCtes(
      [ids],
      select(
        {
          listingId: l.listingId,
          name: l.name,
          listingType: l.listingType,
          hostId: l.hostId,
          registrationId: l.registrationId,
          parcelId: l.registrationParcelId,
          communityCouncil: l.registrationCommunityCouncil,
          hostEntityIds: sql`coalesce(${h.entityIds}, [])`,
          registrantEntityIds: sql`coalesce(${r.entityIds}, [])`,
          ownerEntityIds: sql`coalesce(${o.entityIds}, [])`,
        },
        sql`FROM ${l}
          LEFT JOIN ${h} ON ${h.source} = 'hosts' AND ${h.recordKey} = ${l.hostId}::VARCHAR
          LEFT JOIN ${r} ON ${r.source} = 'registrations' AND ${r.recordKey} = ${l.registrationId}
          LEFT JOIN ${o} ON ${o.source} = 'property_parcels' AND ${o.recordKey} = ${l.registrationParcelId}`,
      ),
    );
  },
  {
    comment:
      "Active listings with the entities of their host, of the registrant of the registration they show, and of the owners of record of that registration's parcel, as lists, empty where a mention is not linked.",
  },
);

/** The distinct mailing cities and states of a group of mentions. */
function mailingPlacesSql(m: With<'city' | 'state'>): SQL {
  const place = placeSql(m.city, m.state);
  return sql`list(DISTINCT ${place} ORDER BY ${place}) FILTER (WHERE ${m.state} IS NOT NULL)`;
}

function mailOutsideAlaskaSql(m: With<'state'>): SQL {
  return sql`bool_or(${m.state} IS NOT NULL AND upper(${m.state}) <> 'AK')`;
}

/** What a group of parcels `p` adds up to; `strActive` is whether the parcel has an active registration. */
function parcelTotals(
  p: With<'totalLivingUnits' | 'landUse' | 'parcelAddress' | 'exemptionTypesAll'>,
  strActive: SQLWrapper,
) {
  return {
    parcels: sql`count(*)::INTEGER`,
    livingUnits: sql`sum(coalesce(${livingUnits(p)}, 0))::INTEGER`,
    strParcels: sql`count(*) FILTER (WHERE ${strActive})::INTEGER`,
    homeownerExemptionAddresses: sql`list(${p.parcelAddress} ORDER BY ${p.parcelAddress})
      FILTER (WHERE ${p.exemptionTypesAll} ILIKE '%PRIMARY RES%')`,
  };
}

/**
 * One row per entity, with what the sources say it holds, and its group
 * (entity_groups). Counts, not labels:
 * owner_entities_hosted_for is how many other owner entities' listings the
 * entity hosts, and where a host becomes a manager is drawn downstream.
 */
export const entities = defineView(
  'entities',
  {
    entityId: varchar('entity_id'),
    groupId: varchar('group_id'),
    kind: varchar('kind'),
    name: varchar('name'),
    note: varchar('note'),
    mentions: integer('mentions'),
    roles: varcharList('roles'),
    nameKeys: integer('name_keys'),
    addressKeys: integer('address_keys'),
    exampleNames: varcharList('example_names'),
    mailingPlaces: varcharList('mailing_places'),
    mailOutsideAlaska: boolean('mail_outside_alaska'),
    parcels: integer('parcels'),
    livingUnits: integer('living_units'),
    strParcels: integer('str_parcels'),
    homeownerExemptionAddresses: varcharList('homeowner_exemption_addresses'),
    listingsOfOwnedParcels: integer('listings_of_owned_parcels'),
    listingsHosted: integer('listings_hosted'),
    ownerEntitiesHostedFor: integer('owner_entities_hosted_for'),
    registrationsActive: integer('registrations_active'),
    stateBusinessLicenses: integer('state_business_licenses'),
  },
  () => {
    const m = allMentionLinks('m');
    const mentions = cte(
      'mentions',
      select(
        {
          entityId: m.entityId,
          mentions: sql`count(*)::INTEGER`,
          roles: sql`list(DISTINCT ${m.role} ORDER BY ${m.role})`,
          nameKeys: sql`count(DISTINCT ${m.nameKey})::INTEGER`,
          addressKeys: sql`count(DISTINCT ${m.addressKey}) FILTER (WHERE ${m.addressKey} <> '')::INTEGER`,
          exampleNames: sql`list(DISTINCT ${m.name} ORDER BY ${m.name})[1:5]`,
          mailingPlaces: mailingPlacesSql(m),
          mailOutsideAlaska: mailOutsideAlaskaSql(m),
          stateBusinessLicenses: sql`count(*) FILTER (
            WHERE ${m.source} = 'state_business_licenses' AND ${m.role} = 'licensee'
          )::INTEGER`,
        },
        sql`FROM ${m} GROUP BY ${m.entityId}`,
      ),
    );
    const p = aliased(propertyParcels, 'p');
    const owned = cte(
      'owned',
      select(
        { entityId: m.entityId, ...parcelTotals(p, m.strActive) },
        sql`FROM ${m} JOIN ${p} ON ${p.parcelId} = ${m.recordKey}
          WHERE ${m.source} = 'property_parcels' GROUP BY ${m.entityId}`,
      ),
    );
    const { activeListings, listingLinks } = listingLinksCtes(m);
    const h = aliased(listingLinks, 'h');
    const o = aliased(listingLinks, 'o');
    const hosted = cte(
      'hosted',
      select(
        {
          entityId: h.entityId,
          listingsHosted: sql`count(DISTINCT ${h.listingId})::INTEGER`,
          ownerEntitiesHostedFor: sql`count(DISTINCT ${o.entityId})
            FILTER (WHERE ${o.entityId} <> ${h.entityId})::INTEGER`,
        },
        sql`FROM ${h} LEFT JOIN ${o} ON ${o.listingId} = ${h.listingId} AND ${o.role} = 'owner'
          WHERE ${h.role} = 'host' GROUP BY ${h.entityId}`,
      ),
    );
    const listed = cte(
      'listed',
      select(
        { entityId: o.entityId, listingsOfOwnedParcels: sql`count(DISTINCT ${o.listingId})::INTEGER` },
        sql`FROM ${o} WHERE ${o.role} = 'owner' GROUP BY ${o.entityId}`,
      ),
    );
    const registered = cte(
      'registered',
      select(
        { entityId: m.entityId, registrationsActive: sql`count(*)::INTEGER` },
        sql`FROM ${m} WHERE ${m.source} = 'registrations' AND ${m.strActive} GROUP BY ${m.entityId}`,
      ),
    );
    const c = aliased(curatedEntities, 'c');
    const g = aliased(entityGroups, 'g');
    const orZero = (count: SQLWrapper) => sql`coalesce(${count}, 0)`;
    return withCtes(
      [m, mentions, owned, activeListings, listingLinks, hosted, listed, registered],
      select(
        {
          entityId: c.entityId,
          groupId: g.groupId,
          kind: c.kind,
          name: c.name,
          note: c.note,
          mentions: orZero(mentions.mentions),
          roles: mentions.roles,
          nameKeys: orZero(mentions.nameKeys),
          addressKeys: orZero(mentions.addressKeys),
          exampleNames: mentions.exampleNames,
          mailingPlaces: mentions.mailingPlaces,
          mailOutsideAlaska: sql`coalesce(${mentions.mailOutsideAlaska}, false)`,
          parcels: orZero(owned.parcels),
          livingUnits: orZero(owned.livingUnits),
          strParcels: orZero(owned.strParcels),
          homeownerExemptionAddresses: owned.homeownerExemptionAddresses,
          listingsOfOwnedParcels: orZero(listed.listingsOfOwnedParcels),
          listingsHosted: orZero(hosted.listingsHosted),
          ownerEntitiesHostedFor: orZero(hosted.ownerEntitiesHostedFor),
          registrationsActive: orZero(registered.registrationsActive),
          stateBusinessLicenses: orZero(mentions.stateBusinessLicenses),
        },
        sql`FROM ${c}
          LEFT JOIN ${g} ON ${g.entityId} = ${c.entityId}
          LEFT JOIN ${mentions} ON ${mentions.entityId} = ${c.entityId}
          LEFT JOIN ${owned} ON ${owned.entityId} = ${c.entityId}
          LEFT JOIN ${hosted} ON ${hosted.entityId} = ${c.entityId}
          LEFT JOIN ${listed} ON ${listed.entityId} = ${c.entityId}
          LEFT JOIN ${registered} ON ${registered.entityId} = ${c.entityId}
          WHERE ${c.entityId} <> ${NOT_AN_ENTITY_ID}`,
      ),
    );
  },
  {
    comment:
      'One row per entity in curated_entities, with what its linked mentions hold: parcels, living units, homeowner-exempt addresses, listings hosted, owner entities hosted for, registrations, mailing places.',
  },
);

/**
 * One row per entity group (entity_groups): what its entities hold together,
 * each parcel and listing counted once however many of them it names. The
 * answer to "how much does this owner hold" when the owner holds through
 * companies and trusts.
 */
export const entityGroupHoldings = defineView(
  'entity_group_holdings',
  {
    groupId: varchar('group_id'),
    entities: integer('entities'),
    entityNames: varcharList('entity_names'),
    kinds: varcharList('kinds'),
    parcels: integer('parcels'),
    livingUnits: integer('living_units'),
    strParcels: integer('str_parcels'),
    listingsOfOwnedParcels: integer('listings_of_owned_parcels'),
    listingsHosted: integer('listings_hosted'),
    homeownerExemptionAddresses: varcharList('homeowner_exemption_addresses'),
    mailingPlaces: varcharList('mailing_places'),
    mailOutsideAlaska: boolean('mail_outside_alaska'),
  },
  () => {
    const m = allMentionLinks('m');
    const g = cte('groups', select(columnsOf(entityGroups), sql`FROM ${entityGroups}`));
    const mentionsInGroups = sql`FROM ${m} JOIN ${g} ON ${g.entityId} = ${m.entityId}`;

    const c = aliased(curatedEntities, 'c');
    const members = cte(
      'members',
      select(
        { groupId: g.groupId, entityId: c.entityId, name: c.name, kind: c.kind },
        sql`FROM ${c} JOIN ${g} ON ${g.entityId} = ${c.entityId} WHERE ${c.entityId} <> ${NOT_AN_ENTITY_ID}`,
      ),
    );
    const memberLists = cte(
      'member_lists',
      select(
        {
          groupId: members.groupId,
          entities: sql`count(*)::INTEGER`,
          entityNames: sql`list(${members.name} ORDER BY ${members.entityId})`,
          kinds: sql`list(DISTINCT ${members.kind} ORDER BY ${members.kind})`,
        },
        sql`FROM ${members} GROUP BY ${members.groupId}`,
      ),
    );
    const mail = cte(
      'mail',
      select(
        { groupId: g.groupId, mailingPlaces: mailingPlacesSql(m), mailOutsideAlaska: mailOutsideAlaskaSql(m) },
        sql`${mentionsInGroups} GROUP BY ${g.groupId}`,
      ),
    );
    const owned = cte(
      'owned',
      selectDistinct(
        { groupId: g.groupId, parcelId: m.recordKey, strActive: m.strActive },
        sql`${mentionsInGroups} WHERE ${m.source} = 'property_parcels'`,
      ),
    );
    const p = aliased(propertyParcels, 'p');
    const parcels = cte(
      'parcels',
      select(
        { groupId: owned.groupId, ...parcelTotals(p, owned.strActive) },
        sql`FROM ${owned} JOIN ${p} ON ${p.parcelId} = ${owned.parcelId} GROUP BY ${owned.groupId}`,
      ),
    );
    const { activeListings, listingLinks } = listingLinksCtes(m);
    const listings = cte(
      'group_listings',
      select(
        {
          groupId: g.groupId,
          listingsOfOwnedParcels: sql`count(DISTINCT ${listingLinks.listingId})
            FILTER (WHERE ${listingLinks.role} = 'owner')::INTEGER`,
          listingsHosted: sql`count(DISTINCT ${listingLinks.listingId})
            FILTER (WHERE ${listingLinks.role} = 'host')::INTEGER`,
        },
        sql`FROM ${listingLinks} JOIN ${g} ON ${g.entityId} = ${listingLinks.entityId} GROUP BY ${g.groupId}`,
      ),
    );
    return withCtes(
      [m, g, members, memberLists, mail, owned, parcels, activeListings, listingLinks, listings],
      select(
        {
          ...columnsOf(memberLists),
          parcels: sql`coalesce(${parcels.parcels}, 0)`,
          livingUnits: sql`coalesce(${parcels.livingUnits}, 0)`,
          strParcels: sql`coalesce(${parcels.strParcels}, 0)`,
          listingsOfOwnedParcels: sql`coalesce(${listings.listingsOfOwnedParcels}, 0)`,
          listingsHosted: sql`coalesce(${listings.listingsHosted}, 0)`,
          homeownerExemptionAddresses: parcels.homeownerExemptionAddresses,
          mailingPlaces: mail.mailingPlaces,
          mailOutsideAlaska: sql`coalesce(${mail.mailOutsideAlaska}, false)`,
        },
        sql`FROM ${memberLists}
          LEFT JOIN ${parcels} ON ${parcels.groupId} = ${memberLists.groupId}
          LEFT JOIN ${listings} ON ${listings.groupId} = ${memberLists.groupId}
          LEFT JOIN ${mail} ON ${mail.groupId} = ${memberLists.groupId}`,
      ),
    );
  },
);

// --------------------------------------------------------------------------
// Proposals

/**
 * Address keys that look shared by unrelated entities, not yet decided: at
 * least MAIL_DROP_MIN_SURNAMES distinct first words among the owner names
 * there that name no company, trust or government. A proposal: a mailbox
 * store, an apartment building's office or a property manager.
 */
export const entityMailDropProposals = defineView(
  'entity_mail_drop_proposals',
  {
    addressKey: varchar('address_key'),
    surnames: integer('surnames'),
    mentions: integer('mentions'),
    exampleNames: varcharList('example_names'),
  },
  () => {
    const m = aliased(entityMentions, 'm');
    const surnames = sql`count(DISTINCT split_part(${m.nameKey}, ' ', 1))`;
    const organization = String.raw`\b(LLC|INC|CORP|CO|LP|LTD|TRUST|ASSOCIATION|ASSN|MUNICIPALITY|STATE|UNITED STATES)\b`;
    return select(
      {
        addressKey: m.addressKey,
        surnames: sql`${surnames}::INTEGER`,
        mentions: sql`count(*)::INTEGER`,
        exampleNames: sql`list(DISTINCT ${m.name} ORDER BY ${m.name})[1:8]`,
      },
      sql`FROM ${m}
        WHERE ${m.role} = 'owner' AND ${m.addressKey} <> ''
          AND NOT regexp_matches(${m.nameKey}, ${organization})
          AND ${notAMailDrop(m.addressKey)}
        GROUP BY ${m.addressKey}
        HAVING ${surnames} >= ${MAIL_DROP_MIN_SURNAMES}`,
    );
  },
);

function notAMailDrop(addressKey: SQLWrapper): SQL {
  return sql`${addressKey} NOT IN (SELECT ${curatedMailDrops.addressKey} FROM ${curatedMailDrops})`;
}

/** The query of entity_unlinked_keys, over entity_mentions_resolved or a CTE of it. */
function unlinkedKeys(
  m: With<
    'nameKey' | 'addressKey' | 'name' | 'address' | 'source' | 'role' | 'strActive' | 'communityCouncil' | 'status'
  >,
) {
  return select(
    {
      nameKey: m.nameKey,
      addressKey: m.addressKey,
      exampleName: sql`min(${m.name})`,
      exampleAddress: sql`min(${m.address})`,
      sources: sql`list(DISTINCT ${m.source} ORDER BY ${m.source})`,
      roles: sql`list(DISTINCT ${m.role} ORDER BY ${m.role})`,
      mentions: sql`count(*)::INTEGER`,
      strMentions: sql`count(*) FILTER (WHERE ${m.strActive})::INTEGER`,
      strCommunityCouncils: sql`list(DISTINCT ${m.communityCouncil} ORDER BY ${m.communityCouncil})
        FILTER (WHERE ${m.communityCouncil} IS NOT NULL AND ${m.strActive})`,
      significantWords: significantWordsSql(m.nameKey),
      priority: sql`count(*) FILTER (WHERE ${m.strActive}) * 1000 + count(*)`,
    },
    sql`FROM ${m} WHERE ${m.status} = 'unlinked' GROUP BY ${m.nameKey}, ${m.addressKey}`,
  );
}

/**
 * Unlinked evidence keys, one row each, with what they are tied to. priority
 * orders the review: keys behind active short-term rentals first.
 */
export const entityUnlinkedKeys = defineView(
  'entity_unlinked_keys',
  {
    nameKey: varchar('name_key'),
    addressKey: varchar('address_key'),
    exampleName: varchar('example_name'),
    exampleAddress: varchar('example_address'),
    sources: varcharList('sources'),
    roles: varcharList('roles'),
    mentions: integer('mentions'),
    strMentions: integer('str_mentions'),
    strCommunityCouncils: varcharList('str_community_councils'),
    significantWords: varchar('significant_words'),
    priority: id('priority'),
  },
  () => unlinkedKeys(aliased(entityMentionsResolved, 'm')),
);

/**
 * For each unlinked evidence key, the entities it might belong to, and why:
 *
 * same_name        a linked key with the same name at another address
 * same_address     a linked key at the same address (not a mail drop) with
 *                  another name; shares_word says whether the names share a
 *                  distinctive word
 * owner_of_hosted  for a host account: an entity that owns the parcel of one
 *                  of the host's active listings; shares_word says whether
 *                  the host's name is a word of the owner's
 * new              no linked candidate: make a new entity. related_keys lists
 *                  other unlinked keys with the same name or address, which
 *                  the new entity may cover too.
 *
 * A candidate a decision has rejected ('is_not') for the key is left out.
 */
export const entityLinkProposals = defineView(
  'entity_link_proposals',
  {
    nameKey: varchar('name_key'),
    addressKey: varchar('address_key'),
    exampleName: varchar('example_name'),
    exampleAddress: varchar('example_address'),
    sources: varcharList('sources'),
    roles: varcharList('roles'),
    mentions: integer('mentions'),
    strMentions: integer('str_mentions'),
    strCommunityCouncils: varcharList('str_community_councils'),
    priority: id('priority'),
    rule: varchar('rule'),
    entityId: varchar('entity_id'),
    entityName: varchar('entity_name'),
    entityKind: varchar('entity_kind'),
    sharesWord: boolean('shares_word'),
    relatedKeys: varcharList('related_keys'),
  },
  () => {
    const r = cte('r', select(columnsOf(entityMentionsResolved), sql`FROM ${entityMentionsResolved}`));
    const u = cte('u', unlinkedKeys(r));
    const mentionLinks = cte(
      'mention_links',
      select(
        {
          source: r.source,
          recordKey: r.recordKey,
          nameKey: r.nameKey,
          addressKey: r.addressKey,
          entityId: unnest(r.entityIds),
        },
        sql`FROM ${r} WHERE ${r.status} = 'linked'`,
      ),
    );
    const linked = cte(
      'linked',
      selectDistinct(
        {
          nameKey: mentionLinks.nameKey,
          addressKey: mentionLinks.addressKey,
          entityId: mentionLinks.entityId,
          significantWords: significantWordsSql(mentionLinks.nameKey),
        },
        sql`FROM ${mentionLinks}`,
      ),
    );

    const sameName = cte(
      'same_name',
      select(
        {
          nameKey: u.nameKey,
          addressKey: u.addressKey,
          entityId: linked.entityId,
          rule: sql`'same_name'`,
          sharesWord: sql`true`,
        },
        sql`FROM ${u} JOIN ${linked} ON ${linked.nameKey} = ${u.nameKey} AND ${linked.addressKey} <> ${u.addressKey}`,
      ),
    );
    const sameAddress = cte(
      'same_address',
      select(
        {
          nameKey: u.nameKey,
          addressKey: u.addressKey,
          entityId: linked.entityId,
          rule: sql`'same_address'`,
          sharesWord: sharesWordSql(u.significantWords, linked.significantWords),
        },
        sql`FROM ${u} JOIN ${linked} ON ${linked.addressKey} = ${u.addressKey} AND ${linked.nameKey} <> ${u.nameKey}
          WHERE ${u.addressKey} <> '' AND ${notAMailDrop(u.addressKey)}`,
      ),
    );

    const l = aliased(listingsActiveWithRegistration, 'l');
    const hostListings = cte(
      'host_listings',
      selectDistinct(
        { nameKey: hostNameKey(l.hostId), entityId: mentionLinks.entityId },
        sql`FROM ${l} JOIN ${mentionLinks}
          ON ${mentionLinks.source} = 'property_parcels' AND ${mentionLinks.recordKey} = ${l.registrationParcelId}`,
      ),
    );
    const hostWords = cte(
      'host_words',
      selectDistinct(
        { nameKey: r.nameKey, words: significantWordsSql(nameKeySql(r.name)) },
        sql`FROM ${r} WHERE ${r.source} = 'hosts'`,
      ),
    );
    const ownerWords = cte(
      'owner_words',
      select(
        { entityId: linked.entityId, words: sql`string_agg(DISTINCT ${linked.significantWords}, ' ')` },
        sql`FROM ${linked} GROUP BY ${linked.entityId}`,
      ),
    );
    const ownerOfHosted = cte(
      'owner_of_hosted',
      selectDistinct(
        {
          nameKey: u.nameKey,
          addressKey: u.addressKey,
          entityId: hostListings.entityId,
          rule: sql`'owner_of_hosted'`,
          sharesWord: sharesWordSql(sql`coalesce(${hostWords.words}, '')`, sql`coalesce(${ownerWords.words}, '')`),
        },
        sql`FROM ${u}
          JOIN ${hostListings} ON ${hostListings.nameKey} = ${u.nameKey}
          LEFT JOIN ${hostWords} ON ${hostWords.nameKey} = ${u.nameKey}
          LEFT JOIN ${ownerWords} ON ${ownerWords.entityId} = ${hostListings.entityId}`,
      ),
    );

    const c = cte(
      'candidates',
      unionAll(
        select(columnsOf(sameName), sql`FROM ${sameName}`),
        select(columnsOf(sameAddress), sql`FROM ${sameAddress}`),
        select(columnsOf(ownerOfHosted), sql`FROM ${ownerOfHosted}`),
      ),
    );
    const d = aliased(entityDecisions, 'd');
    const rejected = cte(
      'rejected',
      select(
        { nameKey: d.nameKey, addressKey: d.addressKey, entityId: d.entityId },
        sql`FROM ${d} WHERE ${d.verdict} = 'is_not'`,
      ),
    );
    const kept = cte(
      'kept',
      select(
        columnsOf(c),
        sql`FROM ${c} WHERE NOT EXISTS (
            SELECT 1 FROM ${rejected}
            WHERE ${rejected.nameKey} = ${c.nameKey} AND ${rejected.entityId} = ${c.entityId}
              AND (${rejected.addressKey} = ${c.addressKey} OR ${rejected.addressKey} = '')
          )
          QUALIFY row_number() OVER (
            PARTITION BY ${c.nameKey}, ${c.addressKey}, ${c.entityId} ORDER BY ${c.sharesWord} DESC, ${c.rule}
          ) = 1`,
      ),
    );

    const other = aliased(u, 'other');
    const pair = {
      nameKey: u.nameKey,
      addressKey: u.addressKey,
      exampleName: other.exampleName,
      exampleAddress: other.exampleAddress,
    };
    const relatedPairs = cte(
      'related_pairs',
      union(
        select(
          pair,
          sql`FROM ${u} JOIN ${other} ON ${other.nameKey} = ${u.nameKey} AND ${other.addressKey} <> ${u.addressKey}`,
        ),
        select(
          pair,
          sql`FROM ${u} JOIN ${other} ON ${other.addressKey} = ${u.addressKey} AND ${other.nameKey} <> ${u.nameKey}
            WHERE ${u.addressKey} <> '' AND ${notAMailDrop(u.addressKey)}`,
        ),
      ),
    );
    const relatedKey = sql`${relatedPairs.exampleName} || ' | ' || coalesce(${relatedPairs.exampleAddress}, '')`;
    const related = cte(
      'related',
      select(
        {
          nameKey: relatedPairs.nameKey,
          addressKey: relatedPairs.addressKey,
          relatedKeys: sql`list(${relatedKey} ORDER BY ${relatedKey})[1:10]`,
        },
        sql`FROM ${relatedPairs} GROUP BY ${relatedPairs.nameKey}, ${relatedPairs.addressKey}`,
      ),
    );
    const e = aliased(curatedEntities, 'e');
    return withCtes(
      [
        r, u, mentionLinks, linked, sameName, sameAddress, hostListings, hostWords, ownerWords, ownerOfHosted, c,
        rejected, kept, relatedPairs, related,
      ],
      select(
        {
          ...omit(columnsOf(u), 'significantWords'),
          rule: sql`coalesce(${kept.rule}, 'new')`,
          entityId: kept.entityId,
          entityName: e.name,
          entityKind: e.kind,
          sharesWord: kept.sharesWord,
          relatedKeys: related.relatedKeys,
        },
        sql`FROM ${u}
          LEFT JOIN ${kept} ON ${kept.nameKey} = ${u.nameKey} AND ${kept.addressKey} = ${u.addressKey}
          LEFT JOIN ${e} ON ${e.entityId} = ${kept.entityId}
          LEFT JOIN ${related} ON ${related.nameKey} = ${u.nameKey} AND ${related.addressKey} = ${u.addressKey}`,
      ),
    );
  },
  {
    comment:
      'For each unlinked evidence key, candidate entities and the rule that proposed each, or rule new. Proposals only: nothing is linked until a decision is recorded in curated_entity_decisions.',
  },
);

/**
 * Mentions by source and role: how many are linked, in conflict, not an
 * entity, or unlinked; overall and for those behind active short-term rentals.
 */
export const entityLinkageStats = defineView(
  'entity_linkage_stats',
  {
    source: varchar('source'),
    role: varchar('role'),
    mentions: integer('mentions'),
    linked: integer('linked'),
    conflict: integer('conflict'),
    notAnEntity: integer('not_an_entity'),
    unlinked: integer('unlinked'),
    strMentions: integer('str_mentions'),
    strLinked: integer('str_linked'),
    strUnlinked: integer('str_unlinked'),
  },
  () => {
    const m = aliased(entityMentionsResolved, 'm');
    const countWhere = (condition: SQLWrapper) => sql`count(*) FILTER (WHERE ${condition})::INTEGER`;
    return select(
      {
        source: m.source,
        role: m.role,
        mentions: sql`count(*)::INTEGER`,
        linked: countWhere(sql`${m.status} = 'linked'`),
        conflict: countWhere(sql`${m.status} = 'conflict'`),
        notAnEntity: countWhere(sql`${m.status} = 'not_an_entity'`),
        unlinked: countWhere(sql`${m.status} = 'unlinked'`),
        strMentions: countWhere(m.strActive),
        strLinked: countWhere(sql`${m.strActive} AND ${m.status} = 'linked'`),
        strUnlinked: countWhere(sql`${m.strActive} AND ${m.status} = 'unlinked'`),
      },
      sql`FROM ${m} GROUP BY ${m.source}, ${m.role}`,
    );
  },
);

// --------------------------------------------------------------------------
// Voters

/**
 * Each voter in state_voters linked to a person entity: a decision 'is' about
 * the voter's evidence key, their name and their residence (or their mailing
 * address where the residence is 'PRIVATE'), names that entity and no other.
 * Only a decision with that address links a voter: a name alone, across the
 * state's voters, is not evidence of one person. The residence is where the
 * person lives as of the list's list_date.
 */
export const entityVoters = defineView(
  'entity_voters',
  {
    entityId: varchar('entity_id'),
    voterId: varchar('voter_id'),
    voterName: varchar('voter_name'),
    nameKey: varchar('name_key'),
    addressKey: varchar('address_key'),
    residencePrivate: boolean('residence_private'),
    residenceAddress: varchar('residence_address'),
    residenceCity: varchar('residence_city'),
    residenceZip: varchar('residence_zip'),
    mailingAddress: varchar('mailing_address'),
    registrationDate: day('registration_date'),
    listDate: day('list_date'),
  },
  () => {
    const e = aliased(entityDecisions, 'e');
    const d = cte(
      'decided',
      select(
        { nameKey: e.nameKey, addressKey: e.addressKey, entityId: e.entityId },
        sql`FROM ${e} WHERE ${e.verdict} = 'is' AND ${e.addressKey} <> ''`,
      ),
    );
    const k = cte('keyed', votersKeyed(wordsOf(d)));
    return withCtes(
      [d, k],
      select(
        {
          entityId: d.entityId,
          voterId: k.voterId,
          voterName: voterNameSql(k),
          nameKey: k.nameKey,
          addressKey: k.addressKey,
          residencePrivate: residenceIsPrivate(k),
          residenceAddress: sql`nullif(${k.residenceAddress}, 'PRIVATE')`,
          residenceCity: k.residenceCity,
          residenceZip: k.residenceZip,
          mailingAddress: voterMailingAddressSql(k),
          registrationDate: k.registrationDate,
          listDate: k.listDate,
        },
        sql`FROM ${k} JOIN ${d} ON ${d.nameKey} = ${k.nameKey} AND ${d.addressKey} = ${k.addressKey}
          QUALIFY count(*) OVER (PARTITION BY ${k.voterId}) = 1`,
      ),
    );
  },
  {
    comment:
      'Voters in state_voters linked to a person entity by a decision about their name and residence (or mailing address where the residence is PRIVATE): where the person lives.',
  },
);

/**
 * For each person entity with no voter in entity_voters, the voters it might
 * be: those whose first name and surname are words of the entity's name,
 * the surname among the words the first name leaves.
 * evidence lists why the voter is more than a name:
 *
 * residence_is_mailing  the voter's residence is a mailing address the
 *                       entity's linked mentions give
 * mailing_is_mailing    the voter's mailing address is one they give
 * owns_residence        the entity owns a parcel at the voter's residence
 *                       street address (a unit after it aside)
 *
 * middle_name_agrees is NULL where the entity's name or the voter has no
 * middle name, true where a middle word of the entity's name is the voter's
 * middle name, or one is the other's initial. name_matches is how many voters the entity's
 * name matches. Mail drops are not evidence. A voter whose key a decision
 * rejected for the entity ('is_not'), or links to another entity, is left out.
 * A decision about (name_key, address_key) is what links the voter.
 */
export const entityVoterProposals = defineView(
  'entity_voter_proposals',
  {
    entityId: varchar('entity_id'),
    entityName: varchar('entity_name'),
    voterId: varchar('voter_id'),
    voterName: varchar('voter_name'),
    nameKey: varchar('name_key'),
    addressKey: varchar('address_key'),
    evidence: varcharList('evidence'),
    middleNameAgrees: boolean('middle_name_agrees'),
    nameMatches: integer('name_matches'),
    residenceAddress: varchar('residence_address'),
    residenceCity: varchar('residence_city'),
    residenceZip: varchar('residence_zip'),
    mailingAddress: varchar('mailing_address'),
    registrationDate: day('registration_date'),
  },
  () => {
    const c = aliased(curatedEntities, 'c');
    const persons = cte(
      'persons',
      select(
        { entityId: c.entityId, name: c.name, words: nameWordsSql(c.name) },
        sql`FROM ${c} WHERE ${c.kind} = 'person'
          AND ${c.entityId} NOT IN (SELECT ${entityVoters.entityId} FROM ${entityVoters})`,
      ),
    );
    const personWords = cte(
      'person_words',
      selectDistinct({ entityId: persons.entityId, word: unnest(persons.words) }, sql`FROM ${persons}`),
    );
    const s = aliased(stateVoters, 's');
    const voters = cte(
      'voters',
      select(
        {
          ...columnsOf(s),
          lastWords: nameWordsSql(s.lastName),
          firstWords: nameWordsSql(s.firstName),
          middleWords: nameWordsSql(s.middleName),
        },
        sql`FROM ${s}`,
      ),
    );
    const m = cte(
      'matched',
      select(
        { entityId: persons.entityId, entityName: persons.name, words: persons.words, ...columnsOf(voters) },
        sql`FROM ${personWords}
          JOIN ${voters} ON ${voters.lastWords}[1] = ${personWords.word}
          JOIN ${persons} ON ${persons.entityId} = ${personWords.entityId}
          WHERE ${voters.firstWords}[1] <> '' AND list_has_all(${persons.words}, ${voters.firstWords})
            AND list_has_all(
              list_filter(${persons.words}, lambda x: NOT list_contains(${voters.firstWords}, x)), ${voters.lastWords}
            )`,
      ),
    );
    const k = cte(
      'keyed',
      select(
        {
          ...columnsOf(m),
          nameKey: nameKeySql(voterNameSql(m)),
          addressKey: voterAddressKeySql(m),
          residenceKey: sql`CASE WHEN ${residenceIsPrivate(m)} THEN NULL
            ELSE ${addressKeySql(residenceSql(m), m.residenceZip)} END`,
          mailingKey: addressKeySql(m.mailingAddress1, m.mailingZip),
          residenceStreetKey: sql`CASE WHEN ${residenceIsPrivate(m)} THEN NULL
            ELSE ${addressKeySql(residenceSql(m), NULL)} END`,
          middleWordsOfEntity: sql`list_filter(${m.words}, lambda x: NOT list_contains(${m.firstWords}, x)
            AND NOT list_contains(${m.lastWords}, x) AND x NOT IN ('JR', 'SR', 'II', 'III', 'IV'))`,
        },
        sql`FROM ${m}`,
      ),
    );

    const l = allMentionLinks('links');
    const mail = cte(
      'mail',
      selectDistinct(
        { entityId: l.entityId, addressKey: l.addressKey },
        sql`FROM ${l} WHERE ${l.addressKey} <> '' AND ${notAMailDrop(l.addressKey)}`,
      ),
    );
    const p = aliased(propertyParcels, 'p');
    const owned = cte(
      'owned',
      selectDistinct(
        { entityId: l.entityId, streetKey: addressKeySql(p.parcelAddress, NULL) },
        sql`FROM ${l} JOIN ${p} ON ${p.parcelId} = ${l.recordKey}
          WHERE ${l.source} = 'property_parcels' AND ${p.parcelAddress} IS NOT NULL`,
      ),
    );
    const getsMailAt = (addressKey: SQLWrapper) =>
      sql`EXISTS (SELECT 1 FROM ${mail} WHERE ${mail.entityId} = ${k.entityId} AND ${mail.addressKey} = ${addressKey})`;
    const e = cte(
      'with_evidence',
      select(
        {
          ...columnsOf(k),
          evidence: sql`list_filter([
            CASE WHEN ${getsMailAt(k.residenceKey)} THEN 'residence_is_mailing' END,
            CASE WHEN ${getsMailAt(k.mailingKey)} THEN 'mailing_is_mailing' END,
            CASE WHEN EXISTS (
              SELECT 1 FROM ${owned} WHERE ${owned.entityId} = ${k.entityId}
                AND (${owned.streetKey} = ${k.residenceStreetKey}
                  OR starts_with(${k.residenceStreetKey}, ${owned.streetKey} || ' '))
            ) THEN 'owns_residence' END
          ], lambda x: x IS NOT NULL)`,
        },
        sql`FROM ${k}`,
      ),
    );
    const decision = aliased(entityDecisions, 'decision');
    const d = cte(
      'other_decisions',
      select(
        {
          nameKey: decision.nameKey,
          addressKey: decision.addressKey,
          entityId: decision.entityId,
          verdict: decision.verdict,
        },
        sql`FROM ${decision} WHERE ${decision.addressKey} <> ''`,
      ),
    );
    return withCtes(
      [persons, personWords, voters, m, k, l, mail, owned, e, d],
      select(
        {
          entityId: e.entityId,
          entityName: e.entityName,
          voterId: e.voterId,
          voterName: voterNameSql(e),
          nameKey: e.nameKey,
          addressKey: e.addressKey,
          evidence: e.evidence,
          middleNameAgrees: sql`CASE
            WHEN ${e.middleName} IS NULL OR len(${e.middleWordsOfEntity}) = 0 THEN NULL
            ELSE len(list_filter(${e.middleWordsOfEntity}, lambda x: list_contains(${e.middleWords}, x)
              OR (len(x) = 1 AND x = left(${e.middleWords}[1], 1))
              OR (len(${e.middleWords}[1]) = 1 AND left(x, 1) = ${e.middleWords}[1]))) > 0
          END`,
          nameMatches: sql`count(*) OVER (PARTITION BY ${e.entityId})::INTEGER`,
          residenceAddress: sql`nullif(${e.residenceAddress}, 'PRIVATE')`,
          residenceCity: e.residenceCity,
          residenceZip: e.residenceZip,
          mailingAddress: voterMailingAddressSql(e),
          registrationDate: e.registrationDate,
        },
        sql`FROM ${e} WHERE NOT EXISTS (
          SELECT 1 FROM ${d}
          WHERE ${d.nameKey} = ${e.nameKey} AND ${d.addressKey} = ${e.addressKey}
            AND ((${d.entityId} = ${e.entityId} AND ${d.verdict} = 'is_not')
              OR (${d.entityId} <> ${e.entityId} AND ${d.verdict} = 'is'))
        )`,
      ),
    );
  },
  {
    comment:
      'For each person entity with no linked voter, voters whose first name and surname are words of its name, with the evidence beyond the name: its mailing addresses, its parcels.',
  },
);

/** The mailing cities of the Municipality of Anchorage. Another place's street can have the name of one here. */
const MUNI_CITIES = [
  'ANCHORAGE',
  'EAGLE RIVER',
  'CHUGIAK',
  'GIRDWOOD',
  'INDIAN',
  'BIRD CREEK',
  'PETERS CREEK',
  'EKLUTNA',
  'JBER',
];

/** What `entity_places` says of an entity: `basis`, and where it is from. */
export const PLACE_BASES = ['voter_residence', 'voter_mail', 'owner_mail', 'license_office', 'license_mail'] as const;

/**
 * Where a person or company lives, works or gets mail, no finer than a
 * community council or a city, so that it can be shown without giving
 * anyone's address. A row per entity, basis and place.
 *
 * An address in the Muni is in the council of the parcel with its street
 * line, once with and once without its last word, which can be a unit. A
 * line on parcels in several councils, or on none, such as a post office box,
 * has only its city.
 *
 * A voter whose residence is confidential has a voter_residence row with no
 * place, no voter_mail row, and no council on any other row.
 */
export const entityPlaces = defineView(
  'entity_places',
  {
    entityId: varchar('entity_id'),
    basis: varchar('basis'),
    place: varchar('place'),
    communityCouncil: varchar('community_council'),
    confidential: boolean('confidential'),
    recordKeys: varcharList('record_keys'),
  },
  () => {
    const e = aliased(entityVoters, 'e');
    const v = aliased(stateVoters, 'v');
    const l = aliased(entityMentionLinks, 'l');
    const p = aliased(propertyParcels, 'p');
    const b = aliased(stateBusinessLicenses, 'b');
    const voters = cte(
      'voters',
      select(
        {
          entityId: e.entityId,
          confidential: e.residencePrivate,
          residence: residenceSql(v),
          residenceCity: v.residenceCity,
          mail: v.mailingAddress1,
          mailCity: v.mailingCity,
          mailState: v.mailingState,
          listDate: sql`${v.listDate}::VARCHAR`,
        },
        sql`FROM ${e} JOIN ${v} ON ${v.voterId} = ${e.voterId}`,
      ),
    );
    const licensed = sql`FROM ${l} JOIN ${b} ON ${b.licenseNumber} = ${l.recordKey}
      WHERE ${l.source} = 'state_business_licenses' AND ${l.entityId} IS NOT NULL`;
    const addresses = cte(
      'addresses',
      unionAll(
        select(
          {
            entityId: voters.entityId,
            basis: sql`'voter_residence'`,
            line: sql`CASE WHEN NOT ${voters.confidential} THEN ${voters.residence} END`,
            city: voters.residenceCity,
            state: sql`'AK'`,
            recordKey: voters.listDate,
          },
          sql`FROM ${voters}`,
        ),
        select(
          {
            entityId: voters.entityId,
            basis: sql`'voter_mail'`,
            line: voters.mail,
            city: voters.mailCity,
            state: voters.mailState,
            recordKey: voters.listDate,
          },
          sql`FROM ${voters} WHERE NOT ${voters.confidential}`,
        ),
        select(
          {
            entityId: l.entityId,
            basis: sql`'owner_mail'`,
            line: p.ownerAddress,
            city: p.ownerCity,
            state: p.ownerState,
            recordKey: p.parcelId,
          },
          sql`FROM ${l} JOIN ${p} ON ${p.parcelId} = ${l.recordKey}
            WHERE ${l.source} = 'property_parcels' AND ${l.entityId} IS NOT NULL`,
        ),
        select(
          {
            entityId: l.entityId,
            basis: sql`'license_office'`,
            line: b.physicalLine1,
            city: b.physicalCity,
            state: b.physicalState,
            recordKey: b.licenseNumber,
          },
          licensed,
        ),
        select(
          {
            entityId: l.entityId,
            basis: sql`'license_mail'`,
            line: b.mailingLine1,
            city: b.mailingCity,
            state: b.mailingState,
            recordKey: b.licenseNumber,
          },
          licensed,
        ),
      ),
    );
    const keyed = cte(
      'keyed',
      select(
        {
          ...columnsOf(addresses),
          streetKey: sql`CASE WHEN upper(trim(${addresses.city})) IN (${literals(MUNI_CITIES)})
            THEN ${addressKeySql(addresses.line, NULL)} END`,
        },
        sql`FROM ${addresses}`,
      ),
    );
    const number = (line: SQLWrapper) => sql`split_part(trim(${line}), ' ', 1)`;
    const streets = cte(
      'streets',
      select(
        { streetKey: addressKeySql(p.parcelAddress, NULL), communityCouncil: p.communityCouncil },
        sql`FROM ${p} WHERE ${number(p.parcelAddress)} IN (SELECT ${number(keyed.streetKey)} FROM ${keyed})`,
      ),
    );
    const councils = cte(
      'councils',
      select(
        { streetKey: streets.streetKey, communityCouncil: sql`any_value(${streets.communityCouncil})` },
        sql`FROM ${streets} WHERE ${streets.streetKey} <> '' GROUP BY ${streets.streetKey}
          HAVING count(DISTINCT ${streets.communityCouncil}) = 1`,
      ),
    );
    const whole = aliased(councils, 'whole');
    const building = aliased(councils, 'building');
    const hidden = sql`${keyed.entityId} IN (SELECT ${voters.entityId} FROM ${voters} WHERE ${voters.confidential})`;
    const located = cte(
      'located',
      select(
        {
          entityId: keyed.entityId,
          basis: keyed.basis,
          place: sql`CASE WHEN nullif(trim(${keyed.city}), '') IS NOT NULL THEN ${placeSql(keyed.city, keyed.state)} END`,
          communityCouncil: sql`CASE WHEN NOT ${hidden} THEN coalesce(${whole.communityCouncil}, ${building.communityCouncil}) END`,
          confidential: sql`${keyed.basis} = 'voter_residence' AND ${hidden}`,
          recordKey: keyed.recordKey,
        },
        sql`FROM ${keyed}
          LEFT JOIN ${whole} ON ${whole.streetKey} = ${keyed.streetKey}
          LEFT JOIN ${building} ON ${building.streetKey} = regexp_replace(${keyed.streetKey}, ' [^ ]+$', '')`,
      ),
    );
    return withCtes(
      [voters, addresses, keyed, streets, councils, located],
      select(
        {
          entityId: located.entityId,
          basis: located.basis,
          place: located.place,
          communityCouncil: located.communityCouncil,
          confidential: located.confidential,
          recordKeys: sql`list(DISTINCT ${located.recordKey} ORDER BY ${located.recordKey})`,
        },
        sql`FROM ${located} WHERE ${located.place} IS NOT NULL OR ${located.confidential} GROUP BY ALL`,
      ),
    );
  },
  {
    comment:
      'Where each entity lives, works or gets mail, no finer than a community council or a city: a row per entity, basis (voter_residence, voter_mail, owner_mail, license_office, license_mail) and place.',
    columnComments: {
      communityCouncil: 'The council of the parcel at the address, in the Muni. NULL for a post office box, an address outside the Muni or one no parcel has.',
      confidential: 'The voter list withholds this residence, so place is NULL.',
      recordKeys: 'What the address is on: parcels for owner_mail, state business licenses for license_office and license_mail, and the date of the list for a voter.',
    },
  },
);
