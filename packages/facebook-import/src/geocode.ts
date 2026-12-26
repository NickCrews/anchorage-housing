/**
 * Geocode the addresses of offers to rent or sell a dwelling inside the
 * Muni, into `muni_address_geocodes`, the table the license scrape fills.
 * The Muni's geocoder knows only Muni addresses, and a Juneau address can
 * match an Anchorage street of the same name, so an offer is sent only when
 * its post places it in the Muni: a Muni place named in the text, or no
 * place named in a group about Anchorage or Girdwood.
 */

import { muniAddressGeocodes } from '@anchorage-housing/db/schema';
import { MUNI_PLACES } from '@anchorage-housing/facebook-parser/places';
import { councilAt, fetchCommunityCouncils, type CouncilPolygon } from '@anchorage-housing/muni-gis-client/councils';
import { geocodeAddresses, isAddressMatch, liveGeocoder, type GeocodeOne } from '@anchorage-housing/muni-gis-client/geocoder';
import type { IsoDate } from '@anchorage-housing/utils/dates';
import { log } from '@anchorage-housing/utils/log';

import type { Rows } from './rows.ts';

/** What `addressesInMuni` reads of an import's rows. */
export interface PlacedOffers {
  groups: Pick<Rows['groups'][number], 'groupId' | 'placeHint'>[];
  postOccurrences: Pick<Rows['postOccurrences'][number], 'postOccurrenceId' | 'groupId'>[];
  offers: Pick<Rows['offers'][number], 'postOccurrenceId' | 'address' | 'placeHint'>[];
}

/** Group place hints, as the export writes them, inside the Muni. */
export const MUNI_GROUP_PLACES: ReadonlySet<string> = new Set(['anchorage', 'girdwood']);

/** The offer addresses to geocode: in the Muni, published, and not in `known`. */
export function addressesInMuni(rows: PlacedOffers, known: ReadonlySet<string>): string[] {
  const groupPlaces = new Map(rows.groups.map((g) => [g.groupId, g.placeHint ?? null]));
  const postGroups = new Map(rows.postOccurrences.map((p) => [p.postOccurrenceId, p.groupId ?? null]));
  const addresses = new Set<string>();
  for (const offer of rows.offers) {
    if (!offer.address || known.has(offer.address)) continue;
    const groupPlace = groupPlaces.get(postGroups.get(offer.postOccurrenceId) ?? '') ?? null;
    const inMuni = offer.placeHint
      ? MUNI_PLACES.has(offer.placeHint)
      : groupPlace !== null && MUNI_GROUP_PLACES.has(groupPlace);
    if (inMuni) addresses.add(offer.address);
  }
  return [...addresses].sort();
}

export interface GeocodeOptions {
  geocodeOne?: GeocodeOne;
  fetchCouncils?: () => Promise<CouncilPolygon[]>;
  budgetMs?: number;
}

/**
 * The text to ask the geocoder about: the address as the post writes it,
 * without what the locator cannot read, a country and a ZIP+4's last four
 * digits, which Marketplace adds. A post rarely names the town, and none is
 * added: the locator finds a street in any of the Muni's towns without one,
 * and finds nothing for a Girdwood or Eagle River street said to be in
 * Anchorage.
 */
export function offerAddressQuery(address: string): string {
  return address.replace(/,?\s*United States$/i, '').replace(/(\d{5})-\d{4}$/, '$1');
}

/**
 * Geocode `addresses`. Returns rows for `muni_address_geocodes`
 * keyed by the offer's address as published; a failed request has none.
 */
export async function geocodeOfferAddresses(
  addresses: readonly string[],
  importDate: IsoDate,
  options: GeocodeOptions = {},
): Promise<(typeof muniAddressGeocodes.$inferInsert)[]> {
  if (!addresses.length) return [];
  log.info(`${addresses.length} offer addresses to geocode`);
  const councils = await (options.fetchCouncils ?? fetchCommunityCouncils)();
  const one = options.geocodeOne ?? liveGeocoder();
  const results = await geocodeAddresses(addresses, {
    geocodeOne: (address) => one(offerAddressQuery(address)),
    budgetMs: options.budgetMs ?? 10 * 60_000,
  });
  return results
    .filter((r) => r.error === null)
    .map(({ address, candidate }) => {
      const match = candidate !== null && isAddressMatch(candidate) ? candidate : null;
      return {
        address,
        geocodedDate: importDate,
        matchedAddress: match?.matchedAddress ?? null,
        lat: match?.lat ?? null,
        lng: match?.lng ?? null,
        communityCouncil: match ? councilAt(councils, match.lat, match.lng) : null,
        score: candidate?.score ?? null,
        matchType: candidate?.matchType ?? null,
      };
    });
}
