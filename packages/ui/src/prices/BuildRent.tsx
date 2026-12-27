import { useId, useState, type FC, type ReactNode } from 'react';

import { DETAIL_FEATURES, type Feature, type RentQuery } from '@anchorage-housing/price-model/rent';

import { Slider } from '../estimates/Decide';
import { money } from '../format';
import { COLOR } from '../story/ui';
import { DetailFields, type Details } from './details';
import type { Fitted } from './model';

/** The parcel's type and dwellings behind each kind of building. */
const KINDS = {
  house: { label: 'House', parcelType: 'RESIDENTIAL', homes: [1, 1] },
  multiplex: { label: 'Duplex to fourplex', parcelType: 'RESIDENTIAL', homes: [2, 4] },
  apartment: { label: 'Apartment building', parcelType: 'APARTMENT', homes: [3, 60] },
  condo: { label: 'Condo', parcelType: 'CONDO', homes: [1, 1] },
} as const;
type Kind = keyof typeof KINDS;

const LABELS: Partial<Record<Feature, string>> = {
  area: 'Neighborhood',
  buildingKind: 'Kind of building',
  livingUnits: 'Homes on the parcel',
  landValue: 'Land value',
  buildingValue: 'Building value',
  yearBuilt: 'Year built',
  bedrooms: 'Bedrooms',
  bathrooms: 'Bathrooms',
  sqft: 'Square feet',
  furnished: 'Furnished or not',
  utilitiesIncluded: 'Utilities included or not',
};

interface Bar {
  label: string;
  from: number;
  to: number;
}

/** A parcel the reader makes up, the rent it alone suggests, and what each detail they add changes. */
export const BuildRent: FC<{ fitted: Fitted }> = ({ fitted: { rent } }) => {
  const [parcel, setParcel] = useState({ kind: 'house' as Kind, homes: 1, area: '', land: 120, building: 330, year: 1985 });
  const [details, setDetails] = useState<Details>({});
  const set = (change: Partial<typeof parcel>) => setParcel({ ...parcel, ...change });
  const { parcelType, homes } = KINDS[parcel.kind];
  const query: RentQuery = {
    parcelType,
    livingUnits: parcel.homes,
    landValue: parcel.kind === 'condo' ? null : parcel.land * 1000 * parcel.homes,
    buildingValue: parcel.building * 1000 * parcel.homes,
    yearBuilt: parcel.year,
    // A council with too few posts for a rent of its own has no name to the model.
    area: parcel.area || 'Another council',
    ...details,
  };
  const { typical, factors } = rent.explain(query);
  const isDetail = (name: Feature) => (DETAIL_FEATURES as readonly Feature[]).includes(name);
  let at = typical;
  const bars: (Bar & { detail: boolean })[] = [];
  for (const { name, factor } of factors) {
    const from = at;
    at *= factor;
    const known = isDetail(name) ? query[name as keyof Details] != null : name !== 'landValue' || parcel.kind !== 'condo';
    if (LABELS[name] && known) bars.push({ label: LABELS[name], from, to: at, detail: isDetail(name) });
  }
  const ofParcel = bars.filter((b) => !b.detail);
  const ofDetails = bars.filter((b) => b.detail);
  const parcelAlone = ofParcel.at(-1)?.to ?? typical;
  const estimate = rent.predict(query);
  const most = 1.05 * Math.max(typical, ...bars.map((b) => b.to));
  const pos = (dollars: number) => `${(100 * dollars) / most}%`;

  const total = (label: string, dollars: number, color: string) => (
    <Row label={<b className="font-semibold">{label}</b>} value={<b className="font-semibold">{money(dollars)}</b>}>
      <span className="absolute inset-y-0 left-0 rounded-r transition-all duration-200 motion-reduce:transition-none" style={{ width: pos(dollars), background: color }} />
    </Row>
  );
  const step = (b: Bar) => {
    const percent = Math.round(100 * (b.to / b.from - 1));
    return (
      <Row key={b.label} label={b.label} value={`${percent >= 0 ? '+' : '−'}${Math.abs(percent)}%`}>
        <span
          className="absolute inset-y-0 rounded-sm transition-all duration-200 motion-reduce:transition-none"
          title={`${money(b.from)} to ${money(b.to)}`}
          style={{ left: pos(Math.min(b.from, b.to)), width: pos(Math.abs(b.to - b.from)), minWidth: 2, background: b.to >= b.from ? COLOR.primary : COLOR.booked }}
        />
      </Row>
    );
  };

  return (
    <div className="space-y-5 rounded-lg border p-4 text-sm sm:p-5">
      <div>
        <p className="mb-3 font-medium">What the Muni records of the parcel</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Choice
            label="Kind of building"
            value={parcel.kind}
            onChange={(value) => {
              const kind = value as Kind;
              set({ kind, homes: KINDS[kind].homes[0] });
            }}
          >
            {Object.entries(KINDS).map(([kind, { label }]) => (
              <option key={kind} value={kind}>
                {label}
              </option>
            ))}
          </Choice>
          <Choice label="Neighborhood" value={parcel.area} onChange={(area) => set({ area })}>
            <option value="">Another, with few posts</option>
            {rent.areas.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </Choice>
          {homes[1] > homes[0] && <Slider label="Homes on the parcel" min={homes[0]} max={homes[1]} value={parcel.homes} onChange={(n) => set({ homes: n })} />}
          {parcel.kind !== 'condo' && <Slider label="Land value for each home, $" unit="k" min={10} max={400} value={parcel.land} onChange={(land) => set({ land })} />}
          <Slider label="Building value for each home, $" unit="k" min={30} max={900} value={parcel.building} onChange={(building) => set({ building })} />
          <Slider label="Year built" min={1940} max={2025} value={parcel.year} onChange={(year) => set({ year })} />
        </div>
      </div>
      <div className="border-t pt-4">
        <p className="mb-3 font-medium">What you know of the home, if anything</p>
        <DetailFields details={details} onChange={setDetails} />
      </div>
      <div className="border-t pt-4" aria-live="polite">
        <ul className="space-y-1.5">
          <Row label="Typical rent" value={money(typical)}>
            <span className="absolute inset-y-0 left-0 rounded-r" style={{ width: pos(typical), background: COLOR.muted }} />
          </Row>
          {ofParcel.map(step)}
          {total(ofDetails.length ? 'From the parcel alone' : 'Our estimate, from the parcel alone', parcelAlone, ofDetails.length ? COLOR.muted : COLOR.available)}
          {ofDetails.map(step)}
          {ofDetails.length > 0 && total('Our estimate', estimate.estimate, COLOR.available)}
        </ul>
        <p className="text-muted-foreground mt-3 text-xs">
          Likely asking rent: {money(estimate.low)} to {money(estimate.high)}.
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
