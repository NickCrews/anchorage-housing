import { useMemo } from 'react';

import { dwellingEarningsSql } from '../queries/dwellings';
import { COUNCIL_DWELLINGS_SQL, OWNED_DWELLINGS_SQL, OWNERS_AND_OPERATORS_SQL } from '../queries/owners';
import { useQuery } from '../records/sql';
import { useRoomStore } from '../store';
import { groupBy, type Basis, type Data, type Dwelling, type OperatedBy, type Place, type Sort } from './figures';

/** The fewest nights on record to say how often a dwelling is booked, or what it earns in a month. */
const MIN_NIGHTS = 30;

/** Every dwelling, owner and operator, once the tables are built. */
export function useOwners(): { data: Data | null; error: string | null } {
  const model = useRoomStore((s) => s.estimates.assumptions.model);
  const dwellings = useQuery(OWNED_DWELLINGS_SQL, 'owners');
  const people = useQuery(OWNERS_AND_OPERATORS_SQL, 'owners');
  const stock = useQuery(COUNCIL_DWELLINGS_SQL, 'owners');
  const earned = useQuery(dwellingEarningsSql(model), 'owners');
  const data = useMemo(() => {
    if (dwellings.previous.length === 0 || people.previous.length === 0 || stock.previous.length === 0 || earned.previous.length === 0) return null;
    const earnedBy = new Map(earned.previous.map((r) => [String(r.id), r]));
    const all = dwellings.previous.map((r): Dwelling => {
      const earned = earnedBy.get(String(r.dwelling_id));
      const nights = Number(earned?.nights ?? 0);
      const shareOf = (some: unknown) => (nights < MIN_NIGHTS ? null : Number(some) / nights);
      return {
        id: String(r.dwelling_id),
        council: r.community_council === null ? null : String(r.community_council),
        isWhole: r.is_whole === true,
        parcel: r.parcel_id === null ? null : String(r.parcel_id),
        owner: r.owner_id === null ? null : String(r.owner_id),
        place: r.place as Place,
        basis: r.basis as Basis,
        sort: r.sort as Sort | null,
        isCompany: r.is_company === true,
        isExempt: r.is_exempt === true,
        voterHere: r.voter_here === true,
        hasVoter: r.has_voter === true,
        billedHere: r.billed_here === true,
        listings: r.listing_ids as string[],
        operators: r.operator_ids as string[],
        ownOperators: r.own_operator_ids as string[],
        operatedBy: r.operated_by as OperatedBy,
        revenue: Number(earned?.revenue ?? 0),
        revenueLow: Number(earned?.low ?? 0),
        revenueHigh: Number(earned?.high ?? 0),
        nights,
        booked: shareOf(earned?.booked),
        offered: shareOf(earned?.offered),
      };
    });
    const owned = groupBy(all, (d) => [d.owner]);
    const run = groupBy(all, (d) => d.operators);
    return {
      dwellings: all,
      people: new Map(
        people.previous.map((r) => {
          const id = String(r.id);
          return [id, { id, sort: r.sort === 'not_owner' ? null : (r.sort as Sort), place: r.place as Place, owns: owned.get(id) ?? [], runs: run.get(id) ?? [] }];
        }),
      ),
      stock: new Map(stock.previous.map((r) => [r.community_council === null ? null : String(r.community_council), Number(r.dwellings)])),
    };
  }, [dwellings.previous, people.previous, earned.previous, stock.previous]);
  return { data, error: dwellings.error ?? people.error ?? earned.error ?? stock.error };
}
