import { useId, useState, type FC, type ReactNode } from 'react';

import type { FactorName, RentQuery } from '@anchorage-housing/price-model/rent';

import { Slider } from '../components/Slider';
import { money } from '../format';
import { COLOR } from '../components/ui';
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
  const most = 1.05 * Math.max(typical, ...steps.map((s) => s.to));
  const pos = (dollars: number) => `${(100 * dollars) / most}%`;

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
        <ul className="space-y-1.5">
          <Row label="Typical rent" value={money(typical)}>
            <span className="absolute inset-y-0 left-0 rounded-r" style={{ width: pos(typical), background: COLOR.muted }} />
          </Row>
          {steps.map((s) => (
            <Row key={s.label} label={s.label} value={`${s.factor >= 1 ? '+' : '−'}${Math.abs(Math.round(100 * (s.factor - 1)))}%`}>
              <span
                className="absolute inset-y-0 rounded-sm transition-all duration-200 motion-reduce:transition-none"
                title={`${money(s.from)} to ${money(s.to)}`}
                style={{ left: pos(Math.min(s.from, s.to)), width: pos(Math.abs(s.to - s.from)), minWidth: 2, background: s.to >= s.from ? COLOR.primary : COLOR.booked }}
              />
            </Row>
          ))}
          <Row label={<b className="font-semibold">Our estimate</b>} value={<b className="font-semibold">{money(estimate.estimate)}</b>}>
            <span className="absolute inset-y-0 left-0 rounded-r transition-all duration-200 motion-reduce:transition-none" style={{ width: pos(estimate.estimate), background: COLOR.available }} />
          </Row>
        </ul>
        <p className="text-muted-foreground mt-3 text-xs">
          Likely asking rent: {money(estimate.low)} to {money(estimate.high)}. Learned from {rent.n.toLocaleString('en-US')} posts.
        </p>
      </div>
    </div>
  );
};

const Row: FC<{ label: ReactNode; value: ReactNode; children: ReactNode }> = ({ label, value, children }) => (
  <li className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)_3.5rem] items-center gap-3">
    <span>{label}</span>
    <span className="relative block h-4">{children}</span>
    <span className="text-right tabular-nums">{value}</span>
  </li>
);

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
