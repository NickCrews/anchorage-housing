import { useId, type FC, type ReactNode } from 'react';

import { InfoTip } from '../../components/InfoTip';
import { int, money } from '../../format';
import { DEFAULTS, RANGES, type Settings } from './settings';

type Change = (change: Partial<Settings>) => void;

const Labelled: FC<{ label: string; about?: string; children: ReactNode }> = ({ label, about, children }) => (
  <fieldset className="min-w-0">
    <legend className="mb-1 flex items-center gap-1 text-xs font-medium">
      {label}
      {about && <InfoTip label={label} text={about} />}
    </legend>
    {children}
  </fieldset>
);

function Pick<T extends string>({ label, about, value, options, onChange }: { label: string; about?: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  return (
    <Labelled label={label} about={about}>
      <select aria-label={label} className="bg-background h-8 w-full rounded-md border px-2 text-sm" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Labelled>
  );
}

const Slide: FC<{ name: keyof typeof RANGES; label: string; about?: string; settings: Settings; show: (value: number) => string; onChange: Change }> = ({ name, label, about, settings, show, onChange }) => {
  const id = useId();
  const value = settings[name];
  return (
    <div>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-1 font-medium">
          <label htmlFor={id}>{label}</label>
          {about && <InfoTip label={label} text={about} />}
        </span>
        <span className="tabular-nums">{show(value)}</span>
      </div>
      <input id={id} type="range" {...RANGES[name]} value={value} aria-valuetext={show(value)} onChange={(e) => onChange({ [name]: Number(e.target.value) })} className="accent-primary mt-1 block h-5 w-full cursor-pointer" />
    </div>
  );
};

const percent = (n: number) => `${n}%`;
const yearly = (n: number) => `${money(n)} a year`;

/** The policy, and what we assume about owners. */
export const Controls: FC<{ settings: Settings; onChange: Change }> = ({ settings, onChange }) => {
  const { formula } = settings;
  const slide = { settings, onChange };
  const changed = Object.keys(DEFAULTS).some((key) => settings[key as keyof Settings] !== DEFAULTS[key as keyof Settings]);
  return (
    <div className="space-y-4">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-semibold">The policy</h2>
        {changed && (
          <button type="button" onClick={() => onChange(DEFAULTS)} className="text-primary text-xs underline">
            Reset
          </button>
        )}
      </div>
      <Pick
        label="Where it applies"
        value={settings.scope}
        options={[
          { value: 'girdwood', label: 'Girdwood only' },
          { value: 'muni', label: 'The whole Muni' },
        ]}
        onChange={(scope) => onChange({ scope })}
      />
      <Pick
        label="What the owner gets"
        about="The first takes the building's value off the tax bill, so owners of expensive buildings get more. The second takes the same dollars off each bill, but never more than the tax on the building. The third is paid by check, so it can be more than the tax."
        value={formula}
        options={[
          { value: 'exempt', label: 'Building exempt from tax' },
          { value: 'credit', label: 'Fixed amount off the tax bill' },
          { value: 'cash', label: 'Cash payment' },
        ]}
        onChange={(next) => onChange({ formula: next })}
      />
      {formula === 'exempt' ? (
        <Slide name="percent" label="Part of the building exempt" about="State law allows this for the building, not for the land under it." show={percent} {...slide} />
      ) : (
        <Slide name="amount" label="Amount" show={yearly} {...slide} />
      )}
      {formula !== 'cash' && (
        <Pick
          label="Taxes given up"
          about="A Girdwood tax bill is about half school tax and half Girdwood's own service-area tax. Whether an exemption can cover only some of these is a question for the Municipal Attorney."
          value={settings.levies}
          options={[
            { value: 'all', label: 'All property taxes' },
            { value: 'noschool', label: 'All but school taxes' },
            { value: 'local', label: 'Only the service area’s' },
          ]}
          onChange={(levies) => onChange({ levies })}
        />
      )}
      {formula !== 'cash' && (
        <Pick
          label="Part of the building covered"
          about="The state law lets the Muni exempt the whole building when one dwelling in it is converted. That is worth much more to an owner with an accessory apartment."
          value={settings.covers}
          options={[
            { value: 'dwelling', label: 'The converted dwelling' },
            { value: 'structure', label: 'The whole building' },
          ]}
          onChange={(covers) => onChange({ covers })}
        />
      )}
      <Pick
        label="Who can get it"
        value={settings.who}
        options={[
          { value: 'all', label: 'Any owner' },
          { value: 'small', label: 'Owners with one or two listed' },
          { value: 'local', label: 'Owners who live in the Muni' },
        ]}
        onChange={(who) => onChange({ who })}
      />
      <Slide name="max" label="Most dwellings allowed" show={(n) => (n === 0 ? 'No limit' : int(n))} {...slide} />
      <Slide name="years" label="Years each dwelling gets it" show={(n) => (n === 1 ? '1 year' : `${n} years`)} {...slide} />

      <details className="group border-t pt-3">
        <summary className="cursor-pointer text-sm font-semibold">What we assume</summary>
        <div className="mt-3 space-y-4">
          <Slide name="earnings" label="Airbnb earnings" about="Compared with our estimate of each dwelling's year. Our estimates run above AirROI's averages, so we start below 100%." show={(n) => `${n}% of our estimate`} {...slide} />
          <Slide name="strCosts" label="Costs of short-term renting" about="Cleaning, supplies, utilities, insurance, repairs and management, as a part of what guests pay. An owner who pays a manager may spend half or more." show={percent} {...slide} />
          <Slide name="rent" label="Long-term rent" about="Compared with our estimate of each dwelling's rent, unfurnished." show={(n) => `${n}% of our estimate`} {...slide} />
          <Slide name="ltrCosts" label="Costs of long-term renting" about="Repairs, management and empty months, as a part of the rent. The tenant is assumed to pay for utilities." show={percent} {...slide} />
          <Slide name="ownUse" label="Worth of staying there" about="What a year of their own stays is worth to an owner who keeps the dwelling partly for their own use. A long-term tenant ends those stays." show={yearly} {...slide} />
          <Slide name="anyway" label="Would have changed anyway" about="Owners who were about to rent long-term collect the benefit too, though it changes nothing. No one can tell them apart." show={(n) => `${n}% of dwellings`} {...slide} />
        </div>
      </details>
    </div>
  );
};
