import { useState, type FC } from 'react';

import { hasDwelling, parcelSearchSql, rentQueryOf, saleQueryOf, type ParcelRow } from '@anchorage-housing/price-model/parcel';
import type { RentModel } from '@anchorage-housing/price-model/rent';
import type { SaleModel } from '@anchorage-housing/price-model/sale';

import { useRows } from '../lib/query';
import { DetailFields, type Details } from './details';
import type { Fitted } from './model';

const MIN_TYPED = 3;
const SHOWN = 12;

const dollars = (x: number) => `$${Math.round(x).toLocaleString('en-US')}`;
const nameOf = (p: ParcelRow) => [p.parcel_address ?? p.parcel_id, p.condo_unit_number && `#${p.condo_unit_number}`].filter(Boolean).join(' ');

/** Any parcel in the Muni, found by address, with the rent and sale price the models give it. */
export const ParcelEstimate: FC<{ fitted: Fitted }> = ({ fitted: { rent, sale, settings } }) => {
  const [typed, setTyped] = useState('');
  const [chosen, setChosen] = useState<ParcelRow | null>(null);
  const [details, setDetails] = useState<Details>({});
  const searching = typed.trim().length >= MIN_TYPED && !chosen;
  const { rows: found, isLoading } = useRows<ParcelRow>(parcelSearchSql(typed, SHOWN), { enabled: searching });

  return (
    <div className="rounded-lg border p-4 sm:p-5">
      <label className="block text-sm">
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
      {chosen && <Result parcel={chosen} details={details} onDetails={setDetails} rent={rent} sale={sale} coverage={settings.intervalCoverage} />}
    </div>
  );
};

const Result: FC<{ parcel: ParcelRow; details: Details; onDetails: (details: Details) => void; rent: RentModel; sale: SaleModel; coverage: number }> = ({
  parcel,
  details,
  onDetails,
  rent,
  sale,
  coverage,
}) => {
  const saleQuery = saleQueryOf(parcel);
  const rentEstimate = hasDwelling(parcel) ? rent.predict({ ...rentQueryOf(parcel), ...details }) : null;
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
    <div className="mt-4 space-y-4">
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt className="text-muted-foreground">{name}</dt>
            <dd>{value ?? 'Unknown'}</dd>
          </div>
        ))}
      </dl>
      {hasDwelling(parcel) && (
        <div>
          <p className="text-muted-foreground mb-2 text-sm">That is enough for an estimate. Add what you know of the home to sharpen it:</p>
          <DetailFields details={details} onChange={onDetails} />
        </div>
      )}
      <p className="text-xl">
        {rentEstimate ? (
          <>
            {dollars(rentEstimate.estimate)} a month{several && ' for each dwelling'}{' '}
            <span className="text-sm text-muted-foreground">
              ({dollars(rentEstimate.low)} to {dollars(rentEstimate.high)})
            </span>
          </>
        ) : (
          <span className="text-sm text-muted-foreground">No rent: the Muni counts no dwelling here.</span>
        )}
      </p>
      <p className="text-xl">
        {saleEstimate ? (
          <>
            {dollars(saleEstimate.estimate)} to buy{several && ' the whole parcel'}{' '}
            <span className="text-sm text-muted-foreground">
              ({dollars(saleEstimate.low)} to {dollars(saleEstimate.high)})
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
