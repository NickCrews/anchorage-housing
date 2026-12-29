/**
 * The people and organizations behind owners, hosts, registrants and
 * licensees.
 *
 * A **mention** is one appearance of a name in a source: a parcel's owner of
 * record, a registration's registrant, an Airbnb host account or co-host, a
 * license's licensee. Its **evidence key** is its normalized name and address
 * (`name_key`, `address_key`). Reviewers say who an evidence key is, not who a
 * mention is, so a new mention with a known key (the same company at the same
 * address, on a parcel bought yesterday) is linked without anyone looking
 * again.
 *
 * `linked_id` is the person or organization it is linked to. The id says which
 * (`ID_PREFIXES`), and whether the State has them on file.
 *
 * `name_link_proposals` proposes links; a reviewer records them in the files
 * under `curated/names/`.
 *
 * Changing `nameKeySql` or `addressKeySql` changes the keys in those files.
 * Re-key them in the same change: each link keeps an example name and address
 * for that.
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
  subquery,
  union,
  unionAll,
  unnest,
  withCtes,
  type Cte,
  type Query,
  type References,
} from './query.ts';
import {
  curatedCohostLinks,
  curatedHostLinks,
  curatedIgnoredNames,
  curatedMailDrops,
  curatedNameLinks,
  curatedOrgRelations,
  curatedOrgs,
  curatedPeople,
  derivedAddressKeys,
  derivedNameKeys,
  derivedNameLinks,
  formerStateEntities,
  formerStateVoters,
  nicknames,
  propertyParcels,
  stateBusinessLicenses,
  stateEntities,
  stateEntityOfficials,
  stateVoters,
} from './schema.ts';
import {
  HOMEOWNER_EXEMPTION,
  accountOfProfile,
  hosts,
  licenses,
  listingCohosts,
  listingsActiveWithRegistration,
  livingUnits,
  registrations,
  registrationsActive,
  SHORT_TERM_RENTALS,
} from './views.ts';

/** What the ids of people and organizations start with, by where they come from. */
export const ID_PREFIXES = { voter: 'psnvoter', person: 'psnmanual', filing: 'orgstate', org: 'orgmanual' } as const;

/** Whether an id is a person's; the others are organizations'. */
const isPerson = (linkedId: SQLWrapper): SQL => sql`starts_with(${linkedId}, 'psn')`;

/** An id without its prefix, where it has that prefix. */
const idWithout = (prefix: string, linkedId: SQLWrapper): SQL =>
  sql`CASE WHEN starts_with(${linkedId}, ${prefix}) THEN ${linkedId}[${sql.raw(String(prefix.length + 1))}:] END`;

/** What `name_facts` links a name to that names nobody. */
const NOBODY = 'nobody';

/** One organization each. */
export const ORG_KINDS = ['company', 'trust', 'government', 'nonprofit'] as const;
export type OrgKind = (typeof ORG_KINDS)[number];

/**
 * What a person or organization can be to an organization. The first four say
 * what a document says.
 * member_of: owns part of it, as a member, shareholder, partner or owner in a
 * company filing. trustee_of: named as a trustee, or as a person the trust is
 * for. manages_for: runs it, as a manager, officer or director with no share.
 * agent_for: its registered agent. associated_with: something other than a
 * document ties them, such as a shared mailing address, and what one is to the
 * other is not known.
 */
export const ORG_RELATIONS = ['member_of', 'trustee_of', 'manages_for', 'agent_for', 'associated_with'] as const;
export type OrgRelation = (typeof ORG_RELATIONS)[number];

/**
 * What an evidence key is to a person or organization. 'is': it names that one
 * alone. 'includes': it names that one among others, as 'SMITH JOHN & JANE'
 * names two people. 'is_not': it does not name it.
 */
export const VERDICTS = ['is', 'includes', 'is_not'] as const;
export type Verdict = (typeof VERDICTS)[number];

/**
 * What says who a name is, first to last. reviewed_at_address: a reviewer, of
 * the name at the address. reviewed_name: a reviewer, of the name anywhere.
 * one_filing: exactly one company at the State has the name, and Alaska
 * requires distinguishable names. one_voter: exactly one voter with the name
 * lives or gets mail at the address. each_voter: the same for each person a
 * name lists, as many as are found. only_voter: an owner is the only voter in
 * Alaska with the name, and their listing's host has the first name.
 * owner_registered: the registrant, or the one licensee trading
 * under its name, is an owner of the registration's parcel. host_first_name:
 * one person behind the listings has the host's or co-host's first name.
 */
export const NAME_RULES = [
  'reviewed_at_address',
  'reviewed_name',
  'one_filing',
  'one_voter',
  'each_voter',
  'only_voter',
  'owner_registered',
  'host_first_name',
] as const;
export type NameRule = (typeof NAME_RULES)[number];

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
 * street line, so a fact with an empty address_key ("any address")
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

/** One branch of `name_mentions`: a source's records under one role. */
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
  // name_mentions drops a trade name whose key is the licensee's.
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
 * needs no regexes to read `name_mentions`.
 */
export function refreshNameKeysSql(): string {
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
 * One row per mention: a name's appearance in a source, under a role. The
 * record_key identifies the record within its source.
 */
export const nameMentions = defineView(
  'name_mentions',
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
    const c = aliased(listingCohosts, 'c');
    const cl = aliased(listingsActiveWithRegistration, 'cl');
    const cohosts = cte(
      'cohosts',
      select(
        {
          hostProfileId: c.hostProfileId,
          hostId: sql`any_value(${c.hostId})`,
          name: sql`arg_max(${c.name}, ${c.readDate})`,
          strActive: sql`count(${cl.listingId}) > 0`,
          communityCouncil: sql`min(${cl.registrationCommunityCouncil})`,
        },
        sql`FROM ${c} LEFT JOIN ${cl} ON ${cl.listingId} = ${c.listingId} GROUP BY ${c.hostProfileId}`,
      ),
    );
    const cohostMentions = select(
      {
        source: sql`'cohosts'`,
        recordKey: sql`${cohosts.hostProfileId}::VARCHAR`,
        role: sql`'cohost'`,
        name: cohosts.name,
        address: NULL,
        city: NULL,
        state: NULL,
        nameKey: cohostNameKey(cohosts.hostProfileId, cohosts.hostId),
        addressKey: sql`''`,
        strActive: cohosts.strActive,
        communityCouncil: cohosts.communityCouncil,
        parcelId: NULL,
      },
      sql`FROM ${cohosts}`,
    );
    const [first, ...rest] = MENTION_SOURCES.map(mentionsOf);
    const m = cte('raw', unionAll(first!, ...rest, hostMentions, cohostMentions));
    return withCtes(
      [strParcels, hostCouncils, cohosts, m],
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
      'One row per appearance of a person or organization in a source (owner of record, registrant, licensee, Airbnb host or co-host, state business licensee or trade name), with its evidence key (name_key, address_key).',
  },
);

/** The evidence key of a host account. */
function hostNameKey(hostId: SQLWrapper): SQL {
  return sql`('AIRBNB HOST ' || ${hostId}::VARCHAR)`;
}

/**
 * The evidence key of a co-host: that of their host account if they have one,
 * so what is known of either holds for both, else of their profile.
 */
function cohostNameKey(hostProfileId: SQLWrapper, hostId: SQLWrapper): SQL {
  return sql`coalesce(${hostNameKey(hostId)}, 'AIRBNB COHOST ' || ${hostProfileId}::VARCHAR)`;
}

const factColumns = {
  nameKey: varchar('name_key'),
  addressKey: varchar('address_key'),
  verdict: varchar('verdict'),
  linkedId: varchar('linked_id'),
  exampleName: varchar('example_name'),
  exampleAddress: varchar('example_address'),
  decidedOn: day('decided_on'),
  decidedBy: varchar('decided_by'),
  note: varchar('note'),
};

/** The reviewed facts about who a name, host account or co-host is, each under its evidence key. */
export const nameFacts = defineView(
  'name_facts',
  factColumns,
  () => {
    const n = aliased(curatedNameLinks, 'n');
    const h = aliased(curatedHostLinks, 'h');
    const i = aliased(curatedIgnoredNames, 'i');
    const c = aliased(curatedCohostLinks, 'c');
    const account = subquery('account', accountOfProfile());
    return unionAll(
      select(
        {
          nameKey: n.nameKey,
          addressKey: n.addressKey,
          verdict: n.verdict,
          linkedId: n.linkedId,
          exampleName: n.exampleName,
          exampleAddress: n.exampleAddress,
          decidedOn: n.decidedOn,
          decidedBy: n.decidedBy,
          note: n.note,
        },
        sql`FROM ${n}`,
      ),
      select(
        {
          nameKey: hostNameKey(h.hostId),
          addressKey: sql`''`,
          verdict: h.verdict,
          linkedId: h.linkedId,
          exampleName: NULL,
          exampleAddress: NULL,
          decidedOn: h.decidedOn,
          decidedBy: h.decidedBy,
          note: h.note,
        },
        sql`FROM ${h}`,
      ),
      select(
        {
          nameKey: cohostNameKey(c.hostProfileId, account.hostId),
          addressKey: sql`''`,
          verdict: c.verdict,
          linkedId: c.linkedId,
          exampleName: NULL,
          exampleAddress: NULL,
          decidedOn: c.decidedOn,
          decidedBy: c.decidedBy,
          note: c.note,
        },
        sql`FROM ${c} LEFT JOIN ${account} ON ${account.hostProfileId} = ${c.hostProfileId}`,
      ),
      select(
        {
          nameKey: i.nameKey,
          addressKey: sql`''`,
          verdict: sql`'is'`,
          linkedId: sql`${NOBODY}`,
          exampleName: NULL,
          exampleAddress: NULL,
          decidedOn: i.decidedOn,
          decidedBy: i.decidedBy,
          note: i.note,
        },
        sql`FROM ${i}`,
      ),
    );
  },
  {
    comment:
      "What reviewers found about who a name is: the person or organization (linked_id) that an evidence key names, alone ('is') or among others ('includes'), or does not name ('is_not'). A linked_id of 'nobody' is a name to ignore.",
  },
);

/** A voter's name in capitals as a name to show: 'Jane McDoe'. */
function properNameSql(name: SQLWrapper): SQL {
  return sql`array_to_string(list_transform(string_split(lower(${name}), ' '), lambda w: CASE
    WHEN w IN ('ii', 'iii', 'iv') THEN upper(w)
    WHEN regexp_matches(w, '^mc[a-z]{3}') THEN 'Mc' || upper(w[3]) || w[4:]
    ELSE upper(w[1]) || w[2:] END), ' ')`;
}

/** Everyone the facts or the rules name, with the name to show: a reviewer's, else the State's. */
const knownLinked = () => {
  const p = aliased(curatedPeople, 'p');
  const o = aliased(curatedOrgs, 'o');
  const f = aliased(nameFacts, 'f');
  const r = aliased(curatedOrgRelations, 'r');
  const l = aliased(derivedNameLinks, 'l');
  const known = cte(
    'known',
    union(
      select({ linkedId: p.personId }, sql`FROM ${p}`),
      select({ linkedId: o.orgId }, sql`FROM ${o}`),
      select({ linkedId: f.linkedId }, sql`FROM ${f} WHERE ${f.verdict} <> 'is_not' AND ${f.linkedId} <> ${NOBODY}`),
      select({ linkedId: r.linkedId }, sql`FROM ${r}`),
      select({ linkedId: r.orgId }, sql`FROM ${r}`),
      select({ linkedId: l.linkedId }, sql`FROM ${l}`),
    ),
  );
  const v = aliased(stateVoters, 'v');
  const fv = aliased(formerStateVoters, 'fv');
  const s = aliased(stateEntities, 's');
  const fs = aliased(formerStateEntities, 'fs');
  const voterIds = sql`SELECT ${idWithout(ID_PREFIXES.voter, known.linkedId)} FROM ${known} WHERE ${isPerson(known.linkedId)}`;
  const numbers = sql`SELECT ${idWithout(ID_PREFIXES.filing, known.linkedId)} FROM ${known} WHERE NOT ${isPerson(known.linkedId)}`;
  const voterNames = (t: typeof v | typeof fv) =>
    select(
      { linkedId: sql`${ID_PREFIXES.voter} || ${t.voterId}`, name: properNameSql(voterNameSql(t)) },
      sql`FROM ${t} WHERE ${t.voterId} IN (${voterIds})`,
    );
  const filingNames = (t: typeof s | typeof fs) =>
    select(
      { linkedId: sql`${ID_PREFIXES.filing} || ${t.entityNumber}`, name: sql`${t.legalName}` },
      sql`FROM ${t} WHERE ${t.entityNumber} IN (${numbers})`,
    );
  const named = cte(
    'state_names',
    unionAll(
      voterNames(v),
      voterNames(fv),
      filingNames(s),
      filingNames(fs),
    ),
  );
  return { known, named, p, o };
};

/** Every person and organization that a reviewer named or recorded, under one id column. */
export const linkedNames = defineView(
  'linked_names',
  {
    linkedId: varchar('linked_id'),
    kind: varchar('kind'),
    name: varchar('name'),
    note: varchar('note'),
  },
  () => {
    const { known, named, p, o } = knownLinked();
    return withCtes(
      [known, named],
      select(
        {
          linkedId: known.linkedId,
          kind: sql`CASE WHEN ${isPerson(known.linkedId)} THEN 'person' ELSE coalesce(${o.kind}, 'company') END`,
          name: sql`coalesce(${p.name}, ${o.name}, ${named.name})`,
          note: sql`coalesce(${p.note}, ${o.note})`,
        },
        sql`FROM ${known}
          LEFT JOIN ${named} ON ${named.linkedId} = ${known.linkedId}
          LEFT JOIN ${p} ON ${p.personId} = ${known.linkedId}
          LEFT JOIN ${o} ON ${o.orgId} = ${known.linkedId}`,
      ),
    );
  },
  { comment: 'The people and organizations behind the names in the sources: linked_id, kind (person, or an organization kind) and the name to show.' },
);

/**
 * Every mention with who its key is linked to. status: 'linked' to linked_ids,
 * one or the several a name lists; 'conflict' when the facts disagree, with
 * those they name in conflict_ids; 'ignored' for a name that names nobody;
 * 'unlinked' when nothing covers its key. rule says what links it
 * (NAME_RULES): a reviewer's facts outrank the rules. unlinked_people are those a
 * name lists whom a rule found nobody for, as the name gives them.
 *
 * A fact about a name at one address is more specific than one about the name
 * at any address (address_key ''), and the most specific level with a fact
 * about an id decides for that id; an 'is_not' there cancels an 'is' or
 * 'includes' at the other. Among the ids linked, only those at the most
 * specific level count. The key is linked when they are one 'is', or any
 * number of 'includes' (a name listing several people); anything else is a
 * conflict.
 */
export const nameMentionsResolved = defineView(
  'name_mentions_resolved',
  {
    ...mentionColumns,
    linkedIds: varcharList('linked_ids'),
    conflictIds: varcharList('conflict_ids'),
    unlinkedPeople: varcharList('unlinked_people'),
    rule: varchar('rule'),
    status: varchar('status'),
  },
  () => {
    const m = cte('m', select(columnsOf(nameMentions), sql`FROM ${nameMentions}`));
    const k = cte('keys', selectDistinct({ nameKey: m.nameKey, addressKey: m.addressKey }, sql`FROM ${m}`));
    const d = aliased(nameFacts, 'd');
    const dl = aliased(derivedNameLinks, 'dl');
    const ruled = cte(
      'ruled',
      select(
        {
          nameKey: dl.nameKey,
          addressKey: dl.addressKey,
          linkedIds: sql`list(${dl.linkedId} ORDER BY ${dl.linkedId})`,
          rule: sql<NameRule>`any_value(${dl.rule})`,
          unlinkedPeople: sql`any_value(${dl.unlinkedPeople})`,
        },
        sql`FROM ${dl} GROUP BY ${dl.nameKey}, ${dl.addressKey}`,
      ),
    );
    const c = cte(
      'candidates',
      select(
        {
          nameKey: k.nameKey,
          addressKey: k.addressKey,
          linkedId: d.linkedId,
          verdict: d.verdict,
          specificity: sql`CASE WHEN ${d.addressKey} = ${k.addressKey} THEN 2 ELSE 1 END`,
        },
        sql`FROM ${k} JOIN ${d}
          ON ${d.nameKey} = ${k.nameKey} AND (${d.addressKey} = ${k.addressKey} OR ${d.addressKey} = '')`,
      ),
    );
    const perId = cte(
      'per_id',
      select(
        columnsOf(c),
        sql`FROM ${c} QUALIFY row_number() OVER (
          PARTITION BY ${c.nameKey}, ${c.addressKey}, ${c.linkedId} ORDER BY ${c.specificity} DESC
        ) = 1`,
      ),
    );
    const linked = cte(
      'linked',
      select(
        columnsOf(perId),
        sql`FROM ${perId} WHERE ${perId.verdict} IN ('is', 'includes')
          QUALIFY ${perId.specificity} = max(${perId.specificity}) OVER (
            PARTITION BY ${perId.nameKey}, ${perId.addressKey}
          )`,
      ),
    );
    const l = cte(
      'links',
      select(
        {
          nameKey: linked.nameKey,
          addressKey: linked.addressKey,
          linkedIds: sql`list(${linked.linkedId} ORDER BY ${linked.linkedId})`,
          status: sql`CASE
            WHEN count(*) FILTER (${linked.verdict} = 'is') = 1 AND count(*) = 1 THEN
              CASE WHEN min(${linked.linkedId}) = ${NOBODY} THEN 'ignored' ELSE 'linked' END
            WHEN count(*) FILTER (${linked.verdict} = 'is') = 0 THEN 'linked'
            ELSE 'conflict'
          END`,
          rule: sql<NameRule>`CASE max(${linked.specificity}) WHEN 2 THEN 'reviewed_at_address' ELSE 'reviewed_name' END`,
        },
        sql`FROM ${linked} GROUP BY ${linked.nameKey}, ${linked.addressKey}`,
      ),
    );
    return withCtes(
      [m, k, ruled, c, perId, linked, l],
      select(
        {
          ...columnsOf(m),
          linkedIds: sql`CASE WHEN ${l.status} = 'linked' THEN ${l.linkedIds}
            WHEN ${l.status} IS NULL THEN ${ruled.linkedIds} END`,
          conflictIds: sql`CASE WHEN ${l.status} = 'conflict' THEN ${l.linkedIds} END`,
          unlinkedPeople: sql`CASE WHEN ${l.status} IS NULL THEN ${ruled.unlinkedPeople} END`,
          rule: sql`coalesce(${l.rule}, ${ruled.rule})`,
          status: sql`coalesce(${l.status}, CASE WHEN ${ruled.nameKey} IS NOT NULL THEN 'linked' END, 'unlinked')`,
        },
        sql`FROM ${m}
          LEFT JOIN ${l} ON ${l.nameKey} = ${m.nameKey} AND ${l.addressKey} = ${m.addressKey}
          LEFT JOIN ${ruled} ON ${ruled.nameKey} = ${m.nameKey} AND ${ruled.addressKey} = ${m.addressKey}`,
      ),
    );
  },
  {
    comment:
      'name_mentions with the people and organizations its evidence key is linked to (linked_ids), the rule that links it (reviewed_at_address, reviewed_name, or a rule: one_filing, one_voter, each_voter, only_voter, owner_registered or host_first_name), the people it lists whom a rule found nobody for (unlinked_people), and status: linked, conflict, ignored or unlinked.',
  },
);

/**
 * One row per mention and person or organization it is linked to: a mention
 * of 'SMITH JOHN & JANE' linked to both is two rows. ids_named is how many it
 * names.
 */
export const nameLinks = defineView(
  'name_links',
  {
    ...mentionColumns,
    rule: varchar('rule'),
    linkedId: varchar('linked_id'),
    idsNamed: integer('ids_named'),
  },
  () => {
    const m = aliased(nameMentionsResolved, 'm');
    return select(
      {
        ...omit(columnsOf(m), 'linkedIds', 'conflictIds', 'unlinkedPeople', 'status'),
        linkedId: unnest(m.linkedIds),
        idsNamed: sql`len(${m.linkedIds})::INTEGER`,
      },
      sql`FROM ${m} WHERE ${m.status} = 'linked'`,
    );
  },
  { comment: 'One row per mention and person or organization (linked_id) it is linked to: a name listing two people, linked to both, is two rows.' },
);

// --------------------------------------------------------------------------
// Voters' evidence keys

/** A voter name part's words, for matching against a person's name: upper case, without apostrophes, split at anything else. */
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

/** The State House district the list gives for a voter, confidential or not. */
function houseDistrictSql(v: { districtPrecinct: SQLWrapper }): SQL {
  return sql`ltrim(split_part(${v.districtPrecinct}, '-', 1), '0')`;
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
 * facts could name.
 */
function votersKeyed(words: SQL) {
  const v = aliased(stateVoters, 'v');
  return select(
    { ...columnsOf(v), nameKey: nameKeySql(voterNameSql(v)), addressKey: voterAddressKeySql(v) },
    sql`FROM ${v} WHERE ${nameWordsSql(v.lastName)}[1] IN (${words})`,
  );
}

/** Words a voter goes by, from a name: 'MARY ANN' is two. */
const nameWords = (...names: SQLWrapper[]): SQL => sql`list_filter(${sql.join(
  names.map((n) => nameWordsSql(n)),
  sql` || `,
)}, lambda w: w <> '')`;

/** The names each first name is interchangeable with, as a list: 'BENJAMIN' has 'BEN', and 'BEN' has 'BENJAMIN'. */
function nicknameLists() {
  const n = aliased(nicknames, 'n');
  return cte('nickname_lists', select({ name: n.name, others: sql`list(${n.nickname})` }, sql`FROM ${n} GROUP BY ${n.name}`));
}

/** Whether two first names, in capitals, are the same or one is a nickname of the other. */
export function sameFirstNameSql(a: SQLWrapper, b: SQLWrapper): SQL {
  const n = aliased(nicknames, 'n');
  return sql`(${a} = ${b} OR ${a} || '=' || ${b} IN (SELECT ${n.name} || '=' || ${n.nickname} FROM ${n}))`;
}

const SUFFIX = sql.raw(`('JR', 'SR', 'II', 'III', 'IV')`);
const withoutSuffix = (words: SQLWrapper): SQL => sql`list_filter(${words}, lambda w: w NOT IN ${SUFFIX})`;
const suffixOf = (words: SQLWrapper): SQL => sql`list_filter(${words}, lambda w: w IN ${SUFFIX})`;

/** A voter's name as words. `nicknames` are those of the first word of the first name. */
const voterWords = (v: VoterName, nicks: With<'others'>) => ({
  given: nameWords(v.firstName),
  middle: nameWords(v.middleName),
  surname: nameWords(v.lastName),
  suffix: suffixOf(nameWords(v.suffixName)),
  nicknames: sql`coalesce(${nicks.others}, [])`,
});

/**
 * Whether the words of a person a name lists are a voter's name: their first
 * name or a nickname of it, their surname, and nothing but those and their middle name
 * or its initial. A person after the first can leave out the surname, which is
 * then the first's: 'DOE JANE & JOHN'. JR and SR have to agree only where both
 * give one. `rank` puts the voter who fits best first: by the first name as
 * written, then by a suffix both give.
 */
function fitOf(
  p: With<'words' | 'lead' | 'spot'>,
  v: With<'given' | 'middle' | 'surname' | 'suffix' | 'nicknames'>,
  words: SQL = p.words as SQL,
): { fits: SQL; rank: SQL } {
  const own = withoutSuffix(words);
  const asWritten = sql`list_has_all(${own}, ${v.given})`;
  const byNickname = sql`(list_has_any(list_filter(${own}, lambda w: NOT list_contains(${v.surname}, w)), ${v.nicknames})
    AND list_has_all(${own}, ${v.given}[2:]))`;
  return {
    fits: sql`(${asWritten} OR ${byNickname})
      AND (list_has_all(${own}, ${v.surname}) AND len(${own}) >= len(${v.given}) + len(${v.surname}) OR ${p.spot} > 1 AND ${p.lead}[:len(${v.surname})] = ${v.surname})
      AND list_has_all(${v.given} || ${v.middle} || ${v.surname} || list_transform(${v.middle}, lambda w: w[1])
        || CASE WHEN ${asWritten} THEN [] ELSE ${v.nicknames} END, ${own})
      AND (len(${v.suffix}) = 0 OR len(${suffixOf(words)}) = 0 OR ${v.suffix} = ${suffixOf(words)})`,
    rank: sql`CASE WHEN ${asWritten} THEN 0 ELSE 2 END
      + CASE WHEN len(${v.suffix}) > 0 AND ${v.suffix} = ${suffixOf(words)} THEN 0 ELSE 1 END`,
  };
}

/**
 * An address key without its street type: 'Rya Road' and 'Rya St' at one number and
 * zip are one address, written wrong. A type that is the street's name stays.
 */
function untypedAddressSql(addressKey: SQLWrapper): SQL {
  return sql`regexp_replace(${addressKey}, ${String.raw`^(\d\S* (?:[NSEW] )?\S+(?: \S+)*?) (?:ST|RD|AVE|DR|CIR|BLVD|LN|CT|PL|HWY|PKWY|TER|LOOP|WAY|TRL|TRAIL)\b`}, '\\1')`;
}

/** Words of a name that is, or is held for, something other than the people it lists. */
const NOT_ONLY_PEOPLE = String.raw`\b(LLC|L L C|INC|CORP|CO|COMPANY|LP|LLP|LTD|TRUST|TRUSTS|TRUSTEE|TRUSTEES|TTEE|TTEES|TR|TRS|ESTATE|EST|LIVING|FAMILY|REVOCABLE|REV|CHURCH|ASSOCIATION|ASSN|PROPERTIES|RENTALS|HOLDINGS|INVESTMENTS)\b`;

/** For a link that names all there is to name. */
const NO_ONE_ELSE = sql`NULL::VARCHAR[]`;

const linkedNow = (query: Query<LinkFields>): SQL => {
  const { nameKey, addressKey, linkedId, rule, unlinkedPeople } = derivedNameLinks;
  const columns = sql.join([nameKey, addressKey, linkedId, rule, unlinkedPeople].map((c) => sql.identifier(c.name)), sql`, `);
  return sql`INSERT INTO ${derivedNameLinks} (${columns}) ${renderQuery(query)}`;
};

type LinkFields = Record<'nameKey' | 'addressKey' | 'linkedId' | 'rule' | 'unlinkedPeople', SQLWrapper>;

/** The facts that cover an evidence key: those of the name at its address, and of the name at any. */
const factsCover = (f: With<'nameKey' | 'addressKey'>, key: With<'nameKey' | 'addressKey'>): SQL =>
  sql`${f.nameKey} = ${key.nameKey} AND ${f.addressKey} IN (${key.addressKey}, '')`;

/**
 * The links found, less those of a key with anyone a reviewer ruled out.
 */
function notRuledOut(found: Cte<LinkFields>): SQL {
  const no = aliased(nameFacts, 'no');
  const other = aliased(found, 'other');
  return sql`NOT EXISTS (
    SELECT 1 FROM ${other} JOIN ${no} ON ${factsCover(no, other)} AND ${no.linkedId} = ${other.linkedId} AND ${no.verdict} = 'is_not'
    WHERE ${other.nameKey} = ${found.nameKey} AND ${other.addressKey} = ${found.addressKey}
  )`;
}

/** Joins two people or companies in one name. */
const JOINER = String.raw`(&|;|/|\bAND\b)`;

/**
 * The people a name lists, each as their words: 'DOE JANE A 50% & JOHN' is
 * [[DOE, JANE, A], [JOHN]].
 */
function listedPeople(name: SQLWrapper): SQL {
  const cleaned = replaceAll(sql`upper(${name})`, [
    ["['’]", ''],
    [String.raw`\b\d+\s*/\s*\d+\s*%?`, ' '],
    [String.raw`\d+(\.\d+)?\s*%\s*(EACH\b|EA\b)?`, ' '],
    ['%.*$', ''],
    [String.raw`\bPMB\s*#?\s*\S+`, ' '],
    [String.raw`\(TOD\)`, ' '],
  ]);
  return sql`list_filter(
    list_transform(string_split_regex(${cleaned}, ${JOINER}), lambda p: list_filter(string_split_regex(p, '[^A-Z0-9]+'), lambda w: w <> '')),
    lambda p: len(list_filter(p, lambda w: regexp_matches(w, '[A-Z]'))) > 0)`;
}

/** The Muni's parcel records cut many owner names at this length. */
const OWNER_NAME_CUT = 30;

/**
 * Names on file with the State.
 *
 * one_filing: the name is a company's in `state_company_names`, and does not
 * go on to another owner after it.
 *
 * one_voter: the address is where the voter lives or gets mail, and the name is
 * theirs, as `fitOf` says: 'DOE JANE' and 'JANE A DOE' are Jane Ann Doe where she
 * is the only one it could be. The street's type may differ. Of several voters
 * it could be, the one at the address as written, then the one `fitOf` ranks
 * first, is taken; a tie, as a father and son, is left to a reviewer, and so
 * is a mail drop.
 *
 * each_voter: the same for each person in a name that lists several, a
 * different voter each. Those not found are kept in unlinked_people, so what is
 * linked does not read as the whole. A name that is a company's or a trust's
 * besides is linked only when all it lists are found.
 *
 * Only those with a mention besides a State license, or whom a reviewer
 * linked, are linked: the State licenses all of Alaska, and someone found
 * nowhere else has no known tie to housing here.
 */
function onFile(): SQL {
  const m = aliased(nameMentions, 'm');
  const f = aliased(nameFacts, 'f');
  // A key drops the '&', a repeated word and what follows a '%', so only the name as written shows a second owner.
  const joinedToCompany = String.raw`(%|\b(LLC|INC|CORP|CO|LP|LTD|TRUST)\b).*(&|;|/|\bAND\b)\s*\w`;
  const written = cte(
    'written',
    selectDistinct(
      { nameKey: m.nameKey, addressKey: m.addressKey, name: m.name },
      sql`FROM ${m} WHERE ${m.nameKey} IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM ${f} WHERE ${factsCover(f, m)} AND ${f.verdict} <> 'is_not')`,
    ),
  );
  const keys = cte(
    'keys',
    select(
      {
        nameKey: written.nameKey,
        addressKey: written.addressKey,
        joinedToCompany: sql`bool_or(regexp_matches(upper(${written.name}), ${joinedToCompany}))`,
      },
      sql`FROM ${written} GROUP BY ${written.nameKey}, ${written.addressKey}`,
    ),
  );
  const key = { nameKey: keys.nameKey, addressKey: keys.addressKey };
  const s = aliased(stateCompanyNames, 's');
  const byFiling = cte(
    'by_filing',
    select(
      { ...key, linkedId: sql`${ID_PREFIXES.filing} || ${s.entityNumber}`, rule: sql<NameRule>`'one_filing'`, unlinkedPeople: NO_ONE_ELSE },
      sql`FROM ${keys} JOIN ${s} ON ${s.nameKey} = ${keys.nameKey} WHERE NOT ${keys.joinedToCompany}`,
    ),
  );
  const v = aliased(stateVoters, 'v');
  const nicks = nicknameLists();
  const at = (addressKey: SQL) => ({ voterId: v.voterId, ...voterWords(v, nicks), addressKey, untyped: untypedAddressSql(addressKey) });
  const called = sql`${v} LEFT JOIN ${nicks} ON ${nicks.name} = ${nameWords(v.firstName)}[1] WHERE nullif(trim(${v.firstName}), '') IS NOT NULL`;
  const voters = cte(
    'voters',
    union(
      select(at(addressKeySql(residenceSql(v), v.residenceZip)), sql`FROM ${called} AND NOT ${residenceIsPrivate(v)}`),
      select(at(addressKeySql(v.mailingAddress1, v.mailingZip)), sql`FROM ${called}`),
    ),
  );

  const deeds = cte(
    'deeds',
    select(
      { ...columnsOf(written), untyped: untypedAddressSql(written.addressKey), people: listedPeople(written.name) },
      sql`FROM ${written} WHERE ${written.addressKey} <> '' AND ${notAMailDrop(written.addressKey)}`,
    ),
  );
  const d = aliased(deeds, 'd');
  const spot = sql.raw('spot.i');
  const listed = cte(
    'listed',
    select(
      {
        nameKey: d.nameKey,
        addressKey: d.addressKey,
        untyped: d.untyped,
        name: d.name,
        size: sql`len(${d.people})`,
        spot,
        words: sql`${d.people}[${spot}]`,
        lead: sql`${d.people}[1]`,
        isCut: sql`${spot} = len(${d.people}) AND length(${d.name}) = ${sql.raw(String(OWNER_NAME_CUT))}`,
      },
      sql`FROM ${d}, unnest(range(1, len(${d.people}) + 1)) AS spot(i)`,
    ),
  );
  // The last word of a name that was cut stands for the voter's word it begins.
  const cutWord = sql`${listed.words}[-1]`;
  const theirs = sql`CASE WHEN ${listed.isCut} THEN ${listed.words}[:-2] || [coalesce(
      list_filter(${voters.given} || ${voters.middle} || ${voters.surname}, lambda w: starts_with(w, ${cutWord}))[1], ${cutWord})] ELSE ${listed.words} END`;
  const near = cte(
    'near',
    select(
      {
        ...omit(columnsOf(listed), 'words', 'isCut', 'untyped'),
        words: theirs,
        ...omit(columnsOf(voters), 'addressKey', 'untyped'),
        elsewhere: sql`${voters.addressKey} <> ${listed.addressKey}`,
      },
      sql`FROM ${listed} JOIN ${voters} ON ${voters.untyped} = ${listed.untyped}`,
    ),
  );
  const no = aliased(nameFacts, 'no');
  const { fits, rank } = fitOf(near, near);
  const same = { nameKey: near.nameKey, addressKey: near.addressKey, name: near.name, spot: near.spot };
  const tried = cte(
    'tried',
    select(
      { ...same, voterId: near.voterId, rank: sql`min(CASE WHEN ${near.elsewhere} THEN 4 ELSE 0 END + ${rank})` },
      sql`FROM ${near} WHERE ${fits} AND NOT EXISTS (
          SELECT 1 FROM ${no} WHERE ${factsCover(no, near)} AND ${no.verdict} = 'is_not' AND ${no.linkedId} = ${ID_PREFIXES.voter} || ${near.voterId})
        GROUP BY ALL`,
    ),
  );
  const best = cte(
    'best',
    select(
      omit(columnsOf(tried), 'rank'),
      sql`FROM ${tried} QUALIFY rank() OVER (PARTITION BY ${tried.nameKey}, ${tried.addressKey}, ${tried.name}, ${tried.spot} ORDER BY ${tried.rank}) = 1`,
    ),
  );
  const alone = cte(
    'alone',
    select(columnsOf(best), sql`FROM ${best} QUALIFY count(*) OVER (PARTITION BY ${best.nameKey}, ${best.addressKey}, ${best.name}, ${best.spot}) = 1`),
  );
  const theirSpot = cte(
    'their_spot',
    select(columnsOf(alone), sql`FROM ${alone} QUALIFY count(*) OVER (PARTITION BY ${alone.nameKey}, ${alone.addressKey}, ${alone.name}, ${alone.voterId}) = 1`),
  );
  const read = cte(
    'deeds_read',
    select(
      {
        nameKey: listed.nameKey,
        addressKey: listed.addressKey,
        name: listed.name,
        size: listed.size,
        voterIds: sql`list(${theirSpot.voterId} ORDER BY ${theirSpot.voterId}) FILTER (${theirSpot.voterId} IS NOT NULL)`,
        unlinkedPeople: sql`list(array_to_string(${listed.words}, ' ') ORDER BY ${listed.spot}) FILTER (${theirSpot.voterId} IS NULL)`,
      },
      sql`FROM ${listed} LEFT JOIN ${theirSpot} ON ${theirSpot.nameKey} = ${listed.nameKey} AND ${theirSpot.addressKey} = ${listed.addressKey}
          AND ${theirSpot.name} = ${listed.name} AND ${theirSpot.spot} = ${listed.spot}
        GROUP BY ${listed.nameKey}, ${listed.addressKey}, ${listed.name}, ${listed.size}
        HAVING count(${theirSpot.voterId}) = ${listed.size}
          OR count(${theirSpot.voterId}) > 0 AND NOT regexp_matches(upper(${listed.name}), ${NOT_ONLY_PEOPLE})`,
    ),
  );
  // Every way the key is written has to list the same people.
  const w = aliased(written, 'w');
  const agreed = cte(
    'agreed',
    select(
      {
        nameKey: w.nameKey,
        addressKey: w.addressKey,
        voterIds: sql`any_value(${read.voterIds})`,
        unlinkedPeople: sql`any_value(${read.unlinkedPeople})`,
        size: sql`max(${read.size})`,
      },
      sql`FROM ${w} LEFT JOIN ${read} ON ${read.nameKey} = ${w.nameKey} AND ${read.addressKey} = ${w.addressKey} AND ${read.name} = ${w.name}
        GROUP BY ${w.nameKey}, ${w.addressKey}
        HAVING count(${read.voterIds}) = count(*) AND count(DISTINCT ${read.voterIds}) = 1`,
    ),
  );
  const byVoter = cte(
    'by_voter',
    select(
      {
        nameKey: agreed.nameKey,
        addressKey: agreed.addressKey,
        linkedId: sql`${ID_PREFIXES.voter} || unnest(${agreed.voterIds})`,
        rule: sql<NameRule>`CASE WHEN ${agreed.size} = 1 THEN 'one_voter' ELSE 'each_voter' END`,
        unlinkedPeople: agreed.unlinkedPeople,
      },
      sql`FROM ${agreed}`,
    ),
  );

  const found = cte(
    'found',
    unionAll(
      select(columnsOf(byFiling), sql`FROM ${byFiling}`),
      select(columnsOf(byVoter), sql`FROM ${byVoter}`),
    ),
  );
  const fm = aliased(nameMentions, 'fm');
  const here = cte(
    'here',
    union(
      select({ linkedId: found.linkedId }, sql`FROM ${found} JOIN ${fm} ON ${fm.nameKey} = ${found.nameKey} AND ${fm.addressKey} = ${found.addressKey}
        WHERE ${fm.source} <> 'state_business_licenses'`),
      select({ linkedId: f.linkedId }, sql`FROM ${f} WHERE ${f.verdict} <> 'is_not'`),
    ),
  );
  const sameKey = sql`(PARTITION BY ${found.nameKey}, ${found.addressKey})`;
  return linkedNow(
    withCtes(
      [written, keys, byFiling, nicks, voters, deeds, listed, near, tried, best, alone, theirSpot, read, agreed, byVoter, found, here],
      select(
        columnsOf(found),
        sql`FROM ${found} LEFT JOIN ${here} ON ${here.linkedId} = ${found.linkedId}
          WHERE ${notRuledOut(found)}
          QUALIFY min(${found.rule}) OVER ${sameKey} = max(${found.rule}) OVER ${sameKey}
            AND bool_and(${here.linkedId} IS NOT NULL) OVER ${sameKey}`,
      ),
    ),
  );
}

/**
 * A linked person's first name and surname, as words: the voter list's, and
 * a reviewer's where they gave one.
 */
function linkedPeopleNamed(): Cte<References<{ linkedId: SQL; first: SQL; surname: SQL }>> {
  const v = aliased(stateVoters, 'pv');
  const p = aliased(curatedPeople, 'pp');
  const whole = sql`list_filter(${nameWords(p.name)}, lambda w: NOT regexp_matches(w, '^(JR|SR|II|III|IV)$'))`;
  return cte(
    'people_named',
    union(
      select(
        { linkedId: sql`${ID_PREFIXES.voter} || ${v.voterId}`, first: sql`${nameWords(v.firstName)}[1]`, surname: nameWords(v.lastName) },
        sql`FROM ${v} WHERE nullif(trim(${v.firstName}), '') IS NOT NULL`,
      ),
      select({ linkedId: p.personId, first: sql`${whole}[1]`, surname: sql`[${whole}[-1]]` }, sql`FROM ${p} WHERE len(${whole}) > 1`),
    ),
  );
}

/**
 * only_voter: the owner of a rental whose host or co-host, not linked yet, has
 * the first name of someone the owner's name lists, is the only voter in Alaska with that
 * name, whatever address they give. A parcel's owner is written surname first, so
 * 'DOE JANE & JOHN ROE' is not read as John Roe. The owner has to get mail in Alaska. A
 * voter whose residence is confidential counts as one it could be, and is
 * not linked: here the name is all there is.
 */
function byHostedParcel(): SQL {
  const m = cte('m', select(columnsOf(nameMentionsResolved), sql`FROM ${nameMentionsResolved}`));
  const l = aliased(listingsActiveWithRegistration, 'l');
  const lc = aliased(listingCohosts, 'lc');
  const h = aliased(m, 'h');
  const hosted = cte(
    'hosted',
    union(
      select({ nameKey: hostNameKey(l.hostId), parcelId: l.registrationParcelId }, sql`FROM ${l}`),
      select({ nameKey: cohostNameKey(lc.hostProfileId, lc.hostId), parcelId: l.registrationParcelId }, sql`FROM ${l} JOIN ${lc} ON ${lc.listingId} = ${l.listingId}`),
    ),
  );
  const shown = cte(
    'shown',
    selectDistinct(
      { parcelId: hosted.parcelId, first: sql`${nameWordsSql(unnest(shownNames(h.name)))}[1]` },
      sql`FROM ${hosted} JOIN ${h} ON ${h.nameKey} = ${hosted.nameKey} WHERE ${h.role} IN ('host', 'cohost') AND ${h.status} = 'unlinked'`,
    ),
  );
  const o = aliased(m, 'o');
  const people = listedPeople(o.name);
  const deed = cte(
    'deed',
    selectDistinct(
      { nameKey: o.nameKey, addressKey: o.addressKey, parcelId: o.recordKey, people },
      sql`FROM ${o} WHERE ${o.role} = 'owner' AND ${o.status} = 'unlinked' AND upper(trim(${o.state})) = 'AK'
        AND ${o.recordKey} IN (SELECT ${shown.parcelId} FROM ${shown}) AND NOT regexp_matches(upper(${o.name}), ${NOT_ONLY_PEOPLE})`,
    ),
  );
  const spot = sql.raw('spot.i');
  const listed = cte(
    'listed',
    select(
      { ...columnsOf(deed), spot, words: sql`${deed.people}[${spot}]`, lead: sql`${deed.people}[1]` },
      sql`FROM ${deed}, unnest(range(1, len(${deed.people}) + 1)) AS spot(i)`,
    ),
  );
  const v = aliased(stateVoters, 'v');
  const nicks = nicknameLists();
  const voters = cte(
    'voters',
    select(
      { voterId: v.voterId, isPrivate: sql`coalesce(${residenceIsPrivate(v)}, false)`, ...voterWords(v, nicks) },
      sql`FROM ${v} LEFT JOIN ${nicks} ON ${nicks.name} = ${nameWords(v.firstName)}[1]
        WHERE ${nameWords(v.firstName)}[1] IN (SELECT unnest(${listed.words}) FROM ${listed})`,
    ),
  );
  const { fits, rank } = fitOf(listed, voters);
  const tried = cte(
    'tried',
    select(
      { ...columnsOf(listed), voterId: voters.voterId, isPrivate: voters.isPrivate, first: sql`${voters.given}[1]`, rank },
      sql`FROM ${listed} JOIN ${voters} ON list_contains(${listed.words}, ${voters.given}[1]) AND ${fits}
        WHERE list_has_all(${listed.words}, ${voters.given})
          AND (${listed.words}[:len(${voters.surname})] = ${voters.surname} OR NOT list_has_all(${listed.words}, ${voters.surname}))`,
    ),
  );
  const best = cte(
    'best',
    select(columnsOf(tried), sql`FROM ${tried} QUALIFY rank() OVER (PARTITION BY ${tried.nameKey}, ${tried.addressKey}, ${tried.parcelId}, ${tried.spot} ORDER BY ${tried.rank}) = 1`),
  );
  const only = cte(
    'only_one',
    select(columnsOf(best), sql`FROM ${best} QUALIFY count(*) OVER (PARTITION BY ${best.nameKey}, ${best.addressKey}, ${best.parcelId}, ${best.spot}) = 1`),
  );
  const found = cte(
    'found',
    selectDistinct(
      {
        nameKey: only.nameKey,
        addressKey: only.addressKey,
        linkedId: sql`${ID_PREFIXES.voter} || ${only.voterId}`,
        rule: sql<NameRule>`'only_voter'`,
        people: only.people,
        spot: only.spot,
      },
      sql`FROM ${only} WHERE NOT ${only.isPrivate} AND EXISTS (
        SELECT 1 FROM ${shown} WHERE ${shown.parcelId} = ${only.parcelId} AND ${sameFirstNameSql(only.first, shown.first)})`,
    ),
  );
  const taken = cte(
    'taken',
    select(
      { nameKey: found.nameKey, addressKey: found.addressKey, people: sql`any_value(${found.people})`, spots: sql`list(DISTINCT ${found.spot})` },
      sql`FROM ${found} GROUP BY ${found.nameKey}, ${found.addressKey}`,
    ),
  );
  const links = cte(
    'links',
    selectDistinct(
      {
        ...omit(columnsOf(found), 'people', 'spot'),
        unlinkedPeople: sql`nullif(list_transform(
          list_filter(${taken.people}, lambda p, i: NOT list_contains(${taken.spots}, i)), lambda p: array_to_string(p, ' ')), [])`,
      },
      sql`FROM ${found} JOIN ${taken} ON ${taken.nameKey} = ${found.nameKey} AND ${taken.addressKey} = ${found.addressKey}`,
    ),
  );
  return linkedNow(
    withCtes([m, hosted, shown, deed, listed, nicks, voters, tried, best, only, found, taken, links], select(columnsOf(links), sql`FROM ${links} WHERE ${notRuledOut(links)}`)),
  );
}

/**
 * owner_registered: a registrant is an owner of the parcel they registered when
 * the name they gave holds that owner's first name, or a nickname of it, and surname, or is the
 * trade name of one licensee at the State who is that owner. A trade name is
 * linked only when that holds on every parcel registered under it whose owner
 * is known, since unrelated registrants pick the same one.
 */
function byRegisteredParcel(): SQL {
  const m = cte('m', select(columnsOf(nameMentionsResolved), sql`FROM ${nameMentionsResolved}`));
  const r = aliased(m, 'r');
  const t = aliased(m, 't');
  const l = aliased(m, 'l');
  const o = aliased(m, 'o');
  const people = linkedPeopleNamed();
  const nicks = nicknameLists();
  const open = cte(
    'open',
    selectDistinct({ nameKey: r.nameKey, name: r.name, parcelId: r.parcelId }, sql`FROM ${r} WHERE ${r.role} = 'registrant' AND ${r.status} = 'unlinked' AND ${r.parcelId} IS NOT NULL`),
  );
  const licensee = cte(
    'licensee',
    select(
      {
        nameKey: t.nameKey,
        words: sql`string_split(any_value(${l.nameKey}), ' ')`,
        name: sql`any_value(${l.name})`,
        linkedIds: sql`coalesce(any_value(${l.linkedIds}), [])`,
      },
      sql`FROM ${t} JOIN ${l} ON ${l.source} = ${t.source} AND ${l.recordKey} = ${t.recordKey} AND ${l.role} = 'licensee'
        WHERE ${t.role} = 'trade_name' AND ${t.nameKey} IN (SELECT ${open.nameKey} FROM ${open})
        GROUP BY ${t.nameKey} HAVING count(DISTINCT ${l.nameKey}) = 1`,
    ),
  );
  const said = cte(
    'said',
    unionAll(
      select(
        { nameKey: open.nameKey, parcelId: open.parcelId, words: sql`string_split(${open.nameKey}, ' ')`, linkedIds: sql`[]::VARCHAR[]`, name: open.name, isTradeName: sql`false` },
        sql`FROM ${open}`,
      ),
      select(
        { nameKey: open.nameKey, parcelId: open.parcelId, words: licensee.words, linkedIds: licensee.linkedIds, name: licensee.name, isTradeName: sql`true` },
        sql`FROM ${open} JOIN ${licensee} ON ${licensee.nameKey} = ${open.nameKey}`,
      ),
    ),
  );
  const owner = cte(
    'owner',
    selectDistinct({ parcelId: o.recordKey, linkedId: unnest(o.linkedIds) }, sql`FROM ${o} WHERE ${o.role} = 'owner' AND ${o.status} = 'linked'`),
  );
  const tested = cte(
    'tested',
    select(
      {
        nameKey: said.nameKey,
        isTradeName: said.isTradeName,
        parcelId: said.parcelId,
        linkedId: owner.linkedId,
        size: sql`len(string_split_regex(upper(${said.name}), ${String.raw`;|\s(&|AND)\s`}))`,
        isThem: sql`coalesce(bool_or(list_contains(${said.linkedIds}, ${owner.linkedId})
          OR list_has_all(${said.words}, ${people.surname}) AND (list_contains(${said.words}, ${people.first})
            OR list_has_any(list_filter(${said.words}, lambda w: NOT list_contains(${people.surname}, w)), ${nicks.others}))), false)`,
      },
      sql`FROM ${said} JOIN ${owner} ON ${owner.parcelId} = ${said.parcelId}
        LEFT JOIN ${people} ON ${people.linkedId} = ${owner.linkedId}
        LEFT JOIN ${nicks} ON ${nicks.name} = ${people.first}
        GROUP BY ALL`,
    ),
  );
  const t2 = aliased(tested, 't2');
  const matched = cte(
    'matched',
    select(
      { nameKey: tested.nameKey, isTradeName: tested.isTradeName, linkedId: tested.linkedId, size: sql`max(${tested.size})` },
      sql`FROM ${tested} WHERE ${tested.isThem}
        GROUP BY ${tested.nameKey}, ${tested.isTradeName}, ${tested.linkedId}
        HAVING NOT ${tested.isTradeName} OR count(DISTINCT ${tested.parcelId}) = (
          SELECT count(DISTINCT ${t2.parcelId}) FROM ${t2} WHERE ${t2.nameKey} = ${tested.nameKey} AND ${t2.isTradeName})`,
    ),
  );
  const whole = cte(
    'whole',
    select(columnsOf(matched), sql`FROM ${matched} QUALIFY count(*) OVER (PARTITION BY ${matched.nameKey}, ${matched.isTradeName}) = ${matched.size}`),
  );
  const found = cte(
    'found',
    select(
      { nameKey: whole.nameKey, addressKey: sql`''`, linkedId: whole.linkedId, rule: sql<NameRule>`'owner_registered'`, unlinkedPeople: NO_ONE_ELSE },
      // The name itself, before the licensee behind it.
      sql`FROM ${whole} QUALIFY rank() OVER (PARTITION BY ${whole.nameKey} ORDER BY ${whole.isTradeName}) = 1`,
    ),
  );
  return linkedNow(
    withCtes([m, people, nicks, open, licensee, said, owner, tested, matched, whole, found], select(columnsOf(found), sql`FROM ${found} WHERE ${notRuledOut(found)}`)),
  );
}

/** The people a host's or co-host's account shows: 'Jane & John' is two. */
const shownNames = (name: SQLWrapper): SQL<string[]> => sql<string[]>`string_split_regex(upper(${name}), ${String.raw`\s*(&|,|\bAND\b)\s*`})`;

/** A host is who most of their listings lead to: at least this share of those that lead to anyone. */
const HOST_LISTING_SHARE = 0.5;

/**
 * host_first_name: a host or co-host, whom Airbnb gives only a first name, is
 * the one person with it, or a nickname of it, among those behind their listings: the owners of
 * record, the registrants and the people of a company or trust that is either.
 * When none of them has it, a voter with an owner's surname at that owner's
 * mailing address counts. They have to be behind at least half of the
 * account's listings, and nobody of the name whom no rule found can be. An account of
 * two, 'Jane & John', needs both.
 */
function byFirstName(): SQL {
  const m = cte('m', select(columnsOf(nameMentionsResolved), sql`FROM ${nameMentionsResolved}`));
  const people = linkedPeopleNamed();
  const l = aliased(listingsActiveWithRegistration, 'l');
  const lc = aliased(listingCohosts, 'lc');
  const a = aliased(m, 'a');
  const listing = { listingId: l.listingId, parcelId: l.registrationParcelId, registrationId: l.registrationId };
  const run = cte(
    'run',
    union(
      select({ nameKey: hostNameKey(l.hostId), ...listing }, sql`FROM ${l}`),
      select({ nameKey: cohostNameKey(lc.hostProfileId, lc.hostId), ...listing }, sql`FROM ${l} JOIN ${lc} ON ${lc.listingId} = ${l.listingId}`),
    ),
  );
  const parts = shownNames(a.name);
  const shown = cte(
    'shown',
    selectDistinct(
      { nameKey: a.nameKey, first: sql`${nameWordsSql(unnest(parts))}[1]`, size: sql`len(${parts})` },
      sql`FROM ${a} WHERE ${a.role} IN ('host', 'cohost') AND ${a.status} = 'unlinked'`,
    ),
  );
  const b = aliased(m, 'b');
  const record = cte(
    'record',
    select(
      { listingId: l.listingId, linkedId: unnest(b.linkedIds) },
      sql`FROM ${l} JOIN ${b} ON ${b.status} = 'linked'
        AND (${b.role} = 'owner' AND ${b.recordKey} = ${l.registrationParcelId}
          OR ${b.role} = 'registrant' AND ${b.recordKey} = ${l.registrationId})`,
    ),
  );
  const rel = aliased(orgRelations, 'rel');
  const v = aliased(stateVoters, 'v');
  const o = aliased(m, 'o');
  const homes = cte(
    'homes',
    select(
      { listingId: l.listingId, words: sql`string_split(${o.nameKey}, ' ')`, addressKey: o.addressKey },
      sql`FROM ${l} JOIN ${o} ON ${o.role} = 'owner' AND ${o.recordKey} = ${l.registrationParcelId}
        WHERE ${o.addressKey} <> '' AND ${notAMailDrop(o.addressKey)}`,
    ),
  );
  const n = aliased(nicknames, 'n');
  const isShown = sql`${nameWords(v.firstName)}[1] IN (
    SELECT ${shown.first} FROM ${shown} UNION SELECT ${n.nickname} FROM ${n} JOIN ${shown} ON ${n.name} = ${shown.first})`;
  const voter = { linkedId: sql`${ID_PREFIXES.voter} || ${v.voterId}`, surname: nameWords(v.lastName) };
  const voters = cte(
    'voters',
    union(
      select({ ...voter, addressKey: addressKeySql(residenceSql(v), v.residenceZip) }, sql`FROM ${v} WHERE ${isShown} AND NOT ${residenceIsPrivate(v)}`),
      select({ ...voter, addressKey: addressKeySql(v.mailingAddress1, v.mailingZip) }, sql`FROM ${v} WHERE ${isShown}`),
    ),
  );
  const behind = cte(
    'behind',
    union(
      select({ listingId: record.listingId, linkedId: record.linkedId, tier: sql`1` }, sql`FROM ${record}`),
      select({ listingId: record.listingId, linkedId: rel.linkedId, tier: sql`1` }, sql`FROM ${record} JOIN ${rel} ON ${rel.orgId} = ${record.linkedId}`),
      select(
        { listingId: homes.listingId, linkedId: voters.linkedId, tier: sql`2` },
        sql`FROM ${homes} JOIN ${voters} ON ${voters.addressKey} = ${homes.addressKey} AND list_has_all(${homes.words}, ${voters.surname})`,
      ),
    ),
  );
  const fits = cte(
    'fits',
    select(
      { nameKey: shown.nameKey, first: shown.first, size: shown.size, linkedId: behind.linkedId, tier: sql`min(2 * ${behind.tier} + CASE WHEN ${people.first} = ${shown.first} THEN 0 ELSE 1 END)`, listings: sql`count(DISTINCT ${run.listingId})` },
      sql`FROM ${shown} JOIN ${run} ON ${run.nameKey} = ${shown.nameKey}
        JOIN ${behind} ON ${behind.listingId} = ${run.listingId}
        JOIN ${people} ON ${people.linkedId} = ${behind.linkedId} AND ${sameFirstNameSql(people.first, shown.first)}
        GROUP BY ALL`,
    ),
  );
  const u = aliased(m, 'u');
  // Someone behind the listings with the name whom no rule found.
  const unknown = cte(
    'unknown',
    selectDistinct(
      { listingId: l.listingId, word: sql`unnest(string_split(array_to_string(${u.unlinkedPeople}, ' '), ' '))` },
      sql`FROM ${l} JOIN ${u} ON ${u.role} = 'owner' AND ${u.recordKey} = ${l.registrationParcelId} AND ${u.unlinkedPeople} IS NOT NULL`,
    ),
  );
  const nearest = cte(
    'nearest',
    select(columnsOf(fits), sql`FROM ${fits}
      WHERE NOT EXISTS (SELECT 1 FROM ${run} JOIN ${unknown} ON ${unknown.listingId} = ${run.listingId}
        WHERE ${run.nameKey} = ${fits.nameKey} AND ${unknown.word} = ${fits.first})
      QUALIFY rank() OVER (PARTITION BY ${fits.nameKey}, ${fits.first} ORDER BY ${fits.tier}) = 1`),
  );
  const total = cte('total', select({ nameKey: run.nameKey, listings: sql`count(DISTINCT ${run.listingId})` }, sql`FROM ${run} GROUP BY ${run.nameKey}`));
  const only = cte(
    'only',
    select(columnsOf(nearest), sql`FROM ${nearest} QUALIFY count(*) OVER (PARTITION BY ${nearest.nameKey}, ${nearest.first}) = 1`),
  );
  const found = cte(
    'found',
    select(
      { nameKey: only.nameKey, addressKey: sql`''`, linkedId: only.linkedId, rule: sql<NameRule>`'host_first_name'`, unlinkedPeople: NO_ONE_ELSE },
      sql`FROM ${only} JOIN ${total} ON ${total.nameKey} = ${only.nameKey}
        WHERE ${only.listings} >= ${sql.raw(String(HOST_LISTING_SHARE))} * ${total.listings}
        QUALIFY count(*) OVER (PARTITION BY ${only.nameKey}) = ${only.size}`,
    ),
  );
  return linkedNow(
    withCtes(
      [m, people, run, shown, record, homes, voters, behind, fits, unknown, nearest, total, only, found],
      select(columnsOf(found), sql`FROM ${found} WHERE ${notRuledOut(found)}`),
    ),
  );
}

/**
 * Work out `derived_name_links` afresh, for the keys no reviewer has linked,
 * set aside or left in conflict, and without anyone a reviewer ruled out. Each
 * step builds on the links of those before it.
 *
 * A voter whose residence is confidential is matched by the mailing address the
 * list gives. Nothing here infers where they live.
 */
export function linkNamesSql(): string {
  return [sql`DELETE FROM ${derivedNameLinks}`, onFile(), byHostedParcel(), byRegisteredParcel(), byFirstName()]
    .map((statement) => `${sqlText(statement)};`)
    .join('\n');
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
 * Facts that match no mention and no voter: a typo, a key from before a
 * change to the normalization, or a record that left its source.
 */
export const nameFactsUnmatched = defineView('name_facts_unmatched', factColumns, () => {
  const d = aliased(nameFacts, 'd');
  const m = aliased(nameMentions, 'm');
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

/** What people and organizations are to organizations, without the relations a reviewer ruled out. */
export const orgRelations = defineView(
  'org_relations',
  {
    linkedId: varchar('linked_id'),
    relation: varchar('relation'),
    orgId: varchar('org_id'),
    decidedOn: day('decided_on'),
    decidedBy: varchar('decided_by'),
    note: varchar('note'),
  },
  () => {
    const r = aliased(curatedOrgRelations, 'r');
    return select(
      omit(columnsOf(r), 'verdict'),
      sql`FROM ${r} WHERE ${r.verdict} = 'is'`,
    );
  },
  { comment: 'What each person or organization (linked_id) is to an organization (org_id): member_of, trustee_of, manages_for, agent_for or associated_with.' },
);

/**
 * People and organizations joined by member_of or trustee_of, transitively: a
 * person, their LLC and their trust form one group. group_id is the smallest
 * linked_id in it. One with no such relation is a group of one. The other relations
 * do not join groups: a manager's clients are not one owner, and neither are
 * all who share an address.
 */
export const ownerGroups = defineView(
  'owner_groups',
  {
    linkedId: varchar('linked_id'),
    groupId: varchar('group_id'),
  },
  () => {
    const r = aliased(orgRelations, 'r');
    const joining = sql`FROM ${r} WHERE ${r.relation} IN ('member_of', 'trustee_of')`;
    const edges = cte(
      'edges',
      union(
        select({ a: r.linkedId, b: r.orgId }, joining),
        select({ a: r.orgId, b: r.linkedId }, joining),
      ),
    );
    const c = aliased(linkedNames, 'c');
    const reach = recursiveCte(
      'reach',
      select({ linkedId: c.linkedId, reached: c.linkedId }, sql`FROM ${c}`),
      union,
      (self) =>
        select(
          { linkedId: self.linkedId, reached: edges.b },
          sql`FROM ${self} JOIN ${edges} ON ${edges.a} = ${self.reached}`,
        ),
    );
    return withCtes(
      [edges, reach],
      select(
        { linkedId: reach.linkedId, groupId: sql`min(${reach.reached})` },
        sql`FROM ${reach} GROUP BY ${reach.linkedId}`,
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
export const stateCompanyNames = defineView(
  'state_company_names',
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
  { comment: "The State's company filing with each legal name (by name_key), for names only one company has." },
);

/** The State's filing of each organization that has one: its id says which. */
export const orgFilings = defineView(
  'org_filings',
  { orgId: varchar('org_id'), entityNumber: varchar('entity_number') },
  () => {
    const c = aliased(linkedNames, 'c');
    return select(
      { orgId: c.linkedId, entityNumber: idWithout(ID_PREFIXES.filing, c.linkedId) },
      sql`FROM ${c} WHERE starts_with(${c.linkedId}, ${ID_PREFIXES.filing})`,
    );
  },
  { comment: "The State's filing (state_entities) of each organization that has one." },
);

/**
 * One row per parcel owned by a company and official of that company in the
 * State's filings, following officials that are themselves companies up to
 * their own officials. A company or trust at the end of a chain, whose
 * officials the filings do not give, is a row with filed_as_person false.
 *
 * It needs no reviewer: a parcel's owner is a filed company when exactly one
 * has its name, since Alaska requires distinguishable names. The officials are
 * names in a filing, not people: one person can be spelled two ways.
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
    const named = cte('named', select(columnsOf(stateCompanyNames), sql`FROM ${stateCompanyNames}`));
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
    const m = aliased(nameMentions, 'm');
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
// What people and organizations hold

/** A CTE of all of name_links, so a view reads it once: each read of a view binds all the views under it. */
const allMentionLinks = (name: string) =>
  cte(name, select(columnsOf(nameLinks), sql`FROM ${nameLinks}`));

/**
 * CTEs ending in `listing_links`: a row for each active listing, role ('host',
 * for its host and co-hosts, or 'owner') and linked id, from the CTE `links` of
 * name_links rows. One can repeat. Built from that CTE, not from listings_active_with_names, so a view
 * reads name_links once.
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
  const c = aliased(listingCohosts, 'c');
  const listingLinks = cte(
    'listing_links',
    unionAll(
      select(
        { listingId: activeListings.listingId, role: sql`'host'`, linkedId: links.linkedId },
        sql`FROM ${activeListings} JOIN ${links}
          ON ${links.source} = 'hosts' AND ${links.recordKey} = ${activeListings.hostId}::VARCHAR`,
      ),
      select(
        { listingId: activeListings.listingId, role: sql`'host'`, linkedId: links.linkedId },
        sql`FROM ${activeListings}
          JOIN ${c} ON ${c.listingId} = ${activeListings.listingId}
          JOIN ${links} ON ${links.source} = 'cohosts' AND ${links.recordKey} = ${c.hostProfileId}::VARCHAR`,
      ),
      select(
        { listingId: activeListings.listingId, role: sql`'owner'`, linkedId: links.linkedId },
        sql`FROM ${activeListings} JOIN ${links}
          ON ${links.source} = 'property_parcels' AND ${links.recordKey} = ${activeListings.registrationParcelId}`,
      ),
    ),
  );
  return { activeListings, listingLinks };
}

/**
 * Each active listing with who is behind it: its host and co-hosts, and through the
 * registration it shows, its registrant and its parcel's owners. Each is a
 * list, empty where the mention is not linked: a parcel owned by a couple has
 * two owners.
 */
export const listingsActiveWithNames = defineView(
  'listings_active_with_names',
  {
    listingId: id('listing_id'),
    name: varchar('name'),
    listingType: varchar('listing_type'),
    hostId: id('host_id'),
    registrationId: varchar('registration_id'),
    parcelId: varchar('parcel_id'),
    communityCouncil: varchar('community_council'),
    hostedBy: varcharList('hosted_by'),
    registeredBy: varcharList('registered_by'),
    ownedBy: varcharList('owned_by'),
  },
  () => {
    const m = aliased(nameMentionsResolved, 'm');
    const ids = cte(
      'ids',
      select(
        { source: m.source, recordKey: m.recordKey, linkedIds: m.linkedIds },
        sql`FROM ${m}
          WHERE ${m.source} IN ('hosts', 'cohosts', 'registrations', 'property_parcels') AND ${m.status} = 'linked'`,
      ),
    );
    const l = aliased(listingsActiveWithRegistration, 'l');
    const h = aliased(ids, 'h');
    const r = aliased(ids, 'r');
    const o = aliased(ids, 'o');
    const c = aliased(listingCohosts, 'c');
    const cohosts = cte(
      'cohosts',
      select(
        { listingId: c.listingId, linkedIds: sql`flatten(list(${ids.linkedIds}))` },
        sql`FROM ${c} JOIN ${ids} ON ${ids.source} = 'cohosts' AND ${ids.recordKey} = ${c.hostProfileId}::VARCHAR
          GROUP BY ${c.listingId}`,
      ),
    );
    return withCtes(
      [ids, cohosts],
      select(
        {
          listingId: l.listingId,
          name: l.name,
          listingType: l.listingType,
          hostId: l.hostId,
          registrationId: l.registrationId,
          parcelId: l.registrationParcelId,
          communityCouncil: l.registrationCommunityCouncil,
          hostedBy: sql`list_sort(list_distinct(list_concat(coalesce(${h.linkedIds}, []), coalesce(${cohosts.linkedIds}, []))))`,
          registeredBy: sql`coalesce(${r.linkedIds}, [])`,
          ownedBy: sql`coalesce(${o.linkedIds}, [])`,
        },
        sql`FROM ${l}
          LEFT JOIN ${h} ON ${h.source} = 'hosts' AND ${h.recordKey} = ${l.hostId}::VARCHAR
          LEFT JOIN ${cohosts} ON ${cohosts.listingId} = ${l.listingId}
          LEFT JOIN ${r} ON ${r.source} = 'registrations' AND ${r.recordKey} = ${l.registrationId}
          LEFT JOIN ${o} ON ${o.source} = 'property_parcels' AND ${o.recordKey} = ${l.registrationParcelId}`,
      ),
    );
  },
  {
    comment:
      "Active listings with the people and organizations linked to their host and co-hosts, to the registrant of the registration they show, and to the owners of record of that registration's parcel, as lists, empty where a mention is not linked.",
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
  p: With<'totalLivingUnits' | 'landUse' | 'appraisedBuildingValue' | 'parcelAddress' | 'exemptionTypesAll'>,
  strActive: SQLWrapper,
) {
  return {
    parcels: sql`count(*)::INTEGER`,
    livingUnits: sql`sum(coalesce(${livingUnits(p)}, 0))::INTEGER`,
    strParcels: sql`count(*) FILTER (WHERE ${strActive})::INTEGER`,
    homeownerExemptionAddresses: sql`list(${p.parcelAddress} ORDER BY ${p.parcelAddress})
      FILTER (WHERE ${p.exemptionTypesAll} ILIKE ${`%${HOMEOWNER_EXEMPTION}%`})`,
  };
}

const holdingColumns = {
  groupId: varchar('group_id'),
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
  ownersHostedFor: integer('owners_hosted_for'),
  registrationsActive: integer('registrations_active'),
  stateBusinessLicenses: integer('state_business_licenses'),
};

/**
 * One row per person or organization, with what the sources say they hold, and
 * their group (owner_groups). Counts, not labels: owners_hosted_for is how many
 * other owners' listings they host or co-host, and where a host becomes a manager is drawn
 * downstream. `people` and `orgs` have the same rows, apart.
 */
export const peopleAndOrgs = defineView(
  'people_and_orgs',
  {
    linkedId: varchar('linked_id'),
    kind: varchar('kind'),
    ...holdingColumns,
  },
  () => {
    const m = allMentionLinks('m');
    const mentions = cte(
      'mentions',
      select(
        {
          linkedId: m.linkedId,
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
        sql`FROM ${m} GROUP BY ${m.linkedId}`,
      ),
    );
    const p = aliased(propertyParcels, 'p');
    const owned = cte(
      'owned',
      select(
        { linkedId: m.linkedId, ...parcelTotals(p, m.strActive) },
        sql`FROM ${m} JOIN ${p} ON ${p.parcelId} = ${m.recordKey}
          WHERE ${m.source} = 'property_parcels' GROUP BY ${m.linkedId}`,
      ),
    );
    const { activeListings, listingLinks } = listingLinksCtes(m);
    const h = aliased(listingLinks, 'h');
    const o = aliased(listingLinks, 'o');
    const hosted = cte(
      'hosted',
      select(
        {
          linkedId: h.linkedId,
          listingsHosted: sql`count(DISTINCT ${h.listingId})::INTEGER`,
          ownersHostedFor: sql`count(DISTINCT ${o.linkedId})
            FILTER (WHERE ${o.linkedId} <> ${h.linkedId})::INTEGER`,
        },
        sql`FROM ${h} LEFT JOIN ${o} ON ${o.listingId} = ${h.listingId} AND ${o.role} = 'owner'
          WHERE ${h.role} = 'host' GROUP BY ${h.linkedId}`,
      ),
    );
    const listed = cte(
      'listed',
      select(
        { linkedId: o.linkedId, listingsOfOwnedParcels: sql`count(DISTINCT ${o.listingId})::INTEGER` },
        sql`FROM ${o} WHERE ${o.role} = 'owner' GROUP BY ${o.linkedId}`,
      ),
    );
    const registered = cte(
      'registered',
      select(
        { linkedId: m.linkedId, registrationsActive: sql`count(*)::INTEGER` },
        sql`FROM ${m} WHERE ${m.source} = 'registrations' AND ${m.strActive} GROUP BY ${m.linkedId}`,
      ),
    );
    const c = aliased(linkedNames, 'c');
    const g = aliased(ownerGroups, 'g');
    const orZero = (count: SQLWrapper) => sql`coalesce(${count}, 0)`;
    return withCtes(
      [m, mentions, owned, activeListings, listingLinks, hosted, listed, registered],
      select(
        {
          linkedId: c.linkedId,
          kind: c.kind,
          groupId: g.groupId,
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
          ownersHostedFor: orZero(hosted.ownersHostedFor),
          registrationsActive: orZero(registered.registrationsActive),
          stateBusinessLicenses: orZero(mentions.stateBusinessLicenses),
        },
        sql`FROM ${c}
          LEFT JOIN ${g} ON ${g.linkedId} = ${c.linkedId}
          LEFT JOIN ${mentions} ON ${mentions.linkedId} = ${c.linkedId}
          LEFT JOIN ${owned} ON ${owned.linkedId} = ${c.linkedId}
          LEFT JOIN ${hosted} ON ${hosted.linkedId} = ${c.linkedId}
          LEFT JOIN ${listed} ON ${listed.linkedId} = ${c.linkedId}
          LEFT JOIN ${registered} ON ${registered.linkedId} = ${c.linkedId}`,
      ),
    );
  },
  {
    comment:
      'One row per person or organization in linked_names, with what their linked mentions hold: parcels, living units, homeowner-exempt addresses, listings hosted or co-hosted, owners hosted for, registrations, mailing places. The views people and orgs have the same rows, apart.',
  },
);

/** The people in people_and_orgs. */
export const people = defineView(
  'people',
  { personId: varchar('person_id'), ...holdingColumns },
  () => {
    const e = aliased(peopleAndOrgs, 'e');
    return select(
      { personId: e.linkedId, ...omit(columnsOf(e), 'linkedId', 'kind') },
      sql`FROM ${e} WHERE ${e.kind} = 'person'`,
    );
  },
  { comment: 'One row per person behind the names in the sources, with what their linked mentions hold.' },
);

/** The organizations in people_and_orgs. */
export const orgs = defineView(
  'orgs',
  { orgId: varchar('org_id'), kind: varchar('kind'), ...holdingColumns },
  () => {
    const e = aliased(peopleAndOrgs, 'e');
    return select(
      { orgId: e.linkedId, kind: e.kind, ...omit(columnsOf(e), 'linkedId', 'kind') },
      sql`FROM ${e} WHERE ${e.kind} <> 'person'`,
    );
  },
  { comment: 'One row per organization (company, trust, government or nonprofit) behind the names in the sources, with what its linked mentions hold.' },
);

/**
 * One row per owner group (owner_groups): what its members hold together,
 * each parcel and listing counted once however many of them it names. The
 * answer to "how much does this owner hold" when the owner holds through
 * companies and trusts.
 */
export const ownerGroupHoldings = defineView(
  'owner_group_holdings',
  {
    groupId: varchar('group_id'),
    members: integer('members'),
    names: varcharList('names'),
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
    const g = cte('groups', select(columnsOf(ownerGroups), sql`FROM ${ownerGroups}`));
    const mentionsInGroups = sql`FROM ${m} JOIN ${g} ON ${g.linkedId} = ${m.linkedId}`;

    const c = aliased(linkedNames, 'c');
    const members = cte(
      'members',
      select(
        { groupId: g.groupId, linkedId: c.linkedId, name: c.name, kind: c.kind },
        sql`FROM ${c} JOIN ${g} ON ${g.linkedId} = ${c.linkedId}`,
      ),
    );
    const memberLists = cte(
      'member_lists',
      select(
        {
          groupId: members.groupId,
          members: sql`count(*)::INTEGER`,
          names: sql`list(${members.name} ORDER BY ${members.linkedId})`,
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
        sql`FROM ${listingLinks} JOIN ${g} ON ${g.linkedId} = ${listingLinks.linkedId} GROUP BY ${g.groupId}`,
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
 * Address keys that look shared by unrelated people, not yet reviewed: at
 * least MAIL_DROP_MIN_SURNAMES distinct first words among the owner names
 * there that name no company, trust or government. A proposal: a mailbox
 * store, an apartment building's office or a property manager.
 */
export const mailDropProposals = defineView(
  'mail_drop_proposals',
  {
    addressKey: varchar('address_key'),
    surnames: integer('surnames'),
    mentions: integer('mentions'),
    exampleNames: varcharList('example_names'),
  },
  () => {
    const m = aliased(nameMentions, 'm');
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

/** The query of unlinked_names, over name_mentions_resolved or a CTE of it. */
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
export const unlinkedNames = defineView(
  'unlinked_names',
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
  () => unlinkedKeys(aliased(nameMentionsResolved, 'm')),
);

/**
 * For each unlinked evidence key, who it might be, and why:
 *
 * same_name        a linked key with the same name at another address
 * same_address     a linked key at the same address (not a mail drop) with
 *                  another name; shares_word says whether the names share a
 *                  distinctive word
 * owner_of_hosted  for a host or co-host: one who owns the parcel of one
 *                  of the active listings they run; shares_word says whether
 *                  the host's name is a word of the owner's
 * new              nobody known fits: record someone new. related_keys lists
 *                  other unlinked keys with the same name or address, which
 *                  the new one may cover too.
 *
 * A candidate a reviewer has ruled out ('is_not') for the key is left out.
 */
export const nameLinkProposals = defineView(
  'name_link_proposals',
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
    linkedId: varchar('linked_id'),
    linkedName: varchar('linked_name'),
    linkedKind: varchar('linked_kind'),
    sharesWord: boolean('shares_word'),
    relatedKeys: varcharList('related_keys'),
  },
  () => {
    const r = cte('r', select(columnsOf(nameMentionsResolved), sql`FROM ${nameMentionsResolved}`));
    const u = cte('u', unlinkedKeys(r));
    const mentionLinks = cte(
      'mention_links',
      select(
        {
          source: r.source,
          recordKey: r.recordKey,
          nameKey: r.nameKey,
          addressKey: r.addressKey,
          linkedId: unnest(r.linkedIds),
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
          linkedId: mentionLinks.linkedId,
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
          linkedId: linked.linkedId,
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
          linkedId: linked.linkedId,
          rule: sql`'same_address'`,
          sharesWord: sharesWordSql(u.significantWords, linked.significantWords),
        },
        sql`FROM ${u} JOIN ${linked} ON ${linked.addressKey} = ${u.addressKey} AND ${linked.nameKey} <> ${u.nameKey}
          WHERE ${u.addressKey} <> '' AND ${notAMailDrop(u.addressKey)}`,
      ),
    );

    const l = aliased(listingsActiveWithRegistration, 'l');
    const lc = aliased(listingCohosts, 'lc');
    const run = cte(
      'run_listings',
      union(
        select({ nameKey: hostNameKey(l.hostId), parcelId: l.registrationParcelId }, sql`FROM ${l}`),
        select(
          { nameKey: cohostNameKey(lc.hostProfileId, lc.hostId), parcelId: l.registrationParcelId },
          sql`FROM ${l} JOIN ${lc} ON ${lc.listingId} = ${l.listingId}`,
        ),
      ),
    );
    const hostListings = cte(
      'host_listings',
      selectDistinct(
        { nameKey: run.nameKey, linkedId: mentionLinks.linkedId },
        sql`FROM ${run} JOIN ${mentionLinks}
          ON ${mentionLinks.source} = 'property_parcels' AND ${mentionLinks.recordKey} = ${run.parcelId}`,
      ),
    );
    const hostWords = cte(
      'host_words',
      selectDistinct(
        { nameKey: r.nameKey, words: significantWordsSql(nameKeySql(r.name)) },
        sql`FROM ${r} WHERE ${r.source} IN ('hosts', 'cohosts')`,
      ),
    );
    const ownerWords = cte(
      'owner_words',
      select(
        { linkedId: linked.linkedId, words: sql`string_agg(DISTINCT ${linked.significantWords}, ' ')` },
        sql`FROM ${linked} GROUP BY ${linked.linkedId}`,
      ),
    );
    const ownerOfHosted = cte(
      'owner_of_hosted',
      selectDistinct(
        {
          nameKey: u.nameKey,
          addressKey: u.addressKey,
          linkedId: hostListings.linkedId,
          rule: sql`'owner_of_hosted'`,
          sharesWord: sharesWordSql(sql`coalesce(${hostWords.words}, '')`, sql`coalesce(${ownerWords.words}, '')`),
        },
        sql`FROM ${u}
          JOIN ${hostListings} ON ${hostListings.nameKey} = ${u.nameKey}
          LEFT JOIN ${hostWords} ON ${hostWords.nameKey} = ${u.nameKey}
          LEFT JOIN ${ownerWords} ON ${ownerWords.linkedId} = ${hostListings.linkedId}`,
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
    const d = aliased(nameFacts, 'd');
    const rejected = cte(
      'rejected',
      select(
        { nameKey: d.nameKey, addressKey: d.addressKey, linkedId: d.linkedId },
        sql`FROM ${d} WHERE ${d.verdict} = 'is_not'`,
      ),
    );
    const kept = cte(
      'kept',
      select(
        columnsOf(c),
        sql`FROM ${c} WHERE NOT EXISTS (
            SELECT 1 FROM ${rejected}
            WHERE ${rejected.nameKey} = ${c.nameKey} AND ${rejected.linkedId} = ${c.linkedId}
              AND (${rejected.addressKey} = ${c.addressKey} OR ${rejected.addressKey} = '')
          )
          QUALIFY row_number() OVER (
            PARTITION BY ${c.nameKey}, ${c.addressKey}, ${c.linkedId} ORDER BY ${c.sharesWord} DESC, ${c.rule}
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
    const e = aliased(linkedNames, 'e');
    return withCtes(
      [
        r, u, mentionLinks, linked, sameName, sameAddress, run, hostListings, hostWords, ownerWords, ownerOfHosted, c,
        rejected, kept, relatedPairs, related,
      ],
      select(
        {
          ...omit(columnsOf(u), 'significantWords'),
          rule: sql`coalesce(${kept.rule}, 'new')`,
          linkedId: kept.linkedId,
          linkedName: e.name,
          linkedKind: e.kind,
          sharesWord: kept.sharesWord,
          relatedKeys: related.relatedKeys,
        },
        sql`FROM ${u}
          LEFT JOIN ${kept} ON ${kept.nameKey} = ${u.nameKey} AND ${kept.addressKey} = ${u.addressKey}
          LEFT JOIN ${e} ON ${e.linkedId} = ${kept.linkedId}
          LEFT JOIN ${related} ON ${related.nameKey} = ${u.nameKey} AND ${related.addressKey} = ${u.addressKey}`,
      ),
    );
  },
  {
    comment:
      'For each unlinked evidence key, the people and organizations it might be and the rule that proposed each, or rule new. Proposals only: nothing is linked until a reviewer records it.',
  },
);

/**
 * Mentions by source and role: how many are linked, and of those by a rule
 * rather than a reviewer, in conflict, naming nobody, or unlinked; overall and for those behind active short-term rentals.
 */
export const nameLinkStats = defineView(
  'name_link_stats',
  {
    source: varchar('source'),
    role: varchar('role'),
    mentions: integer('mentions'),
    linked: integer('linked'),
    linkedByRule: integer('linked_by_rule'),
    conflict: integer('conflict'),
    ignored: integer('ignored'),
    unlinked: integer('unlinked'),
    strMentions: integer('str_mentions'),
    strLinked: integer('str_linked'),
    strLinkedByRule: integer('str_linked_by_rule'),
    strUnlinked: integer('str_unlinked'),
  },
  () => {
    const m = aliased(nameMentionsResolved, 'm');
    const countWhere = (condition: SQLWrapper) => sql`count(*) FILTER (WHERE ${condition})::INTEGER`;
    const byRule = sql`${m.status} = 'linked' AND NOT starts_with(${m.rule}, 'reviewed')`;
    return select(
      {
        source: m.source,
        role: m.role,
        mentions: sql`count(*)::INTEGER`,
        linked: countWhere(sql`${m.status} = 'linked'`),
        linkedByRule: countWhere(byRule),
        conflict: countWhere(sql`${m.status} = 'conflict'`),
        ignored: countWhere(sql`${m.status} = 'ignored'`),
        unlinked: countWhere(sql`${m.status} = 'unlinked'`),
        strMentions: countWhere(m.strActive),
        strLinked: countWhere(sql`${m.strActive} AND ${m.status} = 'linked'`),
        strLinkedByRule: countWhere(sql`${m.strActive} AND ${byRule}`),
        strUnlinked: countWhere(sql`${m.strActive} AND ${m.status} = 'unlinked'`),
      },
      sql`FROM ${m} GROUP BY ${m.source}, ${m.role}`,
    );
  },
);

// --------------------------------------------------------------------------
// Voters

/** Each person who is a voter on the current list, and where the list says they live. Their id says which voter. */
export const personVoters = defineView(
  'person_voters',
  {
    personId: varchar('person_id'),
    voterId: varchar('voter_id'),
    voterName: varchar('voter_name'),
    residencePrivate: boolean('residence_private'),
    residenceAddress: varchar('residence_address'),
    residenceCity: varchar('residence_city'),
    residenceZip: varchar('residence_zip'),
    mailingAddress: varchar('mailing_address'),
    registrationDate: day('registration_date'),
    listDate: day('list_date'),
  },
  () => {
    const c = aliased(linkedNames, 'c');
    const v = aliased(stateVoters, 'v');
    return select(
      {
        personId: c.linkedId,
        voterId: v.voterId,
        voterName: voterNameSql(v),
        residencePrivate: residenceIsPrivate(v),
        residenceAddress: sql`nullif(${v.residenceAddress}, 'PRIVATE')`,
        residenceCity: v.residenceCity,
        residenceZip: v.residenceZip,
        mailingAddress: voterMailingAddressSql(v),
        registrationDate: v.registrationDate,
        listDate: v.listDate,
      },
      sql`FROM ${c} JOIN ${v} ON ${v.voterId} = ${idWithout(ID_PREFIXES.voter, c.linkedId)}`,
    );
  },
  { comment: 'The people who are on the voter list, with where it says they live.' },
);

/**
 * For each person who is not on the voter list as far as anyone has found, the
 * voters they might be: those whose first name, or a nickname of it, and surname are words of their name,
 * the surname among the words the first name leaves.
 * evidence lists why the voter is more than a name:
 *
 * residence_is_mailing  the voter's residence is a mailing address the
 *                       person's linked mentions give
 * mailing_is_mailing    the voter's mailing address is one they give
 * owns_residence        they own a parcel at the voter's residence
 *                       street address (a unit after it aside)
 *
 * middle_name_agrees is NULL where the person's name or the voter has no
 * middle name, true where a middle word of the person's name is the voter's
 * middle name, or one is the other's initial. name_matches is how many voters the person's
 * name matches. Mail drops are not evidence. A voter whose key a reviewer
 * ruled out for the person ('is_not'), or linked to another, is left out.
 */
export const personVoterProposals = defineView(
  'person_voter_proposals',
  {
    linkedId: varchar('linked_id'),
    linkedName: varchar('linked_name'),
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
    const c = aliased(linkedNames, 'c');
    const persons = cte(
      'persons',
      select(
        { linkedId: c.linkedId, name: c.name, words: nameWordsSql(c.name) },
        sql`FROM ${c} WHERE starts_with(${c.linkedId}, ${ID_PREFIXES.person})`,
      ),
    );
    const personWords = cte(
      'person_words',
      selectDistinct({ linkedId: persons.linkedId, word: unnest(persons.words) }, sql`FROM ${persons}`),
    );
    const s = aliased(stateVoters, 's');
    const known = aliased(linkedNames, 'known');
    const nicks = nicknameLists();
    const voters = cte(
      'voters',
      select(
        {
          ...columnsOf(s),
          lastWords: nameWordsSql(s.lastName),
          firstWords: nameWordsSql(s.firstName),
          middleWords: nameWordsSql(s.middleName),
          nicknames: sql`coalesce(${nicks.others}, [])`,
        },
        // Not one who is already a person here.
        sql`FROM ${s} LEFT JOIN ${nicks} ON ${nicks.name} = ${nameWordsSql(s.firstName)}[1] WHERE ${ID_PREFIXES.voter} || ${s.voterId} NOT IN (SELECT ${known.linkedId} FROM ${known})`,
      ),
    );
    const m = cte(
      'matched',
      select(
        { linkedId: persons.linkedId, linkedName: persons.name, words: persons.words, ...columnsOf(voters) },
        sql`FROM ${personWords}
          JOIN ${voters} ON ${voters.lastWords}[1] = ${personWords.word}
          JOIN ${persons} ON ${persons.linkedId} = ${personWords.linkedId}
          WHERE ${voters.firstWords}[1] <> '' AND (
            list_has_all(${persons.words}, ${voters.firstWords})
              AND list_has_all(list_filter(${persons.words}, lambda x: NOT list_contains(${voters.firstWords}, x)), ${voters.lastWords})
            OR list_has_all(${persons.words}, ${voters.lastWords})
              AND list_has_any(list_filter(${persons.words}, lambda x: NOT list_contains(${voters.lastWords}, x)), ${voters.nicknames}))`,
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
          middleWordsOfName: sql`list_filter(${m.words}, lambda x: NOT list_contains(${m.firstWords}, x)
            AND NOT list_contains(${m.lastWords}, x) AND NOT list_contains(${m.nicknames}, x) AND x NOT IN ('JR', 'SR', 'II', 'III', 'IV'))`,
        },
        sql`FROM ${m}`,
      ),
    );

    const l = allMentionLinks('links');
    const mail = cte(
      'mail',
      selectDistinct(
        { linkedId: l.linkedId, addressKey: l.addressKey },
        sql`FROM ${l} WHERE ${l.addressKey} <> '' AND ${notAMailDrop(l.addressKey)}`,
      ),
    );
    const p = aliased(propertyParcels, 'p');
    const owned = cte(
      'owned',
      selectDistinct(
        { linkedId: l.linkedId, streetKey: addressKeySql(p.parcelAddress, NULL) },
        sql`FROM ${l} JOIN ${p} ON ${p.parcelId} = ${l.recordKey}
          WHERE ${l.source} = 'property_parcels' AND ${p.parcelAddress} IS NOT NULL`,
      ),
    );
    const getsMailAt = (addressKey: SQLWrapper) =>
      sql`EXISTS (SELECT 1 FROM ${mail} WHERE ${mail.linkedId} = ${k.linkedId} AND ${mail.addressKey} = ${addressKey})`;
    const e = cte(
      'with_evidence',
      select(
        {
          ...columnsOf(k),
          evidence: sql`list_filter([
            CASE WHEN ${getsMailAt(k.residenceKey)} THEN 'residence_is_mailing' END,
            CASE WHEN ${getsMailAt(k.mailingKey)} THEN 'mailing_is_mailing' END,
            CASE WHEN EXISTS (
              SELECT 1 FROM ${owned} WHERE ${owned.linkedId} = ${k.linkedId}
                AND (${owned.streetKey} = ${k.residenceStreetKey}
                  OR starts_with(${k.residenceStreetKey}, ${owned.streetKey} || ' '))
            ) THEN 'owns_residence' END
          ], lambda x: x IS NOT NULL)`,
        },
        sql`FROM ${k}`,
      ),
    );
    const other = aliased(nameFacts, 'other');
    const d = cte(
      'other_facts',
      select(
        {
          nameKey: other.nameKey,
          addressKey: other.addressKey,
          linkedId: other.linkedId,
          verdict: other.verdict,
        },
        sql`FROM ${other} WHERE ${other.addressKey} <> ''`,
      ),
    );
    return withCtes(
      [persons, personWords, nicks, voters, m, k, l, mail, owned, e, d],
      select(
        {
          linkedId: e.linkedId,
          linkedName: e.linkedName,
          voterId: e.voterId,
          voterName: voterNameSql(e),
          nameKey: e.nameKey,
          addressKey: e.addressKey,
          evidence: e.evidence,
          middleNameAgrees: sql`CASE
            WHEN ${e.middleName} IS NULL OR len(${e.middleWordsOfName}) = 0 THEN NULL
            ELSE len(list_filter(${e.middleWordsOfName}, lambda x: list_contains(${e.middleWords}, x)
              OR (len(x) = 1 AND x = left(${e.middleWords}[1], 1))
              OR (len(${e.middleWords}[1]) = 1 AND left(x, 1) = ${e.middleWords}[1]))) > 0
          END`,
          nameMatches: sql`count(*) OVER (PARTITION BY ${e.linkedId})::INTEGER`,
          residenceAddress: sql`nullif(${e.residenceAddress}, 'PRIVATE')`,
          residenceCity: e.residenceCity,
          residenceZip: e.residenceZip,
          mailingAddress: voterMailingAddressSql(e),
          registrationDate: e.registrationDate,
        },
        sql`FROM ${e} WHERE NOT EXISTS (
          SELECT 1 FROM ${d}
          WHERE ${d.nameKey} = ${e.nameKey} AND ${d.addressKey} = ${e.addressKey}
            AND ((${d.linkedId} = ${e.linkedId} AND ${d.verdict} = 'is_not')
              OR (${d.linkedId} <> ${e.linkedId} AND ${d.verdict} = 'is'))
        )`,
      ),
    );
  },
  {
    comment:
      'For each person not yet found on the voter list, voters whose first name and surname are words of their name, with the evidence beyond the name: their mailing addresses, their parcels.',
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

/** What `linked_places` says of a person or organization: `basis`, and where it is from. */
export const PLACE_BASES = ['voter_residence', 'voter_mail', 'owner_mail', 'license_office', 'license_mail'] as const;

/**
 * Where a person or company lives, works or gets mail, no finer than a
 * community council or a city, so that it can be shown without giving
 * anyone's address. A row per linked id, basis and place.
 *
 * An address in the Muni is in the council of the parcel with its street
 * line, once with and once without its last word, which can be a unit. A
 * line on parcels in several councils, or on none, such as a post office box,
 * has only its city.
 *
 * A voter whose residence is confidential has a voter_residence row with the
 * State House district the list gives, which is thousands of homes, no
 * voter_mail row, and no council on any other row.
 */
export const linkedPlaces = defineView(
  'linked_places',
  {
    linkedId: varchar('linked_id'),
    basis: varchar('basis'),
    place: varchar('place'),
    communityCouncil: varchar('community_council'),
    confidential: boolean('confidential'),
    recordKeys: varcharList('record_keys'),
  },
  () => {
    const e = aliased(linkedNames, 'e');
    const v = aliased(stateVoters, 'v');
    const l = aliased(nameLinks, 'l');
    const p = aliased(propertyParcels, 'p');
    const b = aliased(stateBusinessLicenses, 'b');
    const muniDistricts = cte(
      'muni_districts',
      select(
        { district: houseDistrictSql(v) },
        sql`FROM ${v} WHERE NOT ${residenceIsPrivate(v)} GROUP BY ${houseDistrictSql(v)}
          HAVING avg((upper(trim(${v.residenceCity})) IN (${literals(MUNI_CITIES)}))::INTEGER) > 0.95`,
      ),
    );
    const voters = cte(
      'voters',
      select(
        {
          linkedId: e.linkedId,
          confidential: residenceIsPrivate(v),
          residence: residenceSql(v),
          residenceCity: v.residenceCity,
          district: houseDistrictSql(v),
          mail: v.mailingAddress1,
          mailCity: v.mailingCity,
          mailState: v.mailingState,
          listDate: sql`${v.listDate}::VARCHAR`,
        },
        sql`FROM ${e} JOIN ${v} ON ${ID_PREFIXES.voter} || ${v.voterId} = ${e.linkedId}`,
      ),
    );
    const licensed = sql`FROM ${l} JOIN ${b} ON ${b.licenseNumber} = ${l.recordKey}
      WHERE ${l.source} = 'state_business_licenses' AND ${l.linkedId} IS NOT NULL`;
    const addresses = cte(
      'addresses',
      unionAll(
        select(
          {
            linkedId: voters.linkedId,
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
            linkedId: voters.linkedId,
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
            linkedId: l.linkedId,
            basis: sql`'owner_mail'`,
            line: p.ownerAddress,
            city: p.ownerCity,
            state: p.ownerState,
            recordKey: p.parcelId,
          },
          sql`FROM ${l} JOIN ${p} ON ${p.parcelId} = ${l.recordKey}
            WHERE ${l.source} = 'property_parcels' AND ${l.linkedId} IS NOT NULL`,
        ),
        select(
          {
            linkedId: l.linkedId,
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
            linkedId: l.linkedId,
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
    const hidden = sql`${keyed.linkedId} IN (SELECT ${voters.linkedId} FROM ${voters} WHERE ${voters.confidential})`;
    const located = cte(
      'located',
      select(
        {
          linkedId: keyed.linkedId,
          basis: keyed.basis,
          place: sql`CASE WHEN ${keyed.basis} = 'voter_residence' AND ${hidden}
            THEN (SELECT 'House District ' || ${voters.district} || CASE WHEN ${voters.district} IN (FROM ${muniDistricts}) THEN ', Anchorage' ELSE '' END
              FROM ${voters} WHERE ${voters.linkedId} = ${keyed.linkedId})
            WHEN nullif(trim(${keyed.city}), '') IS NOT NULL THEN ${placeSql(keyed.city, keyed.state)} END`,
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
      [muniDistricts, voters, addresses, keyed, streets, councils, located],
      select(
        {
          linkedId: located.linkedId,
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
      'Where each person or organization lives, works or gets mail, no finer than a community council, a city or, for a confidential voter, a State House district: a row per linked id, basis (voter_residence, voter_mail, owner_mail, license_office, license_mail) and place.',
    columnComments: {
      communityCouncil: 'The council of the parcel at the address, in the Muni. NULL for a post office box, an address outside the Muni or one no parcel has.',
      confidential: 'The voter list withholds this residence, so place is the State House district it gives.',
      recordKeys: 'What the address is on: parcels for owner_mail, state business licenses for license_office and license_mail, and the date of the list for a voter.',
    },
  },
);

/**
 * Whether each owner of a parcel is registered to vote at it. `votes_here` is NULL
 * where the voter list does not settle it: the residence differs from the parcel's
 * address only in its last words, which can be a spelling, or names a unit of a
 * building where they own several parcels. Someone who is no voter, or whose
 * residence is confidential, has no row.
 */
export const parcelOwnerVoters = defineView(
  'parcel_owner_voters',
  { parcelId: varchar('parcel_id'), linkedId: varchar('linked_id'), votesHere: boolean('votes_here') },
  () => {
    const v = aliased(stateVoters, 'v');
    const nl = aliased(nameLinks, 'nl');
    const l = cte(
      'links',
      select({ recordKey: nl.recordKey, linkedId: nl.linkedId }, sql`FROM ${nl} WHERE ${nl.source} = 'property_parcels'`),
    );
    const p = aliased(propertyParcels, 'p');
    const owned = cte(
      'owned',
      selectDistinct(
        {
          parcelId: p.parcelId,
          linkedId: l.linkedId,
          home: addressKeySql(residenceSql(v), NULL),
          street: addressKeySql(p.parcelAddress, NULL),
        },
        sql`FROM ${l} JOIN ${p} ON ${p.parcelId} = ${l.recordKey}
          JOIN ${v} ON ${ID_PREFIXES.voter} || ${v.voterId} = ${l.linkedId}
          WHERE NOT ${residenceIsPrivate(v)}`,
      ),
    );
    const start = (line: SQLWrapper) => sql`string_split(${line}, ' ')[:2]`;
    return withCtes(
      [l, owned],
      select(
        {
          parcelId: owned.parcelId,
          linkedId: owned.linkedId,
          votesHere: sql`CASE
            WHEN ${owned.home} = ${owned.street} OR starts_with(${owned.home}, ${owned.street} || ' ')
              THEN CASE WHEN count(*) OVER (PARTITION BY ${owned.linkedId}, ${owned.street}) = 1 THEN true END
            WHEN ${start(owned.home)} <> ${start(owned.street)} THEN false END`,
        },
        sql`FROM ${owned} WHERE regexp_matches(${owned.home}, '^[0-9]') AND regexp_matches(${owned.street}, '^[0-9]+ [^ ]')`,
      ),
    );
  },
  {
    comment: 'Whether each owner of a parcel who is a voter is registered to vote at it. No row for a confidential residence.',
    columnComments: { votesHere: 'NULL where the addresses are too alike, or too many parcels share one, to say.' },
  },
);
