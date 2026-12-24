/**
 * The dwelling views: a dwelling's identity, its members, and what the
 * sources say about it.
 *
 * Identity comes from two places. `dwelling_ids` holds the ids the rules
 * minted (`anchorage-housing dwellings assign`), and `curated_dwellings` the
 * ones a person or agent created in `curated/dwellings/dwellings.csv`. A record
 * (a parcel, a registration or a listing) is placed in a dwelling by a rule
 * (`dwelling_assignments`) or by a decision (`curated_dwelling_decisions`);
 * a decision outranks a rule. Corrections and merges come from the files
 * too. Everything else a dwelling shows is read from its members, so it
 * follows the sources.
 */

import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { boolean, doublePrecision, integer, varchar } from 'drizzle-orm/pg-core';

import { day, id, idList, varcharList } from './columnTypes.ts';
import { entityMentionLinks } from './entityViews.ts';
import {
  aliased,
  columnsOf,
  cte,
  defineView,
  omit,
  recursiveCte,
  replaceAll,
  select,
  selectDistinct,
  structField,
  subquery,
  unionAll,
  unnest,
  unnested,
  withCtes,
  type Fields,
  type Query,
} from './query.ts';
import {
  curatedDwellingCorrections,
  curatedDwellingDecisions,
  curatedDwellingMerges,
  curatedDwellings,
  dwellingAssignments,
  dwellingIds,
  muniLicensePageReads,
  muniStrRegistrationObservations,
  propertyParcels,
} from './schema.ts';
import { calendarCurrent, latestScrapeDate, listingsActive, livingUnits, registrations, STR_CERTIFICATE } from './views.ts';

/**
 * The rules that place records in dwellings, in the order the assign step
 * runs them. It runs the latest version of each; the placements an earlier
 * version made stay in force.
 */
export const DWELLING_RULES = ['parcel@1', 'parcel@2', 'address@1', 'address@2', 'printed_id@1', 'matched_id@1', 'unlinked@1', 'combo@1', 'combo@2'] as const;
export type DwellingRule = (typeof DWELLING_RULES)[number];

/** The rules that place a listing from the listings it combines, as SQL literals. */
const COMBO_RULES = sql.raw((['combo@1', 'combo@2'] satisfies DwellingRule[]).map((rule) => `'${rule}'`).join(', '));
const UNLINKED_RULE = 'unlinked@1' satisfies DwellingRule;

/** The kinds of record a dwelling has as members. */
export const DWELLING_SOURCES = ['parcel', 'registration', 'listing'] as const;
export type DwellingSource = (typeof DWELLING_SOURCES)[number];

/** What a decision in `curated/dwellings/decisions.csv` says. */
export const DWELLING_VERDICTS = ['is', 'is_not'] as const;
export type DwellingVerdict = (typeof DWELLING_VERDICTS)[number];

/** The fields `curated/dwellings/corrections.csv` may set. */
export const DWELLING_CORRECTABLE_FIELDS = ['street', 'unit', 'parcel_id', 'bedrooms'] as const;
export type DwellingCorrectableField = (typeof DWELLING_CORRECTABLE_FIELDS)[number];

/** 'dwl' and 22 base64url characters: a random UUID's 16 bytes. */
export const DWELLING_ID_PATTERN = /^dwl[A-Za-z0-9_-]{22}$/;

/** A new dwelling id, as SQL: what `newDwellingId` makes, for minting in bulk. */
export const NEW_DWELLING_ID_SQL = String.raw`('dwl' || rtrim(replace(replace(to_base64(unhex(replace(gen_random_uuid()::VARCHAR, '-', ''))), '+', '-'), '/', '_'), '='))`;

/** The parcel types where every living unit is a dwelling. The Muni also counts units on vacant, commercial and industrial land. */
export const RESIDENTIAL_PARCEL_TYPES = ['RESIDENTIAL', 'APARTMENT', 'CONDO', 'MOBILE HOME', 'MH PARK'] as const;

/** The homeowner exemption: the owner says the parcel is their primary residence. */
export const HOMEOWNER_EXEMPTION = 'OWNERS PRIMARY RESIDENCE';

/**
 * Rewrites applied in order to an upper-cased address, so the ways it is
 * typed agree: street words abbreviated as the parcel record has them, and
 * "WEST" after the house number as "W". Patterns are RE2.
 */
const ADDRESS_REWRITES: [pattern: string, replacement: string][] = [
  [String.raw`\bAVENUE\b`, 'AVE'],
  [String.raw`\b(STREET|STR)\b`, 'ST'],
  [String.raw`\bDRIVE\b`, 'DR'],
  [String.raw`\bROAD\b`, 'RD'],
  [String.raw`\bHIGHWAY\b`, 'HWY'],
  [String.raw`\bPARKWAY\b`, 'PKWY'],
  [String.raw`\b(CIRCLE|CR)\b`, 'CIR'],
  [String.raw`\bCOURT\b`, 'CT'],
  [String.raw`\bLANE\b`, 'LN'],
  [String.raw`\bPLACE\b`, 'PL'],
  [String.raw`\bBOULEVARD\b`, 'BLVD'],
  [String.raw`\bAPARTMENT\b`, 'APT'],
  [String.raw`\bFIRST\b`, '1ST'],
  [String.raw`\bSECOND\b`, '2ND'],
  [String.raw`\bTHIRD\b`, '3RD'],
  // "118 WEST 10TH AVE", at the start or after a comma.
  [String.raw`(^|, )(\d+[A-Z]?(?: 1/2)?) (W|E|N|S)(?:EST|AST|ORTH|OUTH)\b`, String.raw`\1\2 \3`],
  [' ,', ','],
];

/** The address columns `addressParts` splits, with an `id` to tell them apart. */
interface TypedAddress extends Fields {
  id: SQLWrapper;
  address: SQLWrapper;
}

/**
 * A query splitting addresses into street, unit designator and room.
 * Addresses are typed two ways: the parcel
 * record's "7730 MAYFAIR DR, Unit:APT 1, ANCHORAGE, AK 99502" and free text
 * such as "525 w 3rd Ave #501" or "400 Turpin St, Unit 8, Bedroom B". Street
 * words are abbreviated, the city, state and zip dropped, and leading zeros
 * taken off the unit, so both styles of one address agree.
 */
function addressParts(addresses: Query<TypedAddress>) {
  const typed = cte('typed', select({ ...columnsOf(subquery('x', addresses)) }, sql`FROM ${subquery('x', addresses)}`));
  const spaced = replaceAll(sql`upper(${typed.address})`, [
    ['[.]', ''],
    [String.raw`\s+`, ' '],
  ]);
  const abbreviated = cte(
    'abbreviated',
    select({ id: typed.id, address: replaceAll(sql`trim(${spaced})`, ADDRESS_REWRITES) }, sql`FROM ${typed}`),
  );
  /** The first group of `pattern` in `text`, or NULL. */
  const extract = (text: SQLWrapper, pattern: string) => sql`nullif(regexp_extract(${text}, ${pattern}, 1), '')`;
  const parts = cte(
    'parts',
    select(
      {
        id: abbreviated.id,
        room: extract(abbreviated.address, String.raw`\b(?:ROOM|BEDROOM|RM)\s*:?\s*#?\s*([A-Z0-9-]+)`),
        // Without the room, state, zip and city.
        rest: sql`trim(regexp_replace(${replaceAll(abbreviated.address, [
          [String.raw`,?\s*\b(?:ROOM|BEDROOM|RM)\s*:?\s*#?\s*[A-Z0-9-]+`, ''],
          [String.raw`,?\s*\b(?:AK|ALASKA)\b,?\s*(?:\d{5}(?:-\d{4})?)?\s*(,|$)`, String.raw`\1`],
          [
            String.raw`,?\s*\b(?:ANCHORAGE|GIRDWOOD|EAGLE RIVER|CHUGIAK|INDIAN|BIRD CREEK|PETERS CREEK)\s*(,|$)`,
            String.raw`\1`,
          ],
        ])}, ${String.raw`[,\s]+$`}, ''))`,
      },
      sql`FROM ${abbreviated}`,
    ),
  );
  // "118 W 10TH AVE, 118 W 10TH AVE": the street typed twice.
  const pieces = sql`string_split(${parts.rest}, ', ')`;
  const afterFirst = sql`array_to_string(${pieces}[2:], ', ')`;
  const deduplicated = cte(
    'deduplicated',
    select(
      {
        id: parts.id,
        room: parts.room,
        rest: sql`CASE WHEN len(${pieces}) > 1 AND starts_with(${afterFirst}, ${pieces}[1])
          THEN ${afterFirst} ELSE ${parts.rest} END`,
      },
      sql`FROM ${parts}`,
    ),
  );
  const { rest } = deduplicated;
  const units = cte(
    'units',
    select(
      {
        ...columnsOf(deduplicated),
        unit: sql`coalesce(
          -- "Unit:APT 1", "Unit: 202"
          ${extract(rest, String.raw`\bUNIT:\s*(?:[A-Z]+\s+)?([A-Z0-9-]+)$`)},
          -- "#501", "APT 3", "Unit 8"
          ${extract(rest, String.raw`(?:#|\b(?:APT|UNIT|STE|SUITE)\b)\s*#?\s*([A-Z0-9-]+)$`)},
          -- "8027 LAKE OTIS, B"
          ${extract(rest, String.raw`,\s*([A-Z0-9-]{1,5})$`)},
          -- "3130 LARK ST 6", "1336 W 11TH AVE A"
          ${extract(
            rest,
            String.raw`\s(?:ST|AVE|RD|DR|LN|CIR|CT|LOOP|PL|WAY|BLVD|HWY|TER|TRL|PKWY|BAY)\s+([0-9]{1,4}[A-Z]?|[A-Z][0-9]?)$`,
          )}
        )`,
      },
      sql`FROM ${deduplicated}`,
    ),
  );
  const unitAtEnd = sql`${String.raw`(,?\s*UNIT:.*|,?\s*(#|\b(APT|UNIT|STE|SUITE)\b).*|,\s*[A-Z0-9-]{1,5}|\s+`}
    || coalesce(${units.unit}, '@') || ')$'`;
  return withCtes(
    [typed, abbreviated, parts, deduplicated, units],
    select(
      {
        id: units.id,
        street: sql`nullif(trim(regexp_replace(${units.rest}, ${unitAtEnd}, '')), '')`,
        unit: sql`nullif(ltrim(${units.unit}, '0'), '')`,
        room: units.room,
      },
      sql`FROM ${units}`,
    ),
  );
}

/** A listing's bedrooms as a number: 'Studio' is 0, '2 bedrooms' is 2, otherwise NULL. */
function bedroomsNumber(bedrooms: SQLWrapper): SQL {
  return sql`CASE WHEN ${bedrooms} = 'Studio' THEN 0 ELSE try_cast(split_part(${bedrooms}, ' ', 1) AS INTEGER) END`;
}

/** Whether a parcel's exemptions include the homeowner exemption. */
function hasHomeownerExemption(exemptionTypes: SQLWrapper): SQL {
  return sql`coalesce(${exemptionTypes} ILIKE ${`%${HOMEOWNER_EXEMPTION}%`}, false)`;
}

const orZero = (count: SQLWrapper): SQL => sql`coalesce(${count}, 0)`;
const orEmpty = (list: SQLWrapper): SQL => sql`coalesce(${list}, [])`;
const countWhere = (condition: SQLWrapper): SQL => sql`count(*) FILTER (WHERE ${condition})::INTEGER`;

// --------------------------------------------------------------------------
// Addresses

/**
 * Each registration's registered_address as a street, a unit designator and
 * a room. An address typed as a parcel id takes the parcel's address. An
 * address with no unit takes the unit the registration's earlier addresses
 * on the archived registration layer gave at the same street, when they agree.
 */
export const registrationAddresses = defineView(
  'registration_addresses',
  {
    registrationId: varchar('registration_id'),
    street: varchar('street'),
    unit: varchar('unit'),
    room: varchar('room'),
  },
  () => {
    const r = aliased(registrations, 'r');
    const p = aliased(propertyParcels, 'p');
    const current = subquery(
      'current_addresses',
      addressParts(
        select(
          {
            id: r.registrationId,
            address: sql`CASE WHEN regexp_full_match(trim(${r.registeredAddress}), '[0-9-]{11,14}')
              THEN coalesce(${p.parcelAddress}, ${r.registeredAddress})
              ELSE ${r.registeredAddress} END`,
          },
          sql`FROM ${r} LEFT JOIN ${p} ON ${p.parcelId} = replace(trim(${r.registeredAddress}), '-', '')`,
        ),
      ),
    );
    const c = cte(
      'current_parts',
      select(
        { registrationId: current.id, street: current.street, unit: current.unit, room: current.room },
        sql`FROM ${current}`,
      ),
    );
    const o = aliased(muniStrRegistrationObservations, 'o');
    const earlier = subquery(
      'earlier_addresses',
      addressParts(
        selectDistinct(
          { id: sql`${o.registrationId} || '|' || ${o.registeredAddress}`, address: o.registeredAddress },
          sql`FROM ${o} WHERE ${o.registeredAddress} IS NOT NULL`,
        ),
      ),
    );
    const e = cte(
      'earlier_parts',
      select(
        { registrationId: sql`split_part(${earlier.id}, '|', 1)`, street: earlier.street, unit: earlier.unit },
        sql`FROM ${earlier} WHERE ${earlier.unit} IS NOT NULL`,
      ),
    );
    return withCtes(
      [c, e],
      select(
        {
          registrationId: c.registrationId,
          street: c.street,
          unit: sql`coalesce(${c.unit}, (
            SELECT CASE WHEN count(DISTINCT ${e.unit}) = 1 THEN min(${e.unit}) END
            FROM ${e} WHERE ${e.registrationId} = ${c.registrationId} AND ${e.street} = ${c.street}
          ))`,
          room: c.room,
        },
        sql`FROM ${c}`,
      ),
    );
  },
  {
    comment:
      "One row per registration: registered_address as street, unit (the unit designator: APT 1, #501, Unit:COND 5B) and room (ROOM 4, Bedroom B), normalized so the parcel-record and typed styles of one address agree. An address typed as a parcel id takes property_parcels.parcel_address. With no unit, the unit of the registration's earlier addresses at the same street, when they agree.",
  },
);

/** Each parcel's parcel_address as a street and unit designator, normalized as registration_addresses is. */
export const parcelAddresses = defineView(
  'parcel_addresses',
  {
    parcelId: varchar('parcel_id'),
    street: varchar('street'),
    unit: varchar('unit'),
  },
  () => {
    const p = aliased(propertyParcels, 'p');
    const a = subquery('a', addressParts(select({ id: p.parcelId, address: p.parcelAddress }, sql`FROM ${p}`)));
    return select({ parcelId: a.id, street: a.street, unit: a.unit }, sql`FROM ${a}`);
  },
  {
    comment: 'One row per parcel: parcel_address as street and unit, normalized as registration_addresses is.',
  },
);

// --------------------------------------------------------------------------
// Combo listings

/**
 * Combo listings and the listings they cover, from the calendars: the rule
 * in docs/research/combo-listings. Same host, the combo bigger, the same
 * registration id or within 500 m; at most 2 nights the component is taken
 * while the combo is open; and 2 or more of the component's interior
 * not-available stretches repeated exactly by the combo, or the same
 * registration id, or a name that says it combines dwellings. A pair whose
 * component has a bigger such combo is dropped, unless its name says combo.
 */
export const listingComponents = defineView(
  'listing_components',
  {
    comboListingId: id('combo_listing_id'),
    componentListingId: id('component_listing_id'),
    sameRegistration: boolean('same_registration'),
    meters: doublePrecision('meters'),
    comboBedrooms: integer('combo_bedrooms'),
    componentBedrooms: integer('component_bedrooms'),
    comboNameSaysCombo: boolean('combo_name_says_combo'),
    violations: id('violations'),
    matchedStretches: id('matched_stretches'),
  },
  () => {
    const c = aliased(calendarCurrent, 'c');
    const nights = cte(
      'window_nights',
      select(
        {
          listingId: c.listingId,
          nightDate: c.nightDate,
          notAvailable: sql`NOT ${c.available}`,
          listingNight: sql`(${c.listingId}, ${c.nightDate})`,
        },
        sql`FROM ${c}
          WHERE ${c.nightDate} >= (SELECT ${latestScrapeDate.scrapeDate} FROM ${latestScrapeDate})
            AND ${c.listingId} IN (SELECT ${listingsActive.listingId} FROM ${listingsActive})`,
      ),
    );
    const bounds = cte(
      'bounds',
      select(
        { firstNight: sql`min(${nights.nightDate})`, lastNight: sql`max(${nights.nightDate})` },
        sql`FROM ${nights}`,
      ),
    );

    const changes = subquery(
      'changes',
      select(
        {
          ...columnsOf(nights),
          changed: sql`(${nights.notAvailable} IS DISTINCT FROM lag(${nights.notAvailable})
            OVER (PARTITION BY ${nights.listingId} ORDER BY ${nights.nightDate}))::INTEGER`,
        },
        sql`FROM ${nights}`,
      ),
    );
    const numbered = subquery(
      'numbered',
      select(
        {
          ...columnsOf(changes),
          stretchNo: sql`sum(${changes.changed}) OVER (PARTITION BY ${changes.listingId} ORDER BY ${changes.nightDate})`,
        },
        sql`FROM ${changes}`,
      ),
    );
    // Not-available stretches that neither start nor end the window.
    const stretches = cte(
      'stretches',
      select(
        {
          listingId: numbered.listingId,
          stretchStart: sql`min(${numbered.nightDate})`,
          stretchEnd: sql`max(${numbered.nightDate})`,
        },
        sql`FROM ${numbered} WHERE ${numbered.notAvailable}
          GROUP BY ${numbered.listingId}, ${numbered.stretchNo}
          HAVING min(${numbered.nightDate}) > (SELECT ${bounds.firstNight} FROM ${bounds})
            AND max(${numbered.nightDate}) < (SELECT ${bounds.lastNight} FROM ${bounds})`,
      ),
    );

    const l = aliased(listingsActive, 'l');
    const sized = cte(
      'sized',
      select(
        {
          listingId: l.listingId,
          hostId: l.hostId,
          name: l.name,
          registrationId: l.registrationId,
          locationLat: l.locationLat,
          locationLng: l.locationLng,
          bedrooms: sql`coalesce(${bedroomsNumber(l.bedrooms)}, 1)`,
        },
        sql`FROM ${l}`,
      ),
    );
    const combo = aliased(sized, 'combo');
    const component = aliased(sized, 'component');
    const saysCombo = String.raw`(?i)\bcombo\b|compound|full (duplex|house|building|home)|entire (duplex|building)|entire apts|whole house|both units|\d+[ -]units?\b|two units|adjoining|houses in 1|double house`;
    const samePlace = subquery(
      'same_host',
      select(
        {
          comboListingId: combo.listingId,
          componentListingId: component.listingId,
          sameRegistration: sql`coalesce(${combo.registrationId} = ${component.registrationId}, false)`,
          meters: sql`2 * 6371000 * asin(sqrt(
            pow(sin(radians(${component.locationLat} - ${combo.locationLat}) / 2), 2)
            + cos(radians(${combo.locationLat})) * cos(radians(${component.locationLat}))
              * pow(sin(radians(${component.locationLng} - ${combo.locationLng}) / 2), 2)
          ))`,
          comboBedrooms: combo.bedrooms,
          componentBedrooms: component.bedrooms,
          comboNameSaysCombo: sql`regexp_matches(${combo.name}, ${saysCombo})`,
        },
        sql`FROM ${combo} JOIN ${component}
          ON ${component.hostId} = ${combo.hostId}
            AND ${component.listingId} <> ${combo.listingId}
            AND ${combo.bedrooms} > ${component.bedrooms}`,
      ),
    );
    const pairs = cte(
      'pairs',
      select(
        columnsOf(samePlace),
        sql`FROM ${samePlace} WHERE ${samePlace.sameRegistration} OR ${samePlace.meters} <= 500`,
      ),
    );

    const comboNight = aliased(nights, 'combo_night');
    const componentNight = aliased(nights, 'component_night');
    const violations = cte(
      'violations',
      select(
        {
          comboListingId: pairs.comboListingId,
          componentListingId: pairs.componentListingId,
          violations: sql`count(*) FILTER (WHERE ${componentNight.notAvailable} AND NOT ${comboNight.notAvailable})`,
        },
        sql`FROM ${pairs}
          JOIN ${componentNight} ON ${componentNight.listingId} = ${pairs.componentListingId}
          JOIN ${comboNight} ON ${comboNight.listingNight} = (${pairs.comboListingId}, ${componentNight.nightDate})
          GROUP BY ${pairs.comboListingId}, ${pairs.componentListingId}`,
      ),
    );

    // Each stretch's nights and the night on each side of it.
    const around = subquery(
      'around',
      select(
        {
          ...columnsOf(stretches),
          nightDate: sql`unnest(generate_series(
            ${stretches.stretchStart} - 1, ${stretches.stretchEnd} + 1, INTERVAL 1 DAY
          ))::DATE`,
        },
        sql`FROM ${stretches}`,
      ),
    );
    const repeated = subquery(
      'repeated',
      select(
        {
          comboListingId: pairs.comboListingId,
          componentListingId: pairs.componentListingId,
          stretchStart: around.stretchStart,
        },
        sql`FROM ${pairs}
          JOIN ${around} ON ${around.listingId} = ${pairs.componentListingId}
          JOIN ${comboNight} ON ${comboNight.listingNight} = (${pairs.comboListingId}, ${around.nightDate})
          GROUP BY ${pairs.comboListingId}, ${pairs.componentListingId}, ${around.stretchStart}, ${around.stretchEnd}
          HAVING count(*) = ${around.stretchEnd} - ${around.stretchStart} + 3
            AND bool_and(${comboNight.notAvailable}
              = (${comboNight.nightDate} BETWEEN ${around.stretchStart} AND ${around.stretchEnd}))`,
      ),
    );
    const matched = cte(
      'matched',
      select(
        {
          comboListingId: repeated.comboListingId,
          componentListingId: repeated.componentListingId,
          matchedStretches: sql`count(*)`,
        },
        sql`FROM ${repeated} GROUP BY ${repeated.comboListingId}, ${repeated.componentListingId}`,
      ),
    );

    const isPair = (other: { comboListingId: SQLWrapper; componentListingId: SQLWrapper }) =>
      sql`${other.comboListingId} = ${pairs.comboListingId}
        AND ${other.componentListingId} = ${pairs.componentListingId}`;
    const strong = cte(
      'strong',
      select(
        { ...columnsOf(pairs), violations: violations.violations, matchedStretches: matched.matchedStretches },
        sql`FROM ${pairs}
          JOIN ${violations} ON ${isPair(violations)}
          JOIN ${matched} ON ${isPair(matched)}
          WHERE ${violations.violations} <= 2
            AND (${matched.matchedStretches} >= 2 OR ${pairs.sameRegistration} OR ${pairs.comboNameSaysCombo})`,
      ),
    );
    const ranked = subquery(
      'ranked',
      select(
        {
          ...columnsOf(strong),
          biggestComboBedrooms: sql`max(${strong.comboBedrooms}) OVER (PARTITION BY ${strong.componentListingId})`,
        },
        sql`FROM ${strong}`,
      ),
    );
    return withCtes(
      [nights, bounds, stretches, sized, pairs, violations, matched, strong],
      select(
        omit(columnsOf(ranked), 'biggestComboBedrooms'),
        sql`FROM ${ranked}
          WHERE ${ranked.comboNameSaysCombo} OR ${ranked.comboBedrooms} = ${ranked.biggestComboBedrooms}`,
      ),
    );
  },
  {
    comment:
      'Pairs of active listings where combo_listing_id covers component_listing_id, from the calendars: docs/research/combo-listings.',
  },
);

// --------------------------------------------------------------------------
// Identity and members

/** Every dwelling id, minted by a rule or created in curated/dwellings/dwellings.csv, with its identity when it was made. */
export const dwellingIdentities = defineView(
  'dwelling_identities',
  {
    dwellingId: varchar('dwelling_id'),
    createdOn: day('created_on'),
    createdBy: varchar('created_by'),
    street: varchar('street'),
    unit: varchar('unit'),
    parcelId: varchar('parcel_id'),
    note: varchar('note'),
    curated: boolean('curated'),
  },
  () => {
    const d = aliased(dwellingIds, 'd');
    const c = aliased(curatedDwellings, 'c');
    return unionAll(
      select(
        {
          dwellingId: d.dwellingId,
          createdOn: d.mintedOn,
          createdBy: d.mintedBy,
          street: d.street,
          unit: d.unit,
          parcelId: d.parcelId,
          note: sql`NULL::VARCHAR`,
          curated: sql`false`,
        },
        sql`FROM ${d}`,
      ),
      select({ ...columnsOf(c), curated: sql`true` }, sql`FROM ${c}`),
    );
  },
  {
    comment:
      'Every dwelling id: minted by a rule (dwelling_ids) or created by hand (curated_dwellings), with its street, unit and parcel when made.',
  },
);

/**
 * The dwelling each merged dwelling now resolves to, following chains of
 * merges. The latest merge of a dwelling holds; a merge into itself undoes
 * the earlier one.
 */
export const dwellingMergeTargets = defineView(
  'dwelling_merge_targets',
  {
    dwellingId: varchar('dwelling_id'),
    mergedInto: varchar('merged_into'),
  },
  () => {
    const m = aliased(curatedDwellingMerges, 'm');
    const latest = cte(
      'latest',
      select(
        { dwellingId: m.dwellingId, mergedInto: m.mergedInto },
        sql`FROM ${m} QUALIFY row_number() OVER (PARTITION BY ${m.dwellingId} ORDER BY ${m.seq} DESC) = 1`,
      ),
    );
    const active = cte(
      'active',
      select(columnsOf(latest), sql`FROM ${latest} WHERE ${latest.mergedInto} <> ${latest.dwellingId}`),
    );
    const chain = recursiveCte(
      'chain',
      select({ dwellingId: active.dwellingId, target: active.mergedInto, depth: sql`1` }, sql`FROM ${active}`),
      unionAll,
      (self) =>
        select(
          { dwellingId: self.dwellingId, target: active.mergedInto, depth: sql`${self.depth} + 1` },
          sql`FROM ${self} JOIN ${active} ON ${active.dwellingId} = ${self.target} WHERE ${self.depth} < 20`,
        ),
    );
    return withCtes(
      [latest, active, chain],
      select(
        { dwellingId: chain.dwellingId, mergedInto: sql`arg_max(${chain.target}, ${chain.depth})` },
        sql`FROM ${chain} GROUP BY ${chain.dwellingId}`,
      ),
    );
  },
  { comment: 'Each merged dwelling and the dwelling it resolves to, through chains of merges.' },
);

/** The decisions that hold: the latest for each record and dwelling. */
export const dwellingDecisions = defineView(
  'dwelling_decisions',
  {
    seq: integer('seq'),
    decidedOn: day('decided_on'),
    decidedBy: varchar('decided_by'),
    source: varchar('source'),
    sourceId: varchar('source_id'),
    verdict: varchar('verdict'),
    dwellingId: varchar('dwelling_id'),
    room: varchar('room'),
    note: varchar('note'),
  },
  () => {
    const d = aliased(curatedDwellingDecisions, 'd');
    return select(
      columnsOf(d),
      sql`FROM ${d} QUALIFY row_number() OVER (
        PARTITION BY ${d.source}, ${d.sourceId}, ${d.dwellingId} ORDER BY ${d.seq} DESC
      ) = 1`,
    );
  },
  { comment: 'The latest decision in curated_dwelling_decisions for each record and dwelling.' },
);

/**
 * The step the views below share, over all three kinds of record: read
 * `dwelling_listings` and `dwelling_registrations` for a dwelling's listings
 * and registrations, and `dwellings.parcel_id` for its parcel. A parcel's rows
 * here are only what the Muni's count of living units says.
 *
 * Each record's place in dwellings, after decisions and merges. A record with
 * an 'is' decision is in the dwellings its decisions say and no others, except
 * a parcel, which also keeps its rules' dwellings: a parcel is each of the
 * dwellings on it. Any other record is where its rules put it, less any
 * dwelling an 'is_not' decision takes it out of. Of the rules, the one that
 * finds a listing's dwellings from its components (combo) holds over the
 * registration it prints, and either over a dwelling of its own (unlinked).
 * dwelling_id is after merges; assigned_dwelling_id before. record_dwellings
 * is how many dwellings the record is in: above 1 for a listing that rents
 * out several together, and then what the listing says is no one dwelling's.
 */
export const dwellingMembers = defineView(
  'dwelling_members',
  {
    dwellingId: varchar('dwelling_id'),
    assignedDwellingId: varchar('assigned_dwelling_id'),
    source: varchar('source'),
    sourceId: varchar('source_id'),
    recordDwellings: integer('record_dwellings'),
    room: varchar('room'),
    rule: varchar('rule'),
    since: day('since'),
    decidedBy: varchar('decided_by'),
    evidence: varchar('evidence'),
  },
  () => {
    const d = cte('decided', select(columnsOf(dwellingDecisions), sql`FROM ${dwellingDecisions}`));
    const a = aliased(dwellingAssignments, 'a');
    const rank = sql`CASE WHEN ${a.rule} IN (${COMBO_RULES}) THEN 1 WHEN ${a.rule} = ${UNLINKED_RULE} THEN 3 ELSE 2 END`;
    const r = cte(
      'rule_rows',
      select(
        columnsOf(a),
        sql`FROM ${a} WHERE ${a.endedOn} IS NULL AND NOT EXISTS (
          SELECT 1 FROM ${d}
          WHERE ${d.source} = ${a.source} AND ${d.sourceId} = ${a.sourceId}
            AND (${d.dwellingId} = ${a.dwellingId} OR (${d.verdict} = 'is' AND ${a.source} <> 'parcel'))
        )
        QUALIFY ${rank} = min(${rank}) OVER (PARTITION BY ${a.source}, ${a.sourceId})`,
      ),
    );
    const p = cte(
      'placed',
      unionAll(
        select(
          {
            source: r.source,
            sourceId: r.sourceId,
            dwellingId: r.dwellingId,
            room: r.room,
            rule: r.rule,
            since: r.assignedOn,
            decidedBy: sql`NULL::VARCHAR`,
            evidence: r.evidence,
          },
          sql`FROM ${r}`,
        ),
        select(
          {
            source: d.source,
            sourceId: d.sourceId,
            dwellingId: d.dwellingId,
            room: d.room,
            rule: sql`'decision'`,
            since: d.decidedOn,
            decidedBy: d.decidedBy,
            evidence: d.note,
          },
          sql`FROM ${d} WHERE ${d.verdict} = 'is'`,
        ),
      ),
    );
    const m = aliased(dwellingMergeTargets, 'm');
    const dwellingId = sql`coalesce(${m.mergedInto}, ${p.dwellingId})`;
    const merged = cte(
      'merged',
      select(
        { ...columnsOf(p), dwellingId, assignedDwellingId: p.dwellingId },
        sql`FROM ${p} LEFT JOIN ${m} ON ${m.dwellingId} = ${p.dwellingId}
          QUALIFY row_number() OVER (
            PARTITION BY ${dwellingId}, ${p.source}, ${p.sourceId} ORDER BY ${p.since} DESC
          ) = 1`,
      ),
    );
    return withCtes(
      [d, r, p, merged],
      select(
        {
          ...columnsOf(merged),
          recordDwellings: sql`(count(*) OVER (PARTITION BY ${merged.source}, ${merged.sourceId}))::INTEGER`,
        },
        sql`FROM ${merged}`,
      ),
    );
  },
  {
    comment:
      "A step other views share; read dwelling_listings, dwelling_registrations and dwellings.parcel_id instead. One row per record (parcel, registration, listing) and dwelling it belongs to, after decisions and merges. record_dwellings: how many dwellings the record is in. rule: the rule that placed it, or decision. A parcel's rows are what the Muni's count of living units says, before corrections.",
  },
);

/** The dwellings each listing rents out. Several rows for a listing of several dwellings together. */
export const dwellingListings = defineView(
  'dwelling_listings',
  {
    dwellingId: varchar('dwelling_id'),
    listingId: id('listing_id'),
    dwellingsInListing: integer('dwellings_in_listing'),
    room: varchar('room'),
    rule: varchar('rule'),
    since: day('since'),
    decidedBy: varchar('decided_by'),
    evidence: varchar('evidence'),
  },
  () => {
    const m = aliased(dwellingMembers, 'm');
    return select(
      {
        dwellingId: m.dwellingId,
        listingId: sql`${m.sourceId}::BIGINT`,
        dwellingsInListing: m.recordDwellings,
        room: m.room,
        rule: m.rule,
        since: m.since,
        decidedBy: m.decidedBy,
        evidence: m.evidence,
      },
      sql`FROM ${m} WHERE ${m.source} = 'listing'`,
    );
  },
  {
    comment:
      'One row per dwelling and listing that rents it out, or a room in it, active or not. dwellings_in_listing: how many dwellings the listing rents out together; 1 for a listing of this dwelling alone. room: the room, when its registration names one. rule: the rule that linked them, or decision. evidence: what the rule matched on, or the note on the decision.',
  },
);

/** The dwelling each registration is for. */
export const dwellingRegistrations = defineView(
  'dwelling_registrations',
  {
    dwellingId: varchar('dwelling_id'),
    registrationId: varchar('registration_id'),
    room: varchar('room'),
    rule: varchar('rule'),
    since: day('since'),
    decidedBy: varchar('decided_by'),
    evidence: varchar('evidence'),
  },
  () => {
    const m = aliased(dwellingMembers, 'm');
    return select(
      {
        dwellingId: m.dwellingId,
        registrationId: m.sourceId,
        room: m.room,
        rule: m.rule,
        since: m.since,
        decidedBy: m.decidedBy,
        evidence: m.evidence,
      },
      sql`FROM ${m} WHERE ${m.source} = 'registration'`,
    );
  },
  {
    comment:
      'One row per dwelling and registration for it, or for a room in it, active or not. room: the room its address names. rule: the rule that linked them, or decision. evidence: what the rule matched on, or the note on the decision.',
  },
);

// --------------------------------------------------------------------------
// Dwellings

/**
 * One row per dwelling that is not merged into another and has members or
 * was created by hand: its identity, with corrections applied, and what its
 * members say. Owners belong to the parcel, which may hold other dwellings.
 * listing_ids has every active listing that rents it out; bedrooms and the
 * counts of listings are from those of it alone.
 * counted_only: nothing but the Muni's count of living units says it exists,
 * so on a parcel with several, which of them it is is not known.
 */
export const dwellings = defineView(
  'dwellings',
  {
    dwellingId: varchar('dwelling_id'),
    address: varchar('address'),
    street: varchar('street'),
    unit: varchar('unit'),
    parcelId: varchar('parcel_id'),
    communityCouncil: varchar('community_council'),
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    strStatus: varchar('str_status'),
    bedrooms: integer('bedrooms'),
    registrationIds: varcharList('registration_ids'),
    activeRegistrationIds: varcharList('active_registration_ids'),
    roomRegistrations: integer('room_registrations'),
    listingIds: idList('listing_ids'),
    entireHomeListings: integer('entire_home_listings'),
    roomListings: integer('room_listings'),
    hostIds: idList('host_ids'),
    parcelType: varchar('parcel_type'),
    parcelLivingUnits: integer('parcel_living_units'),
    countedOnly: boolean('counted_only'),
    landUse: varchar('land_use'),
    zoningDistrict: varchar('zoning_district'),
    appraisedTotalValue: doublePrecision('appraised_total_value'),
    ownerName: varchar('owner_name'),
    ownerMailingAddress: varchar('owner_mailing_address'),
    ownerMailOutsideAlaska: boolean('owner_mail_outside_alaska'),
    hasHomeownerExemption: boolean('has_homeowner_exemption'),
    ownerEntityIds: varcharList('owner_entity_ids'),
    registrantEntityIds: varcharList('registrant_entity_ids'),
    hostEntityIds: varcharList('host_entity_ids'),
    createdOn: day('created_on'),
    createdBy: varchar('created_by'),
    correctedFields: varcharList('corrected_fields'),
    note: varchar('note'),
  },
  () => {
    const m = cte('members', select(columnsOf(dwellingMembers), sql`FROM ${dwellingMembers}`));

    const f = aliased(curatedDwellingCorrections, 'f');
    const corrections = cte(
      'corrections',
      select(
        { dwellingId: f.dwellingId, field: f.field, value: sql`nullif(${f.value}, '')` },
        sql`FROM ${f}
          QUALIFY row_number() OVER (PARTITION BY ${f.dwellingId}, ${f.field} ORDER BY ${f.seq} DESC) = 1`,
      ),
    );
    const corrected = (field: DwellingCorrectableField) =>
      sql`max(${corrections.value}) FILTER (WHERE ${corrections.field} = ${field})`;
    const c = cte(
      'corrected',
      select(
        {
          dwellingId: corrections.dwellingId,
          street: corrected('street'),
          unit: corrected('unit'),
          parcelId: corrected('parcel_id'),
          bedrooms: corrected('bedrooms'),
          fields: sql`list(${corrections.field} ORDER BY ${corrections.field})`,
        },
        sql`FROM ${corrections} GROUP BY ${corrections.dwellingId}`,
      ),
    );

    const reg = aliased(registrations, 'reg');
    const a = aliased(registrationAddresses, 'a');
    const registrationIds = sql`list(${reg.registrationId} ORDER BY ${reg.registrationId})`;
    const whereGeocoded = (value: SQLWrapper) => sql`arg_max(${value}, ${reg.geocodedLat} IS NOT NULL)`;
    const r = cte(
      'regs',
      select(
        {
          dwellingId: m.dwellingId,
          registrationIds,
          activeRegistrationIds: orEmpty(sql`${registrationIds} FILTER (WHERE ${reg.isActive})`),
          roomRegistrations: countWhere(sql`${m.room} IS NOT NULL AND ${reg.isActive}`),
          parcelId: sql`mode(${reg.parcelId})`,
          streets: sql`list(DISTINCT ${a.street}) FILTER (WHERE ${a.street} IS NOT NULL)`,
          units: sql`list(DISTINCT ${a.unit}) FILTER (WHERE ${a.unit} IS NOT NULL)`,
          communityCouncil: whereGeocoded(reg.communityCouncil),
          lat: whereGeocoded(reg.geocodedLat),
          lng: whereGeocoded(reg.geocodedLng),
        },
        sql`FROM ${m}
          JOIN ${reg} ON ${reg.registrationId} = ${m.sourceId}
          LEFT JOIN ${a} ON ${a.registrationId} = ${m.sourceId}
          WHERE ${m.source} = 'registration'
          GROUP BY ${m.dwellingId}`,
      ),
    );

    const listing = aliased(listingsActive, 'listing');
    const listingIds = sql`list(${listing.listingId} ORDER BY ${listing.listingId})`;
    // What a listing of several dwellings says is no one dwelling's.
    const isAlone = sql`${m.recordDwellings} = 1`;
    const isEntireHome = sql`${isAlone} AND ${listing.listingType} = 'entire_home'`;
    const whereExact = (value: SQLWrapper) =>
      sql`arg_max(${value}, ${listing.locationIsExact}) FILTER (WHERE ${listing.locationIsExact})`;
    const l = cte(
      'lists',
      select(
        {
          dwellingId: m.dwellingId,
          listingIds,
          sharedListings: countWhere(sql`NOT (${isAlone})`),
          entireHomeListings: countWhere(isEntireHome),
          roomListings: countWhere(sql`${isAlone} AND ${listing.listingType} <> 'entire_home'`),
          bedrooms: sql`mode(${bedroomsNumber(listing.bedrooms)}) FILTER (WHERE ${isEntireHome})`,
          hostIds: sql`list(DISTINCT ${listing.hostId})`,
          exactLat: whereExact(listing.locationLat),
          exactLng: whereExact(listing.locationLng),
          lat: sql`any_value(${listing.locationLat})`,
          lng: sql`any_value(${listing.locationLng})`,
        },
        sql`FROM ${m} JOIN ${listing} ON ${listing.listingId}::VARCHAR = ${m.sourceId}
          WHERE ${m.source} = 'listing' GROUP BY ${m.dwellingId}`,
      ),
    );

    const pm = cte(
      'parcel_members',
      select(
        { dwellingId: m.dwellingId, parcelId: sql`min(${m.sourceId})` },
        sql`FROM ${m} WHERE ${m.source} = 'parcel' GROUP BY ${m.dwellingId}`,
      ),
    );

    const known = cte(
      'known',
      selectDistinct(
        { dwellingId: m.dwellingId },
        sql`FROM ${m} WHERE ${m.source} <> 'parcel' OR ${m.rule} = 'decision'`,
      ),
    );

    const i = aliased(dwellingIdentities, 'i');
    const t = aliased(dwellingMergeTargets, 't');
    const core = cte(
      'core',
      select(
        {
          dwellingId: i.dwellingId,
          createdOn: i.createdOn,
          createdBy: i.createdBy,
          street: sql`coalesce(${c.street}, ${i.street}, CASE WHEN len(${r.streets}) = 1 THEN ${r.streets}[1] END)`,
          unit: sql`coalesce(${c.unit}, ${i.unit}, CASE WHEN len(${r.units}) = 1 THEN ${r.units}[1] END)`,
          parcelId: sql`coalesce(${c.parcelId}, ${i.parcelId}, ${pm.parcelId}, ${r.parcelId})`,
          registrationCommunityCouncil: r.communityCouncil,
          lat: sql`coalesce(${r.lat}, ${l.exactLat})`,
          lng: sql`coalesce(${r.lng}, ${l.exactLng})`,
          listingLat: l.lat,
          listingLng: l.lng,
          registrationIds: orEmpty(r.registrationIds),
          activeRegistrationIds: orEmpty(r.activeRegistrationIds),
          roomRegistrations: orZero(r.roomRegistrations),
          listingIds: orEmpty(l.listingIds),
          sharedListings: orZero(l.sharedListings),
          entireHomeListings: orZero(l.entireHomeListings),
          roomListings: orZero(l.roomListings),
          bedrooms: sql`coalesce(try_cast(${c.bedrooms} AS INTEGER), ${l.bedrooms})`,
          hostIds: orEmpty(l.hostIds),
          countedOnly: sql`NOT ${i.curated} AND ${c.dwellingId} IS NULL AND ${known.dwellingId} IS NULL`,
          correctedFields: orEmpty(c.fields),
          note: i.note,
        },
        sql`FROM ${i}
          LEFT JOIN ${c} ON ${c.dwellingId} = ${i.dwellingId}
          LEFT JOIN ${r} ON ${r.dwellingId} = ${i.dwellingId}
          LEFT JOIN ${l} ON ${l.dwellingId} = ${i.dwellingId}
          LEFT JOIN ${pm} ON ${pm.dwellingId} = ${i.dwellingId}
          LEFT JOIN ${known} ON ${known.dwellingId} = ${i.dwellingId}
          WHERE ${i.dwellingId} NOT IN (SELECT ${t.dwellingId} FROM ${t})
            AND (${i.curated} OR ${i.dwellingId} IN (SELECT ${m.dwellingId} FROM ${m}))`,
      ),
    );

    const links = cte('links', select(columnsOf(entityMentionLinks), sql`FROM ${entityMentionLinks}`));
    const link = { dwellingId: core.dwellingId, role: links.role, entityId: links.entityId };
    const coreRegistrations = subquery(
      'core_registrations',
      select({ dwellingId: core.dwellingId, recordKey: sql`unnest(${core.registrationIds})` }, sql`FROM ${core}`),
    );
    const coreHosts = subquery(
      'core_hosts',
      select({ dwellingId: core.dwellingId, recordKey: sql`unnest(${core.hostIds})::VARCHAR` }, sql`FROM ${core}`),
    );
    const x = subquery(
      'dwelling_links',
      unionAll(
        select(
          link,
          sql`FROM ${core} JOIN ${links}
            ON ${links.source} = 'property_parcels' AND ${links.recordKey} = ${core.parcelId}`,
        ),
        select(
          { ...link, dwellingId: coreRegistrations.dwellingId },
          sql`FROM ${coreRegistrations} JOIN ${links}
            ON ${links.source} = 'registrations' AND ${links.recordKey} = ${coreRegistrations.recordKey}`,
        ),
        select(
          { ...link, dwellingId: coreHosts.dwellingId },
          sql`FROM ${coreHosts} JOIN ${links}
            ON ${links.source} = 'hosts' AND ${links.recordKey} = ${coreHosts.recordKey}`,
        ),
      ),
    );
    const entityIdsOf = (role: string) =>
      sql`list(DISTINCT ${x.entityId} ORDER BY ${x.entityId}) FILTER (WHERE ${x.role} = ${role})`;
    const e = cte(
      'entity_ids',
      select(
        {
          dwellingId: x.dwellingId,
          ownerEntityIds: entityIdsOf('owner'),
          registrantEntityIds: entityIdsOf('registrant'),
          hostEntityIds: entityIdsOf('host'),
        },
        sql`FROM ${x} GROUP BY ${x.dwellingId}`,
      ),
    );

    const p = aliased(propertyParcels, 'p');
    const pa = aliased(parcelAddresses, 'pa');
    // Where the dwelling's own street is not known, its parcel's.
    const street = sql`coalesce(${core.street}, ${pa.street})`;
    return withCtes(
      [m, corrections, c, r, l, pm, known, core, links, e],
      select(
        {
          ...omit(columnsOf(core), 'registrationCommunityCouncil', 'sharedListings', 'listingLat', 'listingLng'),
          street,
          address: sql`${street} || coalesce(' #' || ${core.unit}, '')`,
          communityCouncil: sql`coalesce(${p.communityCouncil}, ${core.registrationCommunityCouncil})`,
          lat: sql`coalesce(${core.lat}, ${p.centroidLat}, ${core.listingLat})`,
          lng: sql`coalesce(${core.lng}, ${p.centroidLon}, ${core.listingLng})`,
          strStatus: sql`CASE
            WHEN ${core.entireHomeListings} > 0 OR ${core.sharedListings} > 0 THEN 'listed_whole'
            WHEN ${core.roomListings} > 0 THEN 'listed_rooms'
            WHEN len(${core.activeRegistrationIds}) > 0 THEN 'registered'
            ELSE 'none'
          END`,
          parcelType: p.parcelType,
          parcelLivingUnits: livingUnits(p),
          landUse: p.landUse,
          zoningDistrict: p.zoningDistrict,
          appraisedTotalValue: p.appraisedTotalValue,
          ownerName: p.ownerName,
          ownerMailingAddress: sql`concat_ws(', ', ${p.ownerAddress}, ${p.ownerCity},
            concat_ws(' ', ${p.ownerState}, nullif(rtrim(trim(${p.ownerZip}), '-'), '')))`,
          ownerMailOutsideAlaska: sql`${p.parcelId} IS NOT NULL
            AND upper(trim(${p.ownerState})) IS DISTINCT FROM 'AK'`,
          hasHomeownerExemption: hasHomeownerExemption(p.exemptionTypesAll),
          ownerEntityIds: orEmpty(e.ownerEntityIds),
          registrantEntityIds: orEmpty(e.registrantEntityIds),
          hostEntityIds: orEmpty(e.hostEntityIds),
        },
        sql`FROM ${core}
          LEFT JOIN ${p} ON ${p.parcelId} = ${core.parcelId}
          LEFT JOIN ${pa} ON ${pa.parcelId} = ${core.parcelId}
          LEFT JOIN ${e} ON ${e.dwellingId} = ${core.dwellingId}`,
      ),
    );
  },
  {
    comment:
      "One row per dwelling not merged into another, with members or created by hand: its address and parcel with corrections applied, its members, its STR status (listed_whole, listed_rooms, registered, none), listing_ids, every active listing that rents it out, alone or together with other dwellings, bedrooms and listing counts from the listings of it alone, its parcel's facts and owner of record, and the entities linked to its owner, registrants and hosts. counted_only: nothing but the Muni's count of living units says it exists, so on a parcel with several, which of them it is is not known.",
  },
);

/**
 * Each dwelling id that dwellings does not show, and the dwelling to show in
 * its place: the one it was merged into (reason merged), or the one most of
 * its last registrations and listings now belong to (emptied). A dwelling only
 * its parcel's count said existed is retired when the count goes down: nothing
 * says which dwelling it was, so redirect_to is NULL and parcel_id has the
 * parcel.
 */
export const dwellingRedirects = defineView(
  'dwelling_redirects',
  {
    dwellingId: varchar('dwelling_id'),
    redirectTo: varchar('redirect_to'),
    reason: varchar('reason'),
    parcelId: varchar('parcel_id'),
  },
  () => {
    const i = aliased(dwellingIdentities, 'i');
    const g = cte(
      'gone',
      select(
        { dwellingId: i.dwellingId, parcelId: i.parcelId },
        sql`FROM ${i} WHERE ${i.dwellingId} NOT IN (SELECT ${dwellings.dwellingId} FROM ${dwellings})`,
      ),
    );
    const a = aliased(dwellingAssignments, 'a');
    const l = cte(
      'last_members',
      select(
        { dwellingId: a.dwellingId, source: a.source, sourceId: a.sourceId },
        sql`FROM ${a}
          WHERE ${a.dwellingId} IN (SELECT ${g.dwellingId} FROM ${g}) AND ${a.source} <> 'parcel'
          QUALIFY ${a.endedOn} = max(${a.endedOn}) OVER (PARTITION BY ${a.dwellingId})`,
      ),
    );
    const m = aliased(dwellingMembers, 'm');
    const n = cte(
      'now_in',
      select(
        { dwellingId: l.dwellingId, redirectTo: sql`mode(${m.dwellingId})` },
        sql`FROM ${l}
          JOIN ${m} ON ${m.source} = ${l.source} AND ${m.sourceId} = ${l.sourceId} AND ${m.recordDwellings} = 1
          GROUP BY ${l.dwellingId}`,
      ),
    );
    const t = aliased(dwellingMergeTargets, 't');
    return withCtes(
      [g, l, n],
      select(
        {
          dwellingId: g.dwellingId,
          redirectTo: sql`coalesce(${t.mergedInto}, ${n.redirectTo})`,
          reason: sql`CASE WHEN ${t.mergedInto} IS NOT NULL THEN 'merged'
            WHEN ${n.redirectTo} IS NULL AND ${g.dwellingId} IN (SELECT ${a.dwellingId} FROM ${a} WHERE ${a.source} = 'parcel') THEN 'retired'
            ELSE 'emptied' END`,
          parcelId: g.parcelId,
        },
        sql`FROM ${g}
          LEFT JOIN ${t} ON ${t.dwellingId} = ${g.dwellingId}
          LEFT JOIN ${n} ON ${n.dwellingId} = ${g.dwellingId}`,
      ),
    );
  },
  {
    comment:
      'One row per dwelling id dwellings does not show: redirect_to is the dwelling it was merged into (reason merged) or where most of its last registrations and listings now are (emptied). A dwelling is retired when only the parcel said it existed and the Muni counts fewer living units there: no redirect_to, and parcel_id has the parcel.',
  },
);

/** How many of a group's dwellings have each STR status. */
function strStatusCounts(strStatus: SQLWrapper) {
  return {
    listedWhole: countWhere(sql`${strStatus} = 'listed_whole'`),
    listedRooms: countWhere(sql`${strStatus} = 'listed_rooms'`),
    registeredOnly: countWhere(sql`${strStatus} = 'registered'`),
  };
}

/**
 * Every parcel with its living units and the dwellings on it.
 * dwellings_counted_only is how many of them nothing but the count says
 * exist. dwellings_unidentified is how many living units have no dwelling,
 * which on a residential parcel is none once the assign step has run;
 * dwellings_over is how many more dwellings it holds than living units.
 */
export const parcelDwellings = defineView(
  'parcel_dwellings',
  {
    parcelId: varchar('parcel_id'),
    parcelAddress: varchar('parcel_address'),
    parcelType: varchar('parcel_type'),
    communityCouncil: varchar('community_council'),
    livingUnits: integer('living_units'),
    hasHomeownerExemption: boolean('has_homeowner_exemption'),
    dwellings: integer('dwellings'),
    dwellingsCountedOnly: integer('dwellings_counted_only'),
    listedWhole: integer('listed_whole'),
    listedRooms: integer('listed_rooms'),
    registeredOnly: integer('registered_only'),
    dwellingsUnidentified: integer('dwellings_unidentified'),
    dwellingsOver: integer('dwellings_over'),
    dwellingIds: varcharList('dwelling_ids'),
  },
  () => {
    const w = aliased(dwellings, 'w');
    const d = cte(
      'd',
      select(
        {
          parcelId: w.parcelId,
          dwellings: sql`count(*)::INTEGER`,
          dwellingsCountedOnly: countWhere(w.countedOnly),
          ...strStatusCounts(w.strStatus),
          dwellingIds: sql`list(${w.dwellingId} ORDER BY ${w.dwellingId})`,
        },
        sql`FROM ${w} WHERE ${w.parcelId} IS NOT NULL GROUP BY ${w.parcelId}`,
      ),
    );
    const p = aliased(propertyParcels, 'p');
    const units = livingUnits(p);
    return withCtes(
      [d],
      select(
        {
          parcelId: p.parcelId,
          parcelAddress: p.parcelAddress,
          parcelType: p.parcelType,
          communityCouncil: p.communityCouncil,
          livingUnits: units,
          hasHomeownerExemption: hasHomeownerExemption(p.exemptionTypesAll),
          dwellings: orZero(d.dwellings),
          dwellingsCountedOnly: orZero(d.dwellingsCountedOnly),
          listedWhole: orZero(d.listedWhole),
          listedRooms: orZero(d.listedRooms),
          registeredOnly: orZero(d.registeredOnly),
          dwellingsUnidentified: sql`greatest(${orZero(units)} - ${orZero(d.dwellings)}, 0)`,
          dwellingsOver: sql`greatest(${orZero(d.dwellings)} - ${orZero(units)}, 0)`,
          dwellingIds: orEmpty(d.dwellingIds),
        },
        sql`FROM ${p} LEFT JOIN ${d} ON ${d.parcelId} = ${p.parcelId}`,
      ),
    );
  },
  {
    comment:
      "One row per parcel: living units, homeowner exemption, the dwellings on it by STR status, how many of them only the Muni's count says exist (dwellings_counted_only), and how many living units have no dwelling (dwellings_unidentified).",
  },
);

/**
 * Dwellings by community council. living_units is the parcels' count. The STR
 * columns count dwellings by their own council, so a dwelling known only
 * from a listing is counted where its coordinate's registration or parcel
 * puts it. owner_occupied counts single-unit parcels with the homeowner
 * exemption.
 */
export const councilHousing = defineView(
  'council_housing',
  {
    communityCouncil: varchar('community_council'),
    livingUnits: integer('living_units'),
    ownerOccupied: integer('owner_occupied'),
    listedWhole: integer('listed_whole'),
    listedRooms: integer('listed_rooms'),
    registeredOnly: integer('registered_only'),
    shareListedWhole: doublePrecision('share_listed_whole'),
  },
  () => {
    const p = aliased(parcelDwellings, 'p');
    const h = cte(
      'parcel_counts',
      select(
        {
          communityCouncil: p.communityCouncil,
          livingUnits: sql`sum(${p.livingUnits})::INTEGER`,
          ownerOccupied: countWhere(sql`${p.livingUnits} = 1 AND ${p.hasHomeownerExemption}`),
        },
        sql`FROM ${p} GROUP BY ${p.communityCouncil}`,
      ),
    );
    const d = aliased(dwellings, 'd');
    const s = cte(
      'str_counts',
      select(
        { communityCouncil: d.communityCouncil, ...strStatusCounts(d.strStatus) },
        sql`FROM ${d} GROUP BY ${d.communityCouncil}`,
      ),
    );
    return withCtes(
      [h, s],
      select(
        {
          communityCouncil: sql`coalesce(${h.communityCouncil}, ${s.communityCouncil})`,
          livingUnits: orZero(h.livingUnits),
          ownerOccupied: orZero(h.ownerOccupied),
          listedWhole: orZero(s.listedWhole),
          listedRooms: orZero(s.listedRooms),
          registeredOnly: orZero(s.registeredOnly),
          shareListedWhole: sql`round(${orZero(s.listedWhole)} / nullif(${h.livingUnits}, 0), 4)`,
        },
        sql`FROM ${h} FULL JOIN ${s} ON ${s.communityCouncil} = ${h.communityCouncil}`,
      ),
    );
  },
  {
    comment:
      'Dwellings by community council: living units on parcels, owner-occupied single-unit parcels, and STR dwellings listed whole, by room, or registered only.',
  },
);

// --------------------------------------------------------------------------
// Review and history

/**
 * Dwellings the rules may have got wrong, for review. kind:
 *   parcel_over: a parcel holds more dwellings than its living units.
 *   several_whole_listings: a dwelling with several active entire-home listings.
 *   registration_elsewhere: a member registration whose parcel, or whose
 *     street and unit when the dwelling has no parcel, is no longer the dwelling's.
 *   listing_only: a dwelling known only from a listing with no registration.
 */
export const dwellingConflicts = defineView(
  'dwelling_conflicts',
  {
    kind: varchar('kind'),
    dwellingId: varchar('dwelling_id'),
    detail: varchar('detail'),
  },
  () => {
    const d = cte('d', select(columnsOf(dwellings), sql`FROM ${dwellings}`));
    const p = aliased(parcelDwellings, 'p');
    const m = aliased(dwellingMembers, 'm');
    const r = aliased(registrations, 'r');
    const a = aliased(registrationAddresses, 'a');
    return withCtes(
      [d],
      unionAll(
        select(
          {
            kind: sql`'parcel_over'`,
            dwellingId: unnest(p.dwellingIds),
            detail: sql`${p.dwellings} || ' dwellings on parcel ' || ${p.parcelId} || ' with '
              || ${orZero(p.livingUnits)} || ' living units'`,
          },
          sql`FROM ${p} WHERE ${p.dwellingsOver} > 0`,
        ),
        select(
          {
            kind: sql`'several_whole_listings'`,
            dwellingId: d.dwellingId,
            detail: sql`${d.entireHomeListings} || ' active entire-home listings'`,
          },
          sql`FROM ${d} WHERE ${d.entireHomeListings} > 1`,
        ),
        select(
          {
            kind: sql`'registration_elsewhere'`,
            dwellingId: d.dwellingId,
            detail: sql`${r.registrationId} || ' is now at ' || coalesce(${r.registeredAddress}, 'no address')`,
          },
          sql`FROM ${d}
            JOIN ${m} ON ${m.dwellingId} = ${d.dwellingId} AND ${m.source} = 'registration'
            JOIN ${r} ON ${r.registrationId} = ${m.sourceId}
            JOIN ${a} ON ${a.registrationId} = ${m.sourceId}
            WHERE CASE
              WHEN ${d.parcelId} IS NOT NULL AND ${r.parcelId} IS NOT NULL THEN ${d.parcelId} <> ${r.parcelId}
              WHEN ${d.parcelId} IS NULL THEN ${d.street} IS DISTINCT FROM ${a.street}
                OR (${a.unit} IS NOT NULL AND ${d.unit} IS DISTINCT FROM ${a.unit})
              ELSE false END`,
        ),
        select(
          {
            kind: sql`'listing_only'`,
            dwellingId: d.dwellingId,
            detail: sql`'known only from listing ' || ${d.listingIds}[1]`,
          },
          sql`FROM ${d}
            WHERE len(${d.registrationIds}) = 0 AND ${d.parcelId} IS NULL AND len(${d.listingIds}) > 0`,
        ),
      ),
    );
  },
  {
    comment:
      'Dwellings to review: kind parcel_over, several_whole_listings, registration_elsewhere or listing_only, with a detail.',
  },
);

/**
 * A dwelling's history, one row per event, with the events of the dwellings
 * merged into it (recorded_dwelling_id names the one an event was recorded on): when it was made, when a record
 * joined or left it by a rule, decisions, corrections and merges, and each change of address
 * the Muni published for a member registration.
 */
export const dwellingHistory = defineView(
  'dwelling_history',
  {
    dwellingId: varchar('dwelling_id'),
    recordedDwellingId: varchar('recorded_dwelling_id'),
    onDate: day('on_date'),
    event: varchar('event'),
    actor: varchar('actor'),
    detail: varchar('detail'),
  },
  () => {
    const i = aliased(dwellingIdentities, 'i');
    const a = aliased(dwellingAssignments, 'a');
    const decision = aliased(curatedDwellingDecisions, 'decision');
    const correction = aliased(curatedDwellingCorrections, 'correction');
    const merge = aliased(curatedDwellingMerges, 'merge');
    const withNote = (detail: SQL, note: SQLWrapper) => sql`${detail} || coalesce(': ' || ${note}, '')`;
    const assigned = sql`${a.source} || ' ' || ${a.sourceId}`;

    // Every address the Muni has published for a registration, with when.
    const p = aliased(muniLicensePageReads, 'p');
    const issuance = unnested('issuance', p.issuances);
    const location = unnested('location', p.locations);
    const o = aliased(muniStrRegistrationObservations, 'o');
    const published = cte(
      'published',
      unionAll(
        select(
          {
            registrationId: structField(issuance.item, 'number'),
            address: structField(location.item, 'value'),
            scrapeDate: p.scrapeDate,
          },
          sql`FROM ${p}, ${issuance}, ${location}
            WHERE ${structField(issuance.item, 'type')} = ${STR_CERTIFICATE}
              AND ${structField(location.item, 'label')} = 'Address'`,
        ),
        select(
          { registrationId: o.registrationId, address: o.registeredAddress, scrapeDate: o.scrapeDate },
          sql`FROM ${o}`,
        ),
      ),
    );
    const addresses = cte(
      'addresses',
      select(
        {
          registrationId: published.registrationId,
          address: published.address,
          firstSeen: sql`min(${published.scrapeDate})`,
        },
        sql`FROM ${published} WHERE ${published.address} IS NOT NULL
          GROUP BY ${published.registrationId}, ${published.address}`,
      ),
    );
    const moved = sql`SELECT ${addresses.registrationId} FROM ${addresses}
      GROUP BY ${addresses.registrationId} HAVING count(*) > 1`;

    const m = aliased(dwellingMembers, 'm');
    const e = cte(
      'events',
      unionAll(
        select(
          {
            dwellingId: i.dwellingId,
            onDate: i.createdOn,
            event: sql`'created'`,
            actor: i.createdBy,
            detail: sql`concat_ws(' #', ${i.street}, ${i.unit})`,
          },
          sql`FROM ${i}`,
        ),
        select(
          {
            dwellingId: a.dwellingId,
            onDate: a.assignedOn,
            event: sql`'joined'`,
            actor: a.rule,
            detail: assigned,
          },
          sql`FROM ${a}`,
        ),
        select(
          {
            dwellingId: a.dwellingId,
            onDate: a.endedOn,
            event: sql`'left'`,
            actor: a.rule,
            detail: assigned,
          },
          sql`FROM ${a} WHERE ${a.endedOn} IS NOT NULL`,
        ),
        select(
          {
            dwellingId: decision.dwellingId,
            onDate: decision.decidedOn,
            event: sql`'decision'`,
            actor: decision.decidedBy,
            detail: withNote(
              sql`${decision.source} || ' ' || ${decision.sourceId} || ' ' || ${decision.verdict}`,
              decision.note,
            ),
          },
          sql`FROM ${decision}`,
        ),
        select(
          {
            dwellingId: correction.dwellingId,
            onDate: correction.decidedOn,
            event: sql`'correction'`,
            actor: correction.decidedBy,
            detail: withNote(
              sql`${correction.field} || ' = ' || coalesce(${correction.value}, '(cleared)')`,
              correction.note,
            ),
          },
          sql`FROM ${correction}`,
        ),
        select(
          {
            dwellingId: merge.dwellingId,
            onDate: merge.decidedOn,
            event: sql`'merged'`,
            actor: merge.decidedBy,
            detail: withNote(sql`'into ' || ${merge.mergedInto}`, merge.note),
          },
          sql`FROM ${merge}`,
        ),
        select(
          {
            dwellingId: m.dwellingId,
            onDate: addresses.firstSeen,
            event: sql`'registration_address'`,
            actor: sql`'muni'`,
            detail: sql`${addresses.registrationId} || ' at ' || ${addresses.address}`,
          },
          sql`FROM ${addresses}
            JOIN ${m} ON ${m.source} = 'registration' AND ${m.sourceId} = ${addresses.registrationId}
            WHERE ${addresses.registrationId} IN (${moved})`,
        ),
      ),
    );
    const t = aliased(dwellingMergeTargets, 't');
    return withCtes(
      [published, addresses, e],
      select(
        {
          dwellingId: sql`coalesce(${t.mergedInto}, ${e.dwellingId})`,
          recordedDwellingId: e.dwellingId,
          onDate: e.onDate,
          event: e.event,
          actor: e.actor,
          detail: e.detail,
        },
        sql`FROM ${e} LEFT JOIN ${t} ON ${t.dwellingId} = ${e.dwellingId}`,
      ),
    );
  },
  {
    comment:
      "One row per event in a dwelling's life: created, joined, left, decision, correction, merged, registration_address. actor is the rule, the person or agent, or muni. Events of dwellings merged into it are included; recorded_dwelling_id is the dwelling an event was recorded on.",
  },
);
