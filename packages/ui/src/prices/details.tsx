import type { FC } from 'react';

import type { RentQuery } from '@anchorage-housing/price-model/rent';

/** What a reader can tell the model of a dwelling beyond its parcel. */
export type Details = Pick<RentQuery, 'bedrooms' | 'bathrooms' | 'sqft' | 'furnished' | 'utilitiesIncluded'>;

const NUMBERS = [
  { key: 'bedrooms', label: 'Bedrooms', step: 1 },
  { key: 'bathrooms', label: 'Bathrooms', step: 0.5 },
  { key: 'sqft', label: 'Square feet', step: 50 },
] as const;
const FLAGS = [
  { key: 'furnished', label: 'Furnished' },
  { key: 'utilitiesIncluded', label: 'Utilities included' },
] as const;

const input = 'bg-background mt-1 block w-full rounded-md border px-2 py-1.5';

/** A field for each detail, all of them optional. */
export const DetailFields: FC<{ details: Details; onChange: (details: Details) => void }> = ({ details, onChange }) => (
  <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
    {NUMBERS.map(({ key, label, step }) => (
      <label key={key}>
        {label}
        <input
          className={input}
          type="number"
          min={0}
          step={step}
          placeholder="Unknown"
          value={details[key] ?? ''}
          onChange={(e) => onChange({ ...details, [key]: e.target.value === '' ? null : Number(e.target.value) })}
        />
      </label>
    ))}
    {FLAGS.map(({ key, label }) => (
      <label key={key}>
        {label}
        <select
          className={input}
          value={details[key] == null ? '' : details[key] ? 'yes' : 'no'}
          onChange={(e) => onChange({ ...details, [key]: e.target.value === '' ? null : e.target.value === 'yes' })}
        >
          <option value="">Unknown</option>
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </select>
      </label>
    ))}
  </div>
);
