import { Dialog, DialogContent, DialogDescription, DialogTitle, Spinner } from '@sqlrooms/ui';
import { useEffect, useId, useState, type FC, type ReactNode } from 'react';

import { int, longDate, money, monthName, pct1 } from '../format';
import { DEFAULT_ASSUMPTIONS, isDefault, MODEL_COLUMNS, modelLabel, MODELS, type Assumptions } from '@anchorage-housing/booking-model/assumptions';
import { LAST_MONTH_SQL, ROOM_TAX_RATE } from '@anchorage-housing/booking-model/estimates';
import { FREH_BOOKED_NIGHTS, FREH_OFFERED_NIGHTS, FREH_WINDOW_NIGHTS, FREHM_MIN_NIGHTS } from '@anchorage-housing/booking-model/freh';
import { sqlString, useQuery } from '../records/sql';
import { ESTIMATES_PAGE } from '../reports/paths';
import { REPO_URL } from '../site/links';
import { Link } from '@tanstack/react-router';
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
          <DialogDescription className="mt-1.5">Change what the estimates assume, and every page of the site follows.{' '}
            <Link to={ESTIMATES_PAGE} onClick={close} className="text-foreground underline">See it explained in pictures, and tested</Link>.</DialogDescription>
        </header>
        <div className="text-muted-foreground min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-4 text-[13px] leading-relaxed">
          <Known />
          <Sums listing={dialog?.listing ?? null} />
          <Choices />
          <More />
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

const Known: FC = () => (
  <Section title="What is recorded, and what is estimated">
    <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[8.5rem_minmax(0,1fr)]">
      <dt className="text-foreground font-medium">Recorded</dt>
      <dd>
        Every day we save which nights each listing's Airbnb calendar shows as open or closed, and the price Airbnb asks for its
        next open stay. The <b className="text-foreground font-medium">price per night</b> is the middle one of those prices for
        stays that month, before cleaning fees and taxes.
      </dd>
      <dt className="text-foreground font-medium">Estimated</dt>
      <dd>
        Airbnb does not say whether a closed night was booked by a guest or closed by the host, or what a guest paid. So the{' '}
        <b className="text-foreground font-medium">nights booked</b>, <b className="text-foreground font-medium">occupancy</b> and{' '}
        <b className="text-foreground font-medium">earnings</b> depend on the assumptions below.
      </dd>
    </dl>
  </Section>
);

const useAssumptions = () => useRoomStore((s) => s.estimates.assumptions);

/** The two sums, with one listing's numbers for the last full month. */
const Sums: FC<{ listing: string | null }> = ({ listing }) => {
  const assumptions = useAssumptions();
  const { booked, occupancy, revenue, offered: offeredCol } = MODEL_COLUMNS[assumptions.model];
  const { previous, error } = useQuery(
    listing === null
      ? null
      : `SELECT l.name, m.month, m.nights::INTEGER AS nights, m.nights_available::INTEGER AS open, m.${booked} AS booked, m.${offeredCol} AS offered, m.nightly_rate AS price,
                m.rate_from_month, m.${occupancy} AS occupancy, m.${revenue} AS revenue
         FROM est_listing_months m JOIN est_listings l USING (listing_id)
         WHERE m.month = ${LAST_MONTH_SQL} AND m.listing_id = TRY_CAST(${sqlString(listing)} AS BIGINT)`,
    'database',
  );
  const row = previous[0];
  const n = (key: string) => (row?.[key] == null ? null : Number(row[key]));
  const [nights, open, taken, price] = [n('nights') ?? 0, n('open') ?? 0, n('booked') ?? 0, n('price')];
  const offered = n('offered') ?? 0;
  const share = n('occupancy');
  // A late booking we could not have seen is counted as its chance, so a listing can have part of a night.
  const count = (x: number) => (Number.isInteger(x) ? int(x) : x.toFixed(1));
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
            {int(nights)} nights, {int(open)} were open and {int(nights - open)} closed. We count {count(taken)} as booked and {int(nights - offered)} as
            closed by the host.
          </p>
          <ul className="text-foreground mt-1.5 space-y-0.5 tabular-nums">
            <li>
              Occupancy: {count(taken)} ÷ {int(offered)} = {share === null ? 'none, since it offered no nights' : pct1(share)}
            </li>
            <li>
              Earnings: {price === null ? 'unknown, since no asking price was recorded' : `${count(taken)} × ${money(price)}${percent} = ${money(n('revenue'))}`}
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
        <legend className="text-foreground mb-1.5 font-medium">Which closed nights were booked?</legend>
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
      <Range name="stayNights" label="How many nights closed together can be one stay?" unit={(n) => `${n} nights`} min={3} max={30} step={1}>
        More than this is taken to be the host closing the calendar: a season off, a stay of their own, or a long-term tenant. A
        stretch already closed when we first looked can be twice as long, since it may be several stays in a row.
      </Range>
      <Range name="pricePercent" label="What do guests pay, compared with the asking price?" unit={(n) => `${n}%`} min={50} max={150} step={5}>
        We never see what a guest paid. Prices asked just before a night was booked match the listing's usual price, so we use that.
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

interface Typical {
  month: number;
  occupancy: number;
  revenue: number;
  total: number;
}

/** What the site's own assumptions give, read before a reader changes them. */
let usual: Typical | null = null;

/** What the assumptions make of the typical listing, always in sight, beside what the site's own give. */
const Effect: FC = () => {
  const assumptions = useAssumptions();
  const version = useRoomStore((s) => s.estimates.version);
  const applying = useRoomStore((s) => s.estimates.applying);
  const error = useRoomStore((s) => s.estimates.error);
  const assume = useRoomStore((s) => s.estimates.assume);
  const { occupancy, revenue } = MODEL_COLUMNS[assumptions.model];
  const { rows, previous } = useQuery(
    `SELECT any_value(month) AS month, median(${occupancy}) AS occupancy, median(${revenue}) AS revenue, sum(${revenue}) AS total
     FROM est_listing_months WHERE month = ${LAST_MONTH_SQL}`,
    'database',
  );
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

const Fold: FC<{ title: string; children: ReactNode }> = ({ title, children }) => (
  <details className="border-t py-2">
    <summary className="text-foreground cursor-pointer font-medium">{title}</summary>
    <div className="mt-2 space-y-2">{children}</div>
  </details>
);

const More: FC = () => {
  const { rows } = useQuery('SELECT first_run_date AS first, latest_run_date AS latest FROM est_run_dates', 'database');
  const { model } = useAssumptions();
  const date = (key: string) => (rows[0] ? longDate(Number(rows[0][key])) : '…');
  return (
    <div className="border-b">
      <Fold title="Where the numbers come from">
        <p>
          Every day we look up every Airbnb listing in the Municipality of Anchorage and save its calendar and asking price. We
          match listings to the Muni's short-term rental registrations, and through those to the Muni's parcel records, which
          name each parcel's owner. We started on {date('first')}. The latest look was on {date('latest')}.
        </p>
        <p>
          A night counts by what its calendar showed the last time we looked before it, because Airbnb closes most nights on their
          own date whether or not anyone booked them. When that was days before, we add the last-minute bookings such nights usually get.
        </p>
      </Fold>
      <Fold title="Low, middle and high in charts and text">
        <p>
          Charts, maps, tables and cards show the {modelLabel(model).toLowerCase()}, as chosen above. Where one shows a range, it
          runs from the low estimate to the high one. The text of the short-term rentals report always quotes the middle estimate.
          Everything uses the length of a stay and the price chosen above. Your choices last until you reload the page.
        </p>
      </Fold>
      <Fold title="Frequently rented entire homes (FREHM)">
        <p>
          How many dwellings could short-term rentals give back to long-term housing? An entire home rented to visitors most of the
          year is probably being used mainly as a short-term rental, not as someone's home or long-term rental that is only rented
          out now and then. Airbnb doesn't say which listings these are, so housing researchers pick them out by how often they are
          rented.
        </p>
        <p>
          They call a listing FREH, a frequently rented entire home, if over {FREH_WINDOW_NIGHTS} nights it is an entire home, open
          or booked at least {FREH_OFFERED_NIGHTS} of them, and booked at least {FREH_BOOKED_NIGHTS}.
        </p>
        <p>
          Until we have a full year, we use FREHM, FREH modified: the same test over the nights we have recorded, up to the last{' '}
          {FREH_WINDOW_NIGHTS}, with both thresholds scaled to that many nights. Over 60 nights, an entire home needs to be open or
          booked at least {Math.ceil((FREH_OFFERED_NIGHTS * 60) / FREH_WINDOW_NIGHTS)} and booked at least{' '}
          {Math.ceil((FREH_BOOKED_NIGHTS * 60) / FREH_WINDOW_NIGHTS)}. A listing with fewer than {FREHM_MIN_NIGHTS} nights recorded
          is unknown. Once a listing has a full year recorded, FREHM is FREH.
        </p>
        <p>
          Which nights count as booked follows the choice above. Our nights so far leave out the summer, so FREHM leans toward
          listings that are busy the rest of the year. A listing's answer counts listings: a dwelling listed twice counts twice. A
          dwelling's own answer puts all its listings together, so it counts once.
        </p>
      </Fold>
      <Fold title="Other assumptions">
        <ul className="list-disc space-y-1 pl-5">
          <li>Asking prices leave out cleaning fees, and so do earnings.</li>
          <li>Room tax is {pct1(ROOM_TAX_RATE)} of what guests pay, the Muni's rate for stays under 30 days.</li>
          <li>
            A dwelling with several listings of the whole of it takes the figures of the one that earned most, since they share its
            nights. Listings of its rooms are added up.
          </li>
          <li>
            A listing's neighborhood and owner come from the Muni registration it displays, or one we matched it to.
            Other listings, including most that say they are exempt, have neither.
          </li>
          <li>"Owner lives there" means the owner claims the Muni's property-tax exemption for their primary residence on that parcel.</li>
        </ul>
      </Fold>
      <Fold title="What this can't tell you">
        <ul className="list-disc space-y-1 pl-5">
          <li>Anything about Vrbo, direct bookings, or other sites. This is Airbnb only.</li>
          <li>Anything before we started. With only a few months recorded, we can't yet show a full year, and the busy summer season is still to come.</li>
          <li>Exactly how many dwellings are rented. One can have several listings, and one listing can cover several dwellings.</li>
          <li>Exact locations for every listing. Airbnb shifts some map pins by up to a few hundred meters.</li>
        </ul>
        <p>
          The code and the full database are public on{' '}
          <a className="text-foreground underline" href={REPO_URL} target="_blank" rel="noreferrer">
            GitHub
          </a>
          .
        </p>
      </Fold>
    </div>
  );
};
