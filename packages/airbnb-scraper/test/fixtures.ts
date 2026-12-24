/** Builders for airbnb-dlp results, in the shapes `store.ts` takes. */

import type {
  Calendar,
  CalendarDay,
  Listing,
  ListingAmenity,
  ListingId,
  Price,
  RoomType,
  SearchListing,
} from 'airbnb-dlp';
import type { IsoDate } from '@anchorage-housing/utils/dates';

import type { HostCard, StayQuote } from '../src/airbnb.ts';

/** The price of `nights` nights at `perNight`, less `discount`. */
export function price(nights: number, perNight: number, discount = 0): Price {
  const usd = (amount: number) => ({ amount, currency: 'USD' });
  const items: Price['items'] = [
    {
      type: 'nights',
      rawText: `${nights} nights x $${perNight.toFixed(2)}`,
      amount: usd(nights * perNight),
      nights,
      perNight: usd(perNight),
    },
  ];
  if (discount) {
    items.push({ type: 'discount', rawText: 'Special offer', amount: usd(-discount), discountType: 'special-offer' });
  }
  return { total: usd(nights * perNight - discount), nights, items };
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
    reviewCount: 10,
    badges: options.badges ?? [],
    price: price(5, 150),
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
  hostId?: string | null;
  /** Null: the page names its host but shows no card. */
  hostCard?: HostCard | null;
  listingType?: RoomType | null;
  /** Airbnb's propertyType as sent; any string, so a test can send one outside BUILDING_TYPES. */
  buildingType?: string | null;
  guestCapacity?: number | null;
  beds?: number | null;
  bedrooms?: string | null;
  bathrooms?: string | null;
  photoUrls?: string[];
  /** Null: the page's amenities could not be read. */
  amenities?: ListingAmenity[] | null;
}

export function page(listingId: string, fields: Omit<TestPage, 'listingId'> = {}): TestPage {
  return { listingId, ...fields };
}

function toListing(p: TestPage): Listing {
  const hostId = p.hostId ?? null;
  const card = p.hostCard ?? null;
  return {
    id: p.listingId,
    location:
      p.locationIsExact === undefined && p.locationSubtitle === undefined && p.locationVerified === undefined
        ? null
        : {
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
    guestCapacity: p.guestCapacity ?? null,
    beds: p.beds ?? null,
    bedrooms: p.bedrooms == null ? null : { count: null, text: p.bedrooms },
    bathrooms: p.bathrooms == null ? null : { count: null, access: null, text: p.bathrooms },
    registration: p.registration ?? null,
    host:
      hostId === null
        ? null
        : {
            id: hostId,
            name: card?.name ?? null,
            about: card?.about ?? null,
            timeAsHost:
              card && card.timeAsHostYears !== null && card.timeAsHostMonths !== null
                ? { years: card.timeAsHostYears, months: card.timeAsHostMonths }
                : null,
          },
    photoUrls: p.photoUrls ?? [],
    amenities: p.amenities ?? null,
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
          q.quote === undefined ? price(2, 120.5) : q.quote,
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
