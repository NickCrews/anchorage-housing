import { useId, useState, type FC, type ReactNode } from 'react';

import type { FactorName, RentQuery } from '@anchorage-housing/price-model/rent';

import { Slider } from '../components/Slider';
import { money } from '../format';
import { Bars, type BarRow } from '../reports/charts';
import { BLUE, GREY, ORANGE } from '../reports/colors';
import type { Fitted } from './model';

const KINDS: Record<string, string> = { apartment: 'Apartment', house: 'House', condo: 'Condo', townhouse: 'Townhouse', multiplex: 'Duplex or small building' };
const LABELS: Partial<Record<FactorName, string>> = {
  bedrooms: 'Bedrooms',
  bathrooms: 'Bathrooms',
  buildingKind: 'Kind of building',
  area: 'Neighborhood',
  landValue: 'Land value',
  buildingValue: 'Building value',
  livingUnits: 'Dwellings on the parcel',
  yearBuilt: 'Year built',
  parcel: 'Parcel type',
};
const PARCEL: FactorName[] = ['parcel', 'landValue', 'buildingValue', 'livingUnits', 'yearBuilt'];

/** A dwelling the reader makes up, and how each fact moves its rent from the typical one to the estimate. */
export const BuildRent: FC<{ fitted: Fitted }> = ({ fitted: { rent, areas } }) => {
  const [home, setHome] = useState({ bedrooms: 3, bathrooms: 2, buildingKind: 'house', area: '', matched: true, land: 120, building: 330, homes: 1, year: 1985 });
  const set = (change: Partial<typeof home>) => setHome({ ...home, ...change });
  const query: RentQuery = {
    bedrooms: home.bedrooms,
    bathrooms: home.bathrooms,
    buildingKind: home.buildingKind,
    area: home.area || null,
    ...(home.matched && {
      landValue: home.land * 1000 * home.homes,
      buildingValue: home.building * 1000 * home.homes,
      livingUnits: home.homes,
      yearBuilt: home.year,
      parcelType: home.buildingKind === 'condo' ? 'CONDO' : home.homes > 4 ? 'APARTMENT' : 'RESIDENTIAL',
    }),
  };
  const { typical, factors } = rent.explain(query);
  const shown = factors.filter((f) => LABELS[f.name] && (home.matched || !PARCEL.includes(f.name)));
  const rest = factors.filter((f) => !shown.includes(f)).reduce((product, f) => product * f.factor, 1);
  let at = typical;
  const steps = [...shown.map((f) => ({ label: LABELS[f.name]!, factor: f.factor })), { label: 'What we were not told', factor: rest }].map((s) => {
    const from = at;
    at *= s.factor;
    return { ...s, from, to: at };
  });
  const estimate = rent.predict(query);
  const rows: BarRow[] = [
    { key: 'typical', name: 'Typical rent', color: GREY, marks: [{ value: typical, text: money(typical) }] },
    ...steps.map((s): BarRow => ({
      key: s.label,
      name: s.label,
      color: s.to >= s.from ? BLUE : ORANGE,
      marks: [{ from: s.from, value: s.to, text: `${s.factor >= 1 ? '+' : '−'}${Math.abs(Math.round(100 * (s.factor - 1)))}%`, tip: `${money(s.from)} to ${money(s.to)}` }],
    })),
    { key: 'estimate', name: 'Our estimate', isPicked: true, color: GREY, marks: [{ value: estimate.estimate, text: money(estimate.estimate) }] },
  ];

  return (
    <div className="space-y-5 rounded-lg border p-4 text-sm sm:p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Slider label="Bedrooms" min={0} max={4} value={home.bedrooms} onChange={(bedrooms) => set({ bedrooms })} />
        <Slider label="Bathrooms" min={1} max={4} value={home.bathrooms} onChange={(bathrooms) => set({ bathrooms })} />
        <Choice label="Kind of building" value={home.buildingKind} onChange={(buildingKind) => set({ buildingKind })}>
          {Object.entries(KINDS).map(([kind, label]) => (
            <option key={kind} value={kind}>
              {label}
            </option>
          ))}
        </Choice>
        <Choice label="Neighborhood" value={home.area} onChange={(area) => set({ area })}>
          <option value="">Another, with few posts</option>
          {areas.map((a) => (
            <option key={a} value={a}>
              {a === 'anchorage' ? 'Not given' : a}
            </option>
          ))}
        </Choice>
        <label className="flex cursor-pointer items-center gap-2 sm:col-span-2">
          <input type="checkbox" checked={home.matched} onChange={(e) => set({ matched: e.target.checked })} />
          The post gives an address, so we have the Muni's record
        </label>
        {home.matched && (
          <>
            <Slider label="Land value for each dwelling, $" unit="k" min={10} max={400} value={home.land} onChange={(land) => set({ land })} />
            <Slider label="Building value for each dwelling, $" unit="k" min={30} max={900} value={home.building} onChange={(building) => set({ building })} />
            <Slider label="Dwellings on the parcel" max={40} value={home.homes} onChange={(homes) => set({ homes })} />
            <Slider label="Year built" min={1940} max={2025} value={home.year} onChange={(year) => set({ year })} />
          </>
        )}
      </div>
      <div className="border-t pt-4" aria-live="polite">
        <Bars rows={rows} />
        <p className="text-muted-foreground mt-3 text-xs">
          Likely asking rent: {money(estimate.low)} to {money(estimate.high)}. Learned from {rent.n.toLocaleString('en-US')} posts.
        </p>
      </div>
    </div>
  );
};

const Choice: FC<{ label: string; value: string; onChange: (value: string) => void; children: ReactNode }> = ({ label, value, onChange, children }) => {
  const id = useId();
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="bg-background mt-1 block w-full rounded-md border px-2 py-1.5">
        {children}
      </select>
    </div>
  );
};
