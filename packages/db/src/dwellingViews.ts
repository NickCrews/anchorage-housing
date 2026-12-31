/**
 * The dwelling views: which dwelling each record belongs to, and what the
 * sources say about it.
 *
 * `dwelling_links` says which records belong to which dwelling. The resolver
 * (`anchorage-housing dwellings resolve`) works it out afresh on every run
 * from the sources and the reviewed facts in `curated/dwellings/`. Everything
 * a dwelling shows is read from the records linked to it.
 */

import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { boolean, doublePrecision, integer, varchar } from 'drizzle-orm/pg-core';

import { day, id, idList, varcharList } from './columnTypes.ts';
import { nameLinks } from './nameViews.ts';
import {
  aliased,
  columnsOf,
  cte,
  defineView,
  omit,
  replaceAll,
  select,
  selectDistinct,
  subquery,
  unionAll,
  unnest,
  withCtes,
  type Fields,
  type Query,
} from './query.ts';
import {
  curatedLodgings,
  dwellingLinks,
  muniStrRegistrationObservations,
  propertyParcels,
} from './schema.ts';
import { calendarCurrent, HOMEOWNER_EXEMPTION, latestScrapeDate, listingCohosts, listingsActive, livingUnits, registrations } from './views.ts';

/** The kinds of record linked to a dwelling. */
export const DWELLING_SOURCES = ['parcel', 'registration', 'listing'] as const;
export type DwellingSource = (typeof DWELLING_SOURCES)[number];

/**
 * What a link between a record and a dwelling rests on:
 *   reviewed: a fact in `curated/dwellings/` says so.
 *   parcel: the Muni counts one living unit on the parcel, so it is the dwelling.
 *   address: the parcel or address the registration's license gives.
 *   shown: the registration the listing shows.
 *   matched: a registration a reviewer found to cover the listing.
 *   combo: the dwellings of the smaller listings its calendar follows.
 *   alone: nothing says where the listing is, so it stands for a dwelling of its own.
 */
export const DWELLING_RULES = ['reviewed', 'parcel', 'address', 'shown', 'matched', 'combo', 'alone'] as const;
export type DwellingRule = (typeof DWELLING_RULES)[number];

/** What a fact says of a listing and a registration. */
export const FACT_VERDICTS = ['is', 'is_not'] as const;
export type FactVerdict = (typeof FACT_VERDICTS)[number];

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

/**
 * A parcel's living units, less those of a lodging on it, which are not
 * dwellings. Where the owner of a lodging lives on the parcel, their home is.
 */
function dwellingUnits(p: Parameters<typeof livingUnits>[0] & { parcelId: SQLWrapper; exemptionTypesAll: SQLWrapper }): SQL {
  return sql`CASE WHEN ${p.parcelId} IN (SELECT ${curatedLodgings.parcelId} FROM ${curatedLodgings}) THEN ${hasHomeownerExemption(p.exemptionTypesAll)}::INTEGER
    ELSE ${livingUnits(p)} END`;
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
// Links

/** The dwellings each listing rents out. Several rows for a listing of several dwellings together. */
export const dwellingListings = defineView(
  'dwelling_listings',
  {
    dwellingId: varchar('dwelling_id'),
    listingId: id('listing_id'),
    dwellingsInListing: integer('dwellings_in_listing'),
    room: varchar('room'),
    rule: varchar('rule'),
    evidence: varchar('evidence'),
    decidedOn: day('decided_on'),
    decidedBy: varchar('decided_by'),
    note: varchar('note'),
  },
  () => {
    const k = aliased(dwellingLinks, 'k');
    return select(
      {
        dwellingId: k.dwellingId,
        listingId: sql`${k.sourceId}::BIGINT`,
        dwellingsInListing: sql`(count(*) OVER (PARTITION BY ${k.sourceId}))::INTEGER`,
        room: k.room,
        rule: k.rule,
        evidence: k.evidence,
        decidedOn: k.decidedOn,
        decidedBy: k.decidedBy,
        note: k.note,
      },
      sql`FROM ${k} WHERE ${k.source} = 'listing'`,
    );
  },
  {
    comment:
      'One row per dwelling and listing that rents it out, or a room in it, active or not. dwellings_in_listing: how many dwellings the listing rents out together; 1 for a listing of this dwelling alone. room: the room, when its registration names one. rule: what the link rests on (reviewed, shown, matched, combo, alone). evidence: what the rule matched on. decided_on, decided_by and note: of a reviewed fact.',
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
    evidence: varchar('evidence'),
    decidedOn: day('decided_on'),
    decidedBy: varchar('decided_by'),
    note: varchar('note'),
  },
  () => {
    const k = aliased(dwellingLinks, 'k');
    return select(
      {
        dwellingId: k.dwellingId,
        registrationId: k.sourceId,
        room: k.room,
        rule: k.rule,
        evidence: k.evidence,
        decidedOn: k.decidedOn,
        decidedBy: k.decidedBy,
        note: k.note,
      },
      sql`FROM ${k} WHERE ${k.source} = 'registration'`,
    );
  },
  {
    comment:
      'One row per registration and the dwelling it is for, or for a room in, active or not. room: the room its address names. rule: what the link rests on (reviewed, address). evidence: what the rule matched on. decided_on, decided_by and note: of a reviewed fact.',
  },
);

// --------------------------------------------------------------------------
// Dwellings

/**
 * One row per identified dwelling: where it is and what the records linked to
 * it say. Owners belong to the parcel, which may hold other dwellings.
 * listing_ids has every active listing that rents it out; bedrooms and the
 * counts of listings are from those of it alone.
 * counted_only: nothing but the Muni's count of living units says it exists.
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
    ownedBy: varcharList('owned_by'),
    registeredBy: varcharList('registered_by'),
    hostedBy: varcharList('hosted_by'),
    note: varchar('note'),
  },
  () => {
    const k = aliased(dwellingLinks, 'k');
    const m = cte(
      'members',
      select(
        {
          ...columnsOf(k),
          recordDwellings: sql`count(*) OVER (PARTITION BY ${k.source}, ${k.sourceId})`,
        },
        sql`FROM ${k}`,
      ),
    );
    const i = cte(
      'identified',
      select(
        {
          dwellingId: m.dwellingId,
          parcelId: sql`min(${m.parcelId})`,
          street: sql`min(${m.street})`,
          unit: sql`min(${m.unit})`,
          countedOnly: sql`bool_and(${m.rule} = 'parcel')`,
          note: sql`string_agg(DISTINCT ${m.note}, '; ' ORDER BY ${m.note})`,
        },
        sql`FROM ${m} GROUP BY ${m.dwellingId}`,
      ),
    );

    const reg = aliased(registrations, 'reg');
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
          communityCouncil: whereGeocoded(reg.communityCouncil),
          lat: whereGeocoded(reg.geocodedLat),
          lng: whereGeocoded(reg.geocodedLng),
        },
        sql`FROM ${m}
          JOIN ${reg} ON ${reg.registrationId} = ${m.sourceId}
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
          bedrooms: sql`mode(${bedroomsNumber(listing.bedrooms)} ORDER BY ${bedroomsNumber(listing.bedrooms)} DESC) FILTER (WHERE ${isEntireHome})`,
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

    const core = cte(
      'core',
      select(
        {
          dwellingId: i.dwellingId,
          street: i.street,
          unit: i.unit,
          parcelId: i.parcelId,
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
          bedrooms: l.bedrooms,
          hostIds: orEmpty(l.hostIds),
          countedOnly: i.countedOnly,
          note: i.note,
        },
        sql`FROM ${i}
          LEFT JOIN ${r} ON ${r.dwellingId} = ${i.dwellingId}
          LEFT JOIN ${l} ON ${l.dwellingId} = ${i.dwellingId}`,
      ),
    );

    const links = cte('links', select(columnsOf(nameLinks), sql`FROM ${nameLinks}`));
    const link = { dwellingId: core.dwellingId, role: links.role, linkedId: links.linkedId };
    const coreRegistrations = subquery(
      'core_registrations',
      select({ dwellingId: core.dwellingId, recordKey: sql`unnest(${core.registrationIds})` }, sql`FROM ${core}`),
    );
    const coreHosts = subquery(
      'core_hosts',
      select({ dwellingId: core.dwellingId, recordKey: sql`unnest(${core.hostIds})::VARCHAR` }, sql`FROM ${core}`),
    );
    const c = aliased(listingCohosts, 'c');
    const coreListings = subquery(
      'core_listings',
      select({ dwellingId: core.dwellingId, listingId: sql`unnest(${core.listingIds})` }, sql`FROM ${core}`),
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
        select(
          { ...link, dwellingId: coreListings.dwellingId, role: sql`'host'` },
          sql`FROM ${coreListings}
            JOIN ${c} ON ${c.listingId} = ${coreListings.listingId}
            JOIN ${links} ON ${links.source} = 'cohosts' AND ${links.recordKey} = ${c.hostProfileId}::VARCHAR`,
        ),
      ),
    );
    const linkedIdsOf = (role: string) =>
      sql`list(DISTINCT ${x.linkedId} ORDER BY ${x.linkedId}) FILTER (WHERE ${x.role} = ${role})`;
    const e = cte(
      'linked_ids',
      select(
        {
          dwellingId: x.dwellingId,
          ownedBy: linkedIdsOf('owner'),
          registeredBy: linkedIdsOf('registrant'),
          hostedBy: linkedIdsOf('host'),
        },
        sql`FROM ${x} GROUP BY ${x.dwellingId}`,
      ),
    );

    const p = aliased(propertyParcels, 'p');
    const pa = aliased(parcelAddresses, 'pa');
    // Where the dwelling's own street is not known, its parcel's.
    const street = sql`coalesce(${core.street}, ${pa.street})`;
    return withCtes(
      [m, i, r, l, core, links, e],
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
          parcelLivingUnits: dwellingUnits(p),
          landUse: p.landUse,
          zoningDistrict: p.zoningDistrict,
          appraisedTotalValue: p.appraisedTotalValue,
          ownerName: p.ownerName,
          ownerMailingAddress: sql`concat_ws(', ', ${p.ownerAddress}, ${p.ownerCity},
            concat_ws(' ', ${p.ownerState}, nullif(rtrim(trim(${p.ownerZip}), '-'), '')))`,
          ownerMailOutsideAlaska: sql`${p.parcelId} IS NOT NULL
            AND upper(trim(${p.ownerState})) IS DISTINCT FROM 'AK'`,
          hasHomeownerExemption: hasHomeownerExemption(p.exemptionTypesAll),
          ownedBy: orEmpty(e.ownedBy),
          registeredBy: orEmpty(e.registeredBy),
          hostedBy: orEmpty(e.hostedBy),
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
"One row per identified dwelling: one that can be told apart from the others on its parcel. A parcel the Muni counts one living unit on has one by itself; elsewhere a registration, a listing or a reviewer has to single it out, and parcel_dwellings counts the rest. Its address and parcel, the records linked to it, its STR status (listed_whole, listed_rooms, registered, none), listing_ids, every active listing that rents it out, alone or together with other dwellings, bedrooms and listing counts from the listings of it alone, its parcel's facts and owner of record, and the people and organizations linked to its owner, registrants, and hosts and co-hosts. dwelling_id is made from what identifies it, so it changes when that does. counted_only: nothing but the Muni's count of living units says it exists.",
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
 * Every parcel with its living units and the dwellings on it. dwellings is
 * how many there are: the Muni's count, or how many are identified when that
 * is more, and then dwellings_over is the difference. dwellings_unidentified
 * is how many of them nothing tells apart.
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
    dwellingsIdentified: integer('dwellings_identified'),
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
          identified: sql`count(*)::INTEGER`,
          ...strStatusCounts(w.strStatus),
          dwellingIds: sql`list(${w.dwellingId} ORDER BY ${w.dwellingId})`,
        },
        sql`FROM ${w} WHERE ${w.parcelId} IS NOT NULL GROUP BY ${w.parcelId}`,
      ),
    );
    const p = aliased(propertyParcels, 'p');
    const units = dwellingUnits(p);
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
          dwellings: sql`greatest(${orZero(units)}, ${orZero(d.identified)})`,
          dwellingsIdentified: orZero(d.identified),
          listedWhole: orZero(d.listedWhole),
          listedRooms: orZero(d.listedRooms),
          registeredOnly: orZero(d.registeredOnly),
          dwellingsUnidentified: sql`greatest(${orZero(units)} - ${orZero(d.identified)}, 0)`,
          dwellingsOver: sql`greatest(${orZero(d.identified)} - ${orZero(units)}, 0)`,
          dwellingIds: orEmpty(d.dwellingIds),
        },
        sql`FROM ${p} LEFT JOIN ${d} ON ${d.parcelId} = ${p.parcelId}`,
      ),
    );
  },
  {
    comment:
"One row per parcel: living units (not those of a lodging in curated_lodgings), homeowner exemption, how many dwellings it has (dwellings: living_units, or how many are identified when that is more), how many are identified (dwellings_identified, with their dwelling_ids and counts by STR status) and how many are not (dwellings_unidentified). dwellings_over: how many more are identified than living_units.",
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
// Review

/**
 * Dwellings the rules may have got wrong, for review. kind:
 *   parcel_over: a parcel holds more dwellings than its living units.
 *   several_whole_listings: a dwelling with several active entire-home listings.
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
    return withCtes(
      [d],
      unionAll(
        select(
          {
            kind: sql`'parcel_over'`,
            dwellingId: unnest(p.dwellingIds),
            detail: sql`${p.dwellingsIdentified} || ' dwellings on parcel ' || ${p.parcelId} || ' with '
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
      'Dwellings to review: kind parcel_over, several_whole_listings or listing_only, with a detail.',
  },
);
