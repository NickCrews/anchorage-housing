import { useMemo } from 'react';

import { PARCEL_COLUMNS, type ParcelRow } from '@anchorage-housing/price-model/parcel';
import { prepare } from '@anchorage-housing/price-model/prepare';
import { fitRent } from '@anchorage-housing/price-model/rent';
import { OFFER_ROWS_SQL, type OfferRow } from '@anchorage-housing/price-model/rows';
import { DEFAULT_SETTINGS } from '@anchorage-housing/price-model/settings';

import { useRows } from '../lib/query';
import { neighborhoods } from '../owners/figures';
import { useOwners } from '../owners/useOwners';
import { councilMonthsSql, DWELLING_FACTS_SQL, listedParcelsSql, type CouncilMonth, type Facts } from '../queries/dwellings';
import { useQuery } from '../records/sql';
import { useRoomStore } from '../store';
import { useAreas } from './AreaPicker';
import type { Areas, GroupsSearch } from './areas';
import { inMonth, rentsOf, type Listed, type Listings } from './dwellings';

/** Every listed dwelling, once the tables are built. */
export function useDwellings(): { data: Listings | null; error: string | null } {
  const { data: owners, error } = useOwners();
  const facts = useQuery(DWELLING_FACTS_SQL);
  const data = useMemo(() => {
    if (!owners || facts.previous.length === 0) return null;
    const factsOf = new Map(facts.previous.map((f) => [String(f.id), f as unknown as Facts]));
    return {
      owners,
      dwellings: owners.dwellings.flatMap((d): Listed[] => {
        const fact = factsOf.get(d.id);
        return fact ? [{ ...fact, ...d, monthly: d.booked === null ? null : inMonth(d.revenue, d.nights) }] : [];
      }),
    };
  }, [owners, facts.previous]);
  return { data, error: error ?? facts.error };
}

/** The areas a link asks for, and the neighborhoods with enough listed dwellings to offer. One with too few can still come from a link, and has nothing to show. */
export function useListedAreas(search: GroupsSearch, data: Listings | null): { areas: Areas; councils: string[] } {
  const { councils, known } = useMemo(() => ({ councils: data ? neighborhoods(data.owners) : [], known: data ? [...data.owners.stock.keys()].filter((c) => c !== null) : [] }), [data]);
  return { areas: useAreas(search, known), councils };
}

/** Every month with a calendar, in each council. */
export function useCouncilMonths(): CouncilMonth[] {
  const model = useRoomStore((s) => s.estimates.assumptions.model);
  return useQuery(councilMonthsSql(model)).previous as unknown as CouncilMonth[];
}

/** The long-term rent each dwelling listed whole could ask, from the price model. Null until it is fitted, or with no posts to fit it on. */
export function useRents(dwellings: Listed[]): { rents: Map<string, number> | null; error: string | null } {
  const { rows: offers, error } = useRows<OfferRow>(OFFER_ROWS_SQL);
  const parcels = useQuery(listedParcelsSql(PARCEL_COLUMNS));
  return useMemo(() => {
    const problem = error?.message ?? parcels.error;
    if (!offers.length || !parcels.previous.length) return { rents: null, error: problem };
    try {
      const model = fitRent(prepare(offers, 'for_rent', DEFAULT_SETTINGS).examples, DEFAULT_SETTINGS);
      return { rents: rentsOf(model, dwellings, parcels.previous as unknown as (ParcelRow & { id: string })[]), error: problem };
    } catch (err) {
      return { rents: null, error: err instanceof Error ? err.message : String(err) };
    }
  }, [offers, parcels.previous, parcels.error, dwellings, error]);
}
