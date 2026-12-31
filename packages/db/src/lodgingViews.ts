/**
 * Which listings and registrations are not for a dwelling: those in a hotel,
 * motel, inn, hostel or other lodging, and those of an RV, a tent or the like.
 * They come from the files under `curated/dwellings/`, the parcel a
 * registration names and Airbnb's own types. The resolver places none of them
 * in a dwelling.
 */

import type { BuildingType } from '@anchorage-housing/utils/airbnbValues';
import { sql, type SQL } from 'drizzle-orm';
import { varchar } from 'drizzle-orm/pg-core';

import { id } from './columnTypes.ts';
import { parcelAddresses, registrationAddresses } from './dwellingViews.ts';
import { aliased, columnsOf, cte, defineView, select, unionAll, withCtes } from './query.ts';
import {
  curatedListingCampsites,
  curatedListingRegistrations,
  curatedLodgingDecisions,
  curatedLodgings,
  curatedRegistrationDwellings,
  propertyParcels,
} from './schema.ts';
import { listings, registrations } from './views.ts';

/** 'lod' and 22 base64url characters: a random UUID's 16 bytes. */
export const LODGING_ID_PATTERN = /^lod[A-Za-z0-9_-]{22}$/;

export const LODGING_KINDS = ['hotel', 'motel', 'inn', 'hostel', 'extended_stay', 'roominghouse', 'vacation_camp'] as const;
export type LodgingKind = (typeof LODGING_KINDS)[number];

/** What a lodging decision is about. */
export const LODGING_SOURCES = ['listing', 'host'] as const;
export type LodgingSource = (typeof LODGING_SOURCES)[number];

export const LODGING_VERDICTS = ['is', 'is_not'] as const;
export type LodgingVerdict = (typeof LODGING_VERDICTS)[number];

/** What placed a listing in a lodging: a decision about it or its host, a registration at the lodging's parcel, or Airbnb's own type for it. */
export const LODGING_LINKS = ['listing', 'host', 'parcel', 'airbnb_type'] as const;
export type LodgingLink = (typeof LODGING_LINKS)[number];

/** Airbnb's building types for a lodging. A serviced apartment can be a home, so it is not one. */
export const LODGING_BUILDING_TYPES = ['HOTEL', 'BOUTIQUE_HOTEL', 'HOSTEL'] as const;

/** Airbnb's building types for what is parked, pitched or afloat, not built to live in all year. */
export const CAMPSITE_BUILDING_TYPES = ['RV', 'TENT', 'YURT', 'DOME', 'CAMPSITE', 'BOAT'] as const satisfies readonly BuildingType[];

const quoted = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(', '));

/** The registration that covers each listing: the one a reviewer matched it to, else the one it shows, unless a reviewer ruled that out. */
const coveringRegistrations = () => {
  const l = aliased(listings, 'l');
  const c = aliased(curatedListingRegistrations, 'c');
  const n = aliased(curatedListingRegistrations, 'n');
  return cte(
    'covering',
    select(
      { listingId: l.listingId, registrationId: sql<string>`coalesce(${c.registrationId}, CASE WHEN ${n.listingId} IS NULL THEN ${l.registrationId} END)` },
      sql`FROM ${l}
        LEFT JOIN ${c} ON ${c.listingId} = ${l.listingId} AND ${c.verdict} = 'is'
        LEFT JOIN ${n} ON ${n.listingId} = ${l.listingId} AND ${n.registrationId} = ${l.registrationId} AND ${n.verdict} = 'is_not'
        WHERE ${l.validTo} IS NULL`,
    ),
  );
};

/** The street address of each lodging. */
const lodgingStreets = () => {
  const g = aliased(curatedLodgings, 'g');
  const pa = aliased(parcelAddresses, 'pa');
  return cte(
    'lodging_streets',
    select({ lodgingId: g.lodgingId, parcelId: g.parcelId, street: pa.street }, sql`FROM ${g} LEFT JOIN ${pa} ON ${pa.parcelId} = ${g.parcelId}`),
  );
};

/** The lodging each registration is at, by the parcel it names, or its street address when it names none. One a reviewer placed is for the dwelling they gave. */
const lodgedRegistrations = (lodgings: ReturnType<typeof lodgingStreets>) => {
  const r = aliased(registrations, 'r');
  const f = aliased(curatedRegistrationDwellings, 'f');
  const a = aliased(registrationAddresses, 'a');
  return cte(
    'lodged_registrations',
    select(
      { registrationId: r.registrationId, lodgingId: sql<string>`min(${lodgings.lodgingId})` },
      sql`FROM ${r}
        LEFT JOIN ${a} ON ${a.registrationId} = ${r.registrationId}
        JOIN ${lodgings} ON ${lodgings.parcelId} = ${r.parcelId} OR (${r.parcelId} IS NULL AND ${lodgings.street} = ${a.street})
        ANTI JOIN ${f} ON ${f.registrationId} = ${r.registrationId}
        GROUP BY ${r.registrationId}`,
    ),
  );
};

export const listingLodgings = defineView(
  'listing_lodgings',
  {
    listingId: id('listing_id'),
    linkedBy: varchar('linked_by'),
    lodgingId: varchar('lodging_id'),
    lodgingName: varchar('lodging_name'),
    lodgingKind: varchar('lodging_kind'),
    parcelId: varchar('parcel_id'),
    parcelAddress: varchar('parcel_address'),
    parcelLandUse: varchar('parcel_land_use'),
    evidence: varchar('evidence'),
  },
  () => {
    const d = aliased(curatedLodgingDecisions, 'd');
    const l = aliased(listings, 'l');
    const g = aliased(curatedLodgings, 'g');
    const p = aliased(propertyParcels, 'p');
    const latest = cte(
      'latest',
      select(
        columnsOf(d),
        sql`FROM ${d} QUALIFY row_number() OVER (PARTITION BY ${d.source}, ${d.sourceId} ORDER BY ${d.seq} DESC) = 1`,
      ),
    );
    const ofListing = aliased(latest, 'of_listing');
    const ofHost = aliased(latest, 'of_host');
    const isListing = 'listing' satisfies LodgingSource;
    const isHost = 'host' satisfies LodgingSource;
    const typed = sql`(${l.registrationId} IS NULL AND (${l.listingType} = 'hotel_room'
      OR ${l.buildingType} IN (${quoted(LODGING_BUILDING_TYPES)})))`;
    const covering = coveringRegistrations();
    const streets = lodgingStreets();
    const atLodging = lodgedRegistrations(streets);
    const judged = cte(
      'judged',
      select(
        {
          listingId: l.listingId,
          buildingType: l.buildingType,
          linkedBy: sql<LodgingLink>`CASE WHEN ${ofListing.verdict} IS NOT NULL THEN 'listing'
            WHEN ${ofHost.verdict} IS NOT NULL THEN 'host'
            WHEN ${atLodging.lodgingId} IS NOT NULL THEN 'parcel'
            WHEN ${typed} THEN 'airbnb_type' END`,
          verdict: sql<string>`coalesce(${ofListing.verdict}, ${ofHost.verdict}, 'is')`,
          lodgingId: sql<string>`CASE WHEN ${ofListing.verdict} IS NOT NULL THEN ${ofListing.lodgingId}
            WHEN ${ofHost.verdict} IS NOT NULL THEN ${ofHost.lodgingId} ELSE ${atLodging.lodgingId} END`,
        },
        sql`FROM ${l}
          LEFT JOIN ${ofListing} ON ${ofListing.source} = ${sql.raw(`'${isListing}'`)} AND ${ofListing.sourceId} = ${l.listingId}::VARCHAR
          LEFT JOIN ${ofHost} ON ${ofHost.source} = ${sql.raw(`'${isHost}'`)} AND ${ofHost.sourceId} = ${l.hostId}::VARCHAR
          LEFT JOIN ${covering} ON ${covering.listingId} = ${l.listingId}
          LEFT JOIN ${atLodging} ON ${atLodging.registrationId} = ${covering.registrationId}
          WHERE ${l.validTo} IS NULL`,
      ),
    );
    return withCtes(
      [latest, covering, streets, atLodging, judged],
      select(
        {
          listingId: judged.listingId,
          linkedBy: judged.linkedBy,
          lodgingId: g.lodgingId,
          lodgingName: g.name,
          lodgingKind: sql`coalesce(${g.lodgingKind}, CASE WHEN ${judged.buildingType} = 'HOSTEL' THEN 'hostel' ELSE 'hotel' END)`,
          parcelId: g.parcelId,
          parcelAddress: p.parcelAddress,
          parcelLandUse: p.landUse,
          evidence: g.evidence,
        },
        sql`FROM ${judged}
          LEFT JOIN ${g} ON ${g.lodgingId} = ${judged.lodgingId}
          LEFT JOIN ${p} ON ${p.parcelId} = ${g.parcelId}
          WHERE ${judged.linkedBy} IS NOT NULL AND ${judged.verdict} = 'is'`,
      ),
    );
  },
  {
    comment:
      "One row per listing, active or not, in a hotel, motel, inn, hostel or other lodging. linked_by says why: a decision in curated_lodging_decisions about the listing or its host, parcel, a registration at the parcel or address of a lodging in curated_lodgings, or airbnb_type, Airbnb's own type for a listing that shows no registration. airbnb_type gives no name, parcel or evidence. A decision that a listing is not in a lodging leaves it out.",
  },
);

/** Why a listing or registration is not for a dwelling: it is in a lodging, or is an RV, a tent or the like. */
export const NON_DWELLING_KINDS = ['lodging', 'campsite'] as const;
export type NonDwellingKind = (typeof NON_DWELLING_KINDS)[number];
const kind = (is: NonDwellingKind): SQL => sql.raw(`'${is}'`);

export const listingNonDwellings = defineView(
  'listing_non_dwellings',
  {
    listingId: id('listing_id'),
    kind: varchar('kind'),
  },
  () => {
    const l = aliased(listings, 'l');
    const g = aliased(listingLodgings, 'g');
    const c = aliased(curatedListingCampsites, 'c');
    return unionAll(
      select({ listingId: g.listingId, kind: kind('lodging') }, sql`FROM ${g}`),
      select(
        { listingId: l.listingId, kind: kind('campsite') },
        sql`FROM ${l} LEFT JOIN ${c} ON ${c.listingId} = ${l.listingId}
          WHERE ${l.validTo} IS NULL
            AND coalesce(${c.verdict} = 'is', ${l.buildingType} IN (${quoted(CAMPSITE_BUILDING_TYPES)}), false)
            AND ${l.listingId} NOT IN (SELECT ${g.listingId} FROM ${g})`,
      ),
    );
  },
  {
    comment:
      "One row per listing, active or not, that rents out no dwelling. kind says why: lodging, in listing_lodgings, or campsite, an RV, tent, yurt, dome or the like, from Airbnb's own type unless curated_listing_campsites says otherwise.",
  },
);

export const registrationNonDwellings = defineView(
  'registration_non_dwellings',
  {
    registrationId: varchar('registration_id'),
    kind: varchar('kind'),
  },
  () => {
    const n = aliased(listingNonDwellings, 'n');
    const covering = coveringRegistrations();
    const streets = lodgingStreets();
    const atLodging = lodgedRegistrations(streets);
    const covered = cte(
      'covered',
      select(
        { registrationId: covering.registrationId, kind: sql`max(${n.kind})` },
        sql`FROM ${covering} LEFT JOIN ${n} ON ${n.listingId} = ${covering.listingId}
          WHERE ${covering.registrationId} IS NOT NULL
          GROUP BY ${covering.registrationId} HAVING count(*) = count(${n.kind})`,
      ),
    );
    return withCtes(
      [covering, streets, atLodging, covered],
      unionAll(
        select({ registrationId: atLodging.registrationId, kind: kind('lodging') }, sql`FROM ${atLodging}`),
        select(
          { registrationId: covered.registrationId, kind: covered.kind },
          sql`FROM ${covered} WHERE ${covered.registrationId} NOT IN (SELECT ${atLodging.registrationId} FROM ${atLodging})`,
        ),
      ),
    );
  },
  {
    comment:
      'One row per registration that is for no dwelling, with the kind of listing_non_dwellings: it is at the parcel or address of a lodging in curated_lodgings, or every listing it covers rents out no dwelling.',
  },
);
