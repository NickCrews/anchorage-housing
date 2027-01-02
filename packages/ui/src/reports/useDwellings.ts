import { useMemo } from 'react';

import { PARCEL_COLUMNS, type ParcelRow } from '@anchorage-housing/price-model/parcel';
import { prepare } from '@anchorage-housing/price-model/prepare';
import { fitRent } from '@anchorage-housing/price-model/rent';
import { OFFER_ROWS_SQL, type OfferRow } from '@anchorage-housing/price-model/rows';
import { DEFAULT_SETTINGS } from '@anchorage-housing/price-model/settings';

import { useRows } from '../lib/query';
import type { Dwelling } from '../owners/figures';
import { useOwners } from '../owners/useOwners';
import { dwellingMonthsSql, DWELLING_FACTS_SQL, listedParcelsSql, type DwellingMonth, type Facts } from '../queries/dwellings';
import { useQuery } from '../records/sql';
import { useRoomStore } from '../store';
import { inMonth, monthsOf, rentsOf, type Listed, type Listings, type Month } from './dwellings';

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

function useDwellingMonths(): DwellingMonth[] {
  const model = useRoomStore((s) => s.estimates.assumptions.model);
  return useQuery(dwellingMonthsSql(model)).previous as unknown as DwellingMonth[];
}

/** Every month with a calendar, over all listed dwellings. */
export function useMonths(): Month[] {
  const rows = useDwellingMonths();
  return useMemo(() => monthsOf(rows), [rows]);
}

/** The same over each of some groups of dwellings. */
export function useGroupMonths(groups: Dwelling[][]): Month[][] {
  const rows = useDwellingMonths();
  return useMemo(
    () =>
      groups.map((dwellings) => {
        const ids = new Set(dwellings.map((d) => d.id));
        return monthsOf(rows.filter((m) => ids.has(m.id)));
      }),
    [rows, groups],
  );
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
