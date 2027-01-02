import { Dialog, DialogContent, DialogDescription, DialogTitle, Spinner } from '@sqlrooms/ui';
import { useEffect, useId, useState, type FC, type ReactNode } from 'react';

import { int, money, monthName, pct1 } from '../format';
import { DEFAULT_ASSUMPTIONS, isDefault, MODELS, type Assumptions } from '@anchorage-housing/booking-model/assumptions';
import { lastMonthOfSql, typicalSql, type Typical } from '../queries/estimates';
import { useQuery } from '../records/sql';
import { MethodLink } from '../methods/MethodLink';
import { useRoomStore } from '../store';

/**
 * How bookings and earnings are estimated, worked through for one listing or
 * the typical one, with the assumptions a reader can change. One dialog for
 * the whole site: whatever shows an estimate opens it with `explain`.
 */
export const EstimatesDialog: FC = () => {
  const dialog = useRoomStore((s) => s.estimates.dialog);
  const close = useRoomStore((s) => s.estimates.closeDialog);
  return (
    <Dialog open={dialog !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent className="flex max-h-[calc(100dvh-3rem)] w-[min(44rem,calc(100vw-1.5rem))] max-w-none flex-col gap-0 rounded-lg p-0">
        <header className="border-b px-5 py-3.5 pr-12">
          <DialogTitle>How bookings and earnings are estimated</DialogTitle>
          <DialogDescription className="mt-1.5">
            Airbnb does not say whether a closed night was booked, or what a guest paid. <MethodLink method="booking">How we estimate it</MethodLink> explains the choices below. Change one, and every page of the site follows, until you reload the page.
          </DialogDescription>
        </header>
        <div className="text-muted-foreground min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-4 text-[13px] leading-relaxed">
          <Sums listing={dialog?.listing ?? null} />
          <Choices />
        </div>
        <Effect />
      </DialogContent>
    </Dialog>
  );
};

const Section: FC<{ title: string; children: ReactNode }> = ({ title, children }) => (
  <section className="space-y-2">
    <h3 className="text-foreground text-sm font-semibold">{title}</h3>
    {children}
  </section>
);

const useAssumptions = () => useRoomStore((s) => s.estimates.assumptions);

/** The two sums, with one listing's numbers for the last full month. */
const Sums: FC<{ listing: string | null }> = ({ listing }) => {
  const assumptions = useAssumptions();
  const { previous, error } = useQuery(listing === null ? null : lastMonthOfSql(listing, assumptions.model));
  const row = previous[0];
  const n = (key: string) => (row?.[key] == null ? null : Number(row[key]));
  const [nights, open, taken, price] = [n('nights') ?? 0, n('open') ?? 0, n('booked') ?? 0, n('price')];
  const offered = n('offered') ?? 0;
  const share = n('occupancy');
  // Nights count by their chance of being booked, so a listing can have part of a night.
  const count = (x: number) => (Number.isInteger(x) ? int(x) : x.toFixed(1));
  const earned = n('revenue');
  const discounted = price !== null && earned !== null && earned < taken * price * (assumptions.pricePercent / 100) - 1;
  const percent = assumptions.pricePercent === 100 ? '' : ` × ${assumptions.pricePercent}%`;
  return (
    <Section title="The arithmetic">
      <div className="bg-muted/50 text-foreground space-y-1 rounded-md border px-3 py-2">
        <p>
          <b className="font-medium">Occupancy</b> = nights booked ÷ nights offered
        </p>
        <p>
          <b className="font-medium">Earnings</b> = nights booked × price per night{percent}
        </p>
      </div>
      <p>
        Nights offered are those a guest could have booked, whether or not one did. Nights the host closed are left out. Earnings
        are before costs, Airbnb's fees and room tax.
      </p>
      {error && <p className="text-destructive text-xs">{error}</p>}
      {row && (
        <div className="rounded-md border px-3 py-2">
          <p>
            <b className="text-foreground font-medium">{String(row.name ?? 'This listing')}</b> in {monthName(Number(row.month))}: of{' '}
            {int(nights)} nights, {int(open)} were open and {int(nights - open)} closed. We count {count(taken)} as booked and {count(nights - offered)} as
            closed by the host.
          </p>
          <ul className="text-foreground mt-1.5 space-y-0.5 tabular-nums">
            <li>
              Occupancy: {count(taken)} ÷ {count(offered)} = {share === null ? 'none, since it offered no nights' : pct1(share)}
            </li>
            <li>
              Earnings: {price === null ? 'unknown, since no asking price was recorded' : `${count(taken)} × ${money(price)}${percent}${discounted ? ', less discounts for long stays,' : ''} = ${money(earned)}`}
            </li>
          </ul>
          {price !== null && row.rate_from_month === false && <p className="mt-1.5">No price was recorded for that month, so this one is from all the months we have.</p>}
        </div>
      )}
    </Section>
  );
};

const Choices: FC = () => {
  const assumptions = useAssumptions();
  const assume = useRoomStore((s) => s.estimates.assume);
  return (
    <Section title="What to assume">
      <fieldset className="space-y-2">
        <legend className="text-foreground mb-1.5 font-medium">How should closed nights count?</legend>
        {MODELS.map((m) => (
          <label
            key={m.value}
            className={'flex cursor-pointer gap-3 rounded-md border p-3 ' + (m.value === assumptions.model ? 'border-foreground/40 bg-muted/60' : 'hover:bg-muted/40')}
          >
            <input type="radio" name="model" className="mt-1" checked={m.value === assumptions.model} onChange={() => assume({ model: m.value })} />
            <span>
              <span className="text-foreground block font-medium">
                {m.label}
                {m.value === DEFAULT_ASSUMPTIONS.model && <Usual />}
              </span>
              <span className="block">{m.summary}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <Range name="pricePercent" label="What do guests pay, compared with the asking price?" unit={(n) => `${n}%`} min={50} max={150} step={5}>
        We never see what a guest paid. Prices asked just before a night was booked match the listing's usual price, so we use that. Long stays already have Airbnb's usual discount taken off.
      </Range>
    </Section>
  );
};

const Usual: FC = () => <span className="text-muted-foreground ml-1.5 text-xs font-normal">what we use</span>;

type Amount = Exclude<keyof Assumptions, 'model'>;

/** A slider for one assumption. The estimates follow when it is let go. */
const Range: FC<{ name: Amount; label: string; unit: (n: number) => string; min: number; max: number; step: number; disabled?: boolean; children: ReactNode }> = ({
  name,
  label,
  unit,
  min,
  max,
  step,
  disabled = false,
  children,
}) => {
  const id = useId();
  const chosen = useAssumptions()[name];
  const assume = useRoomStore((s) => s.estimates.assume);
  /** Where the slider is while it is being moved. */
  const [moving, setMoving] = useState<number | null>(null);
  const value = moving ?? chosen;
  const settle = () => {
    if (moving !== null && moving !== chosen) assume({ [name]: moving });
    setMoving(null);
  };
  return (
    <div className={`space-y-1 pt-2 ${disabled ? 'opacity-50' : ''}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <label htmlFor={id} className="text-foreground font-medium">
          {label}
        </label>
        <span className="text-foreground tabular-nums">
          {unit(value)}
          {value === DEFAULT_ASSUMPTIONS[name] ? <Usual /> : <span className="text-muted-foreground ml-1.5 text-xs">we use {unit(DEFAULT_ASSUMPTIONS[name])}</span>}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={unit(value)}
        onChange={(e) => setMoving(Number(e.target.value))}
        onPointerUp={settle}
        onKeyUp={settle}
        onBlur={settle}
        className="accent-primary block w-full"
      />
      <p>{children}</p>
    </div>
  );
};

/** What the site's own assumptions give, read before a reader changes them. */
let usual: Typical | null = null;

/** What the assumptions make of the typical listing, always in sight, beside what the site's own give. */
const Effect: FC = () => {
  const assumptions = useAssumptions();
  const version = useRoomStore((s) => s.estimates.version);
  const applying = useRoomStore((s) => s.estimates.applying);
  const error = useRoomStore((s) => s.estimates.error);
  const assume = useRoomStore((s) => s.estimates.assume);
  const { rows, previous } = useQuery(typicalSql(assumptions.model));
  const loaded = rows[0] as unknown as Typical | undefined;
  useEffect(() => {
    if (loaded && version === 0 && isDefault(assumptions)) usual = loaded;
  }, [loaded, version, assumptions]);
  const now = previous[0] as unknown as Typical | undefined;
  const changed = !isDefault(assumptions);
  const figures: [label: string, value: (t: Typical) => string][] = [
    ['Typical occupancy', (t) => pct1(t.occupancy)],
    ['Typical earnings', (t) => money(t.revenue)],
    ['All listings together', (t) => money(t.total, true)],
  ];
  return (
    <footer className="bg-muted/40 rounded-b-lg border-t px-5 py-3 text-xs" aria-live="polite">
      <div className="mb-1.5 flex min-h-6 items-center gap-2">
        <span className="font-medium">
          {now ? monthName(now.month) : 'The last full month'}, {changed ? 'with your assumptions' : 'with the assumptions we use'}
        </span>
        {applying && <Spinner className="h-3.5 w-3.5" />}
        {changed && (
          <button type="button" onClick={() => assume(DEFAULT_ASSUMPTIONS)} className="text-primary ml-auto underline">
            Go back to ours
          </button>
        )}
      </div>
      {error && <p className="text-destructive mb-1.5">The estimates could not be updated: {error}</p>}
      <dl className={`grid grid-cols-3 gap-x-4 ${applying ? 'opacity-60' : ''}`}>
        {figures.map(([label, value]) => (
          <div key={label} className="flex flex-col-reverse justify-end">
            <dt className="text-muted-foreground">
              {label}
              {changed && usual && <span className="block">ours: {value(usual)}</span>}
            </dt>
            <dd className="text-lg leading-6 font-semibold tabular-nums">{now ? value(now) : '—'}</dd>
          </div>
        ))}
      </dl>
    </footer>
  );
};
