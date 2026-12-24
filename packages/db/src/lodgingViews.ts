/**
 * Which listings are in a hotel, motel, inn, hostel or other lodging, from
 * the decisions in `curated/dwellings/lodging_decisions.csv` and Airbnb's own types.
 * A lodging is not a dwelling, so its listings are not placed in one.
 */

import { sql } from 'drizzle-orm';
import { varchar } from 'drizzle-orm/pg-core';

import { id } from './columnTypes.ts';
import { aliased, columnsOf, cte, defineView, select, withCtes } from './query.ts';
import { curatedLodgingDecisions, curatedLodgings, propertyParcels } from './schema.ts';
import { listings } from './views.ts';

/** 'lod' and 22 base64url characters: a random UUID's 16 bytes. */
export const LODGING_ID_PATTERN = /^lod[A-Za-z0-9_-]{22}$/;

export const LODGING_KINDS = ['hotel', 'motel', 'inn', 'hostel', 'extended_stay', 'roominghouse', 'vacation_camp'] as const;
export type LodgingKind = (typeof LODGING_KINDS)[number];

/** What a lodging decision is about. */
export const LODGING_SOURCES = ['listing', 'host'] as const;
export type LodgingSource = (typeof LODGING_SOURCES)[number];

export const LODGING_VERDICTS = ['is', 'is_not'] as const;
export type LodgingVerdict = (typeof LODGING_VERDICTS)[number];

/** What placed a listing in a lodging: a decision about it or its host, or Airbnb's own type for it. */
export const LODGING_LINKS = ['listing', 'host', 'airbnb_type'] as const;
export type LodgingLink = (typeof LODGING_LINKS)[number];

/** Airbnb's building types for a lodging. A serviced apartment can be a home, so it is not one. */
export const LODGING_BUILDING_TYPES = ['HOTEL', 'BOUTIQUE_HOTEL', 'HOSTEL'] as const;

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
      OR ${l.buildingType} IN (${sql.raw(LODGING_BUILDING_TYPES.map((t) => `'${t}'`).join(', '))})))`;
    const judged = cte(
      'judged',
      select(
        {
          listingId: l.listingId,
          buildingType: l.buildingType,
          linkedBy: sql<LodgingLink>`CASE WHEN ${ofListing.verdict} IS NOT NULL THEN 'listing'
            WHEN ${ofHost.verdict} IS NOT NULL THEN 'host'
            WHEN ${typed} THEN 'airbnb_type' END`,
          verdict: sql<string>`coalesce(${ofListing.verdict}, ${ofHost.verdict}, 'is')`,
          lodgingId: sql<string>`CASE WHEN ${ofListing.verdict} IS NOT NULL THEN ${ofListing.lodgingId} ELSE ${ofHost.lodgingId} END`,
        },
        sql`FROM ${l}
          LEFT JOIN ${ofListing} ON ${ofListing.source} = ${sql.raw(`'${isListing}'`)} AND ${ofListing.sourceId} = ${l.listingId}::VARCHAR
          LEFT JOIN ${ofHost} ON ${ofHost.source} = ${sql.raw(`'${isHost}'`)} AND ${ofHost.sourceId} = ${l.hostId}::VARCHAR
          WHERE ${l.validTo} IS NULL`,
      ),
    );
    return withCtes(
      [latest, judged],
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
      "One row per listing, active or not, in a hotel, motel, inn, hostel or other lodging. linked_by says why: a decision in curated_lodging_decisions about the listing or its host, or airbnb_type, Airbnb's own type for a listing that shows no registration. Only a decision gives the lodging's name, parcel and evidence. A decision that a listing is not in a lodging leaves it out.",
  },
);
