/** Builders for airbnb-dlp results, in the shapes `store.ts` takes. */

import type { Calendar, CalendarDay, Cohost, LineItem, Listing, ListingId, Price, RoomType, SearchListing } from 'airbnb-dlp';
import type { IsoDate } from '@anchorage-housing/utils/dates';

import type { HostCard, StayQuote } from '../src/airbnb.ts';

export function nightsLine(nights: number, perNight: number): LineItem {
  return {
    type: 'nights',
    rawText: `${nights} nights x $${perNight.toFixed(2)}`,
    amount: { amount: nights * perNight, currency: 'USD' },
    nights,
    perNight: { amount: perNight, currency: 'USD' },
  };
}

export interface MakeListingOptions {
  lat?: number;
  badges?: string[];
}

export function makeListing(
  id: number | bigint,
  name: string,
  options: MakeListingOptions = {},
): SearchListing {
  return {
    id: String(id),
    name,
    location: { lat: options.lat ?? 60.95, lng: -149.1 },
    rating: 4.9,
    badges: options.badges ?? [],
    price: {
      per: 'stay',
      total: { amount: 750, currency: 'USD' },
      nights: 5,
      items: [nightsLine(5, 150)],
    },
  };
}

/** The listing-page fields the tests set. A page with `error` was not read. */
export interface TestPage {
  listingId: string;
  error?: string;
  locationIsExact?: boolean | null;
  locationSubtitle?: string | null;
  locationVerified?: boolean | null;
  locationExactAddress?: string | null;
  /** The "Registration Details" text. */
  registration?: string | null;
  /** The host's account id. */
  hostId?: string | null;
  /** Default: `profileId(hostId)`. */
  hostProfileId?: string;
  cohosts?: Cohost[];
  /** Null: the page names its host but shows no card. */
  hostCard?: HostCard | null;
  listingType?: RoomType | null;
  /** Airbnb's propertyType; any string, so a test can send one outside BUILDING_TYPES. */
  buildingType?: string | null;
  guestCapacity?: number;
  beds?: number | null;
  bedrooms?: string | null;
  bathrooms?: string | null;
  photoUrls?: string[];
}

export function page(listingId: string, fields: Omit<TestPage, 'listingId'> = {}): TestPage {
  return { listingId, ...fields };
}

/** The id Airbnb gives an account as a host or co-host: another number than its account id. */
export function profileId(accountId: string): string {
  return String(1_460_000_000_000_000_000n + BigInt(accountId));
}

function toListing(p: TestPage): Listing {
  const hostId = p.hostId ?? null;
  const card = p.hostCard ?? null;
  return {
    id: p.listingId,
    location: {
      lat: 61.2,
      lng: -149.9,
      exact: p.locationIsExact ?? null,
      subtitle: p.locationSubtitle ?? null,
      verified: p.locationVerified ?? null,
    },
    address: p.locationExactAddress ?? null,
    roomType: p.listingType ?? null,
    roomTypeText: null,
    propertyType: null,
    propertyTypeText: p.buildingType ?? null,
    guestCapacity: p.guestCapacity ?? 2,
    beds: p.beds ?? null,
    bedrooms: p.bedrooms == null ? null : { count: null, text: p.bedrooms },
    bathrooms: p.bathrooms == null ? null : { count: null, access: null, text: p.bathrooms },
    registration: p.registration ?? null,
    host: {
      id: p.hostProfileId ?? profileId(hostId ?? '0'),
      accountId: hostId,
      name: card?.name ?? null,
      about: card?.about ?? null,
      timeAsHost:
        card && card.timeAsHostYears !== null && card.timeAsHostMonths !== null
          ? { years: card.timeAsHostYears, months: card.timeAsHostMonths }
          : null,
    },
    cohosts: p.cohosts ?? [],
    photoUrls: p.photoUrls ?? [],
    amenities: null,
  };
}

/** The pages that were read, as `fetchListingPages` returns them. */
export function pageMap(pages: readonly TestPage[]): Map<ListingId, Listing> {
  return new Map(pages.filter((p) => p.error === undefined).map((p) => [p.listingId, toListing(p)]));
}

export interface TestQuote {
  listingId: string;
  checkIn?: IsoDate;
  checkOut?: IsoDate;
  /** Null: Airbnb would not quote the stay. */
  quote?: Price | null;
}

export function quote(listingId: string, fields: Omit<TestQuote, 'listingId'> = {}): TestQuote {
  return { listingId, ...fields };
}

export function quoteMap(quotes: readonly TestQuote[]): Map<ListingId, StayQuote> {
  return new Map(
    quotes.map((q) => [
      q.listingId,
      {
        stay: { id: q.listingId, checkIn: q.checkIn ?? '2026-09-01', checkOut: q.checkOut ?? '2026-09-03' },
        quote:
          q.quote === undefined
            ? { per: 'stay', total: { amount: 241, currency: 'USD' }, nights: 2, items: [nightsLine(2, 120.5)] }
            : q.quote,
      },
    ]),
  );
}

export function night(date: IsoDate, available: boolean, minNights: number | null): CalendarDay {
  return { date, available, checkInAllowed: available, checkOutAllowed: true, minNights, maxNights: null };
}

/** A calendar that was read. */
export function calendar(id: string, days: CalendarDay[]): Calendar {
  return { id, days };
}

export function calendarMap(calendars: readonly Calendar[]): Map<ListingId, Calendar> {
  return new Map(calendars.map((c) => [c.id, c]));
}
