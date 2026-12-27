import type { FC, ReactNode } from 'react';

import { MARKETS } from '@anchorage-housing/price-model/markets';
import { DEFAULT_SETTINGS, type ModelSettings } from '@anchorage-housing/price-model/settings';

import { pct1 } from '../format';

const PARCEL_TYPES = ['RESIDENTIAL', 'CONDO', 'APARTMENT', 'MH PARK', 'COMMERCIAL', 'OTHER'];
const FEATURE_LABELS: Record<keyof ModelSettings['features'], string> = {
  bedrooms: 'Bedrooms',
  bathrooms: 'Bathrooms',
  sqft: 'Square feet',
  buildingKind: 'Kind of building',
  area: 'Community council or market',
  furnished: 'Furnished',
  utilitiesIncluded: 'Utilities included',
  postedYear: 'Year posted',
  landValue: 'Parcel land value',
  buildingValue: 'Parcel building value',
  livingUnits: 'Dwellings on the parcel',
  yearBuilt: 'Year built',
};

function Field({ label, children, note }: { label: string; children: ReactNode; note?: string }) {
  return (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      <div className="mt-1">{children}</div>
      {note ? <p className="mt-1 text-xs text-muted-foreground">{note}</p> : null}
    </label>
  );
}

const input = 'w-full rounded border bg-background px-2 py-1 text-sm';

function toggle<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/** Every judgement the model makes, for the reader to change. The page above refits to them. */
export const Settings: FC<{ settings: ModelSettings; onChange: (settings: ModelSettings) => void }> = ({ settings, onChange }) => {
  const set = <K extends keyof ModelSettings>(key: K, value: ModelSettings[K]) => onChange({ ...settings, [key]: value });
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Field label="Markets" note="Where the post or its group says the place is. None ticked trains on all.">
        <div className="flex flex-wrap gap-2">
          {MARKETS.map((m) => (
            <label key={m} className="flex items-center gap-1 text-sm">
              <input type="checkbox" checked={settings.markets.includes(m)} onChange={() => set('markets', toggle(settings.markets, m))} />
              {m}
            </label>
          ))}
        </div>
      </Field>
      <Field label="Reposts" note="The same text with a new price or date, or the same parcel advertised again.">
        <select className={input} value={settings.dedupe} onChange={(e) => set('dedupe', e.target.value as ModelSettings['dedupe'])}>
          <option value="reposts">Count once, at the latest price</option>
          <option value="none">Count every post</option>
        </select>
      </Field>
      <Field label="Posted since">
        <input className={input} type="date" value={settings.postedSince ?? ''} onChange={(e) => set('postedSince', e.target.value || null)} />
      </Field>
      <Field label="Monthly rents kept, dollars">
        <div className="flex gap-2">
          <input className={input} type="number" value={settings.rentRange[0]} onChange={(e) => set('rentRange', [Number(e.target.value), settings.rentRange[1]])} />
          <input className={input} type="number" value={settings.rentRange[1]} onChange={(e) => set('rentRange', [settings.rentRange[0], Number(e.target.value)])} />
        </div>
      </Field>
      <Field label="Rent model features">
        <div className="grid grid-cols-2 gap-1">
          {(Object.keys(FEATURE_LABELS) as (keyof ModelSettings['features'])[]).map((f) => (
            <label key={f} className="flex items-center gap-1 text-sm">
              <input type="checkbox" checked={settings.features[f]} onChange={() => set('features', { ...settings.features, [f]: !settings.features[f] })} />
              {FEATURE_LABELS[f]}
            </label>
          ))}
        </div>
      </Field>
      <Field label={`Ridge penalty: ${settings.ridgeLambda}`} note="Higher trusts facts that few posts have less.">
        <input className="w-full" type="range" min={0.5} max={20} step={0.5} value={settings.ridgeLambda} onChange={(e) => set('ridgeLambda', Number(e.target.value))} />
      </Field>
      <Field label={`Weight of a rent post with no parcel: ${settings.unmatchedWeight}`} note="Against 1 for a post matched to the Muni's record.">
        <input className="w-full" type="range" min={0.05} max={1} step={0.05} value={settings.unmatchedWeight} onChange={(e) => set('unmatchedWeight', Number(e.target.value))} />
      </Field>
      <Field label={`Fewest offers for its own area: ${settings.minAreaCount}`}>
        <input className="w-full" type="range" min={1} max={60} step={1} value={settings.minAreaCount} onChange={(e) => set('minAreaCount', Number(e.target.value))} />
      </Field>
      <Field label={`Interval coverage: ${pct1(settings.intervalCoverage)}`}>
        <input className="w-full" type="range" min={0.5} max={0.95} step={0.05} value={settings.intervalCoverage} onChange={(e) => set('intervalCoverage', Number(e.target.value))} />
      </Field>
      <Field label="Parcel types for sale multiples" note="Types whose appraisal stands for the one dwelling offered.">
        <div className="flex flex-wrap gap-2">
          {PARCEL_TYPES.map((t) => (
            <label key={t} className="flex items-center gap-1 text-sm">
              <input type="checkbox" checked={settings.saleParcelTypes.includes(t)} onChange={() => set('saleParcelTypes', toggle(settings.saleParcelTypes, t))} />
              {t}
            </label>
          ))}
        </div>
      </Field>
      <div>
        <button type="button" className="rounded-md border px-3 py-1.5 text-sm" onClick={() => onChange(DEFAULT_SETTINGS)}>
          Back to our choices
        </button>
      </div>
    </div>
  );
};
