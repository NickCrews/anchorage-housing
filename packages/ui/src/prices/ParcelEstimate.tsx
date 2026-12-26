import { useState, type FC } from 'react';

import { hasDwelling, parcelSearchSql, rentQueryOf, saleQueryOf, type ParcelRow } from '@anchorage-housing/price-model/parcel';
import type { RentModel } from '@anchorage-housing/price-model/rent';
import type { SaleModel } from '@anchorage-housing/price-model/sale';

import { useRows } from '../lib/query';
import type { Fitted } from './model';

const MIN_TYPED = 3;
const SHOWN = 12;

const dollars = (x: number) => `$${Math.round(x).toLocaleString('en-US')}`;
const nameOf = (p: ParcelRow) => [p.parcel_address ?? p.parcel_id, p.condo_unit_number && `#${p.condo_unit_number}`].filter(Boolean).join(' ');

/** Any parcel in the Muni, found by address, with the rent and sale price the models give it. */
export const ParcelEstimate: FC<{ fitted: Fitted }> = ({ fitted: { rent, parcelRent, sale, settings } }) => {
  const [typed, setTyped] = useState('');
  const [chosen, setChosen] = useState<ParcelRow | null>(null);
  const [bedrooms, setBedrooms] = useState<number | null>(null);
  const searching = typed.trim().length >= MIN_TYPED && !chosen;
  const { rows: found, isLoading } = useRows<ParcelRow>(parcelSearchSql(typed, SHOWN), { enabled: searching });

  return (
    <div className="rounded-lg border p-4 sm:p-5">
      <div className="grid grid-cols-[1fr_8rem] gap-3">
        <label className="text-sm">
          Address or parcel id
          <input
            className="bg-background mt-1 w-full rounded-md border px-2 py-1.5"
            value={typed}
            placeholder="160 Crystal Mountain"
            onChange={(e) => {
              setTyped(e.target.value);
              setChosen(null);
            }}
          />
        </label>
        <label className="text-sm">
          Bedrooms
          <input
            className="bg-background mt-1 w-full rounded-md border px-2 py-1.5"
            type="number"
            min={0}
            placeholder="Unknown"
            value={bedrooms ?? ''}
            onChange={(e) => setBedrooms(e.target.value === '' ? null : Number(e.target.value))}
          />
        </label>
      </div>
      {searching && !isLoading && (
        <ul className="mt-1 divide-y rounded border text-sm">
          {found.map((p) => (
            <li key={p.parcel_id}>
              <button
                className="w-full px-2 py-1 text-left hover:bg-muted"
                onClick={() => {
                  setChosen(p);
                  setTyped(nameOf(p));
                }}
              >
                {nameOf(p)} <span className="text-muted-foreground">{[p.parcel_type, p.community_council].filter(Boolean).join(', ')}</span>
              </button>
            </li>
          ))}
          {!found.length && <li className="px-2 py-1 text-muted-foreground">No parcel's address starts with that. The Muni writes RD, ST and AVE.</li>}
        </ul>
      )}
      {chosen && <Result parcel={chosen} bedrooms={bedrooms} rent={bedrooms === null ? parcelRent : rent} sale={sale} coverage={settings.intervalCoverage} />}
    </div>
  );
};

const Result: FC<{ parcel: ParcelRow; bedrooms: number | null; rent: RentModel | null; sale: SaleModel; coverage: number }> = ({
  parcel,
  bedrooms,
  rent,
  sale,
  coverage,
}) => {
  const saleQuery = saleQueryOf(parcel);
  const rentEstimate = rent && hasDwelling(parcel) ? rent.predict({ ...rentQueryOf(parcel), bedrooms }) : null;
  const saleEstimate = saleQuery && sale.n > 0 ? sale.predict(saleQuery) : null;
  const facts: [string, string | null][] = [
    ['Land value', parcel.appraised_land_value === null ? null : dollars(parcel.appraised_land_value)],
    ['Building value', parcel.appraised_building_value === null ? null : dollars(parcel.appraised_building_value)],
    ['Dwellings', String(parcel.total_living_units ?? 0)],
    ['Year built', parcel.year_built === null ? null : String(parcel.year_built)],
    ['Type', parcel.parcel_type],
    ['Council', parcel.community_council],
  ];
  const several = (parcel.total_living_units ?? 0) > 1;
  return (
    <div className="mt-3 space-y-2">
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt className="text-muted-foreground">{name}</dt>
            <dd>{value ?? 'Unknown'}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xl">
        {rentEstimate ? (
          <>
            {dollars(rentEstimate.estimate)} a month{several && ' for each dwelling'}{' '}
            <span className="text-sm text-muted-foreground">
              ({dollars(rentEstimate.low)} to {dollars(rentEstimate.high)}, from {rent!.n} offers)
            </span>
          </>
        ) : (
          <span className="text-sm text-muted-foreground">
            {hasDwelling(parcel) ? 'Too few offers match a parcel to estimate a rent.' : 'No rent: the Muni counts no dwelling here.'}
          </span>
        )}
      </p>
      <p className="text-xl">
        {saleEstimate ? (
          <>
            {dollars(saleEstimate.estimate)} to buy{several && ' the whole parcel'}{' '}
            <span className="text-sm text-muted-foreground">
              ({dollars(saleEstimate.low)} to {dollars(saleEstimate.high)}, from {sale.n} offers)
            </span>
          </>
        ) : (
          <span className="text-sm text-muted-foreground">No sale price: the Muni appraises this parcel at nothing.</span>
        )}
      </p>
      <p className="text-xs text-muted-foreground">The ranges hold about {Math.round(coverage * 100)}% of the asking prices the models were tested on.</p>
    </div>
  );
};
