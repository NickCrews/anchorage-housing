import { useMemo, useState, type FC } from 'react';

import { boundsOf } from '@anchorage-housing/registration-problems/places';
import { ABOUT_SHARE } from '../../coverage/evidence';
import { Segmented } from '../../components/ui';
import { Estimated } from '../../estimates/Estimated';
import { int, pct1 } from '../../format';
import { MethodLink } from '../../methods/MethodLink';
import { ALL, FEWEST } from '../../owners/figures';
import { DwellingTip } from '../../owners/Tips';
import { REGISTRATIONS_SQL, TYPE_DWELLINGS_SQL, weekdaysSql } from '../../queries/dwellings';
import { useQuery } from '../../records/sql';
import { useRoomStore } from '../../store';
import { LayerMap } from '../../workspace/LayerMap';
import type { MapLayer } from '../../workspace/layerStyle';
import { RECORD_SOURCES } from '../../workspace/sources';
import { fixedView } from '../../workspace/view';
import { ranked } from '../cells';
import { Bars, Columns, Split, type BarRow } from '../charts';
import { BLUE, GREY, ORANGE } from '../colors';
import { binned, kindsOf, sizeOf, SIZES, total, type Listed, type Listings } from '../dwellings';
import { useDwellings } from '../useDwellings';
import { dwellingCount } from '../lists';
import { Covered } from '../Covered';
import { Chart, Part, Report, Stat, Stats } from '../Report';

const SECTIONS = [
  { id: 'neighborhoods', name: 'Neighborhoods' },
  { id: 'buildings', name: 'Buildings' },
  { id: 'sizes', name: 'Sizes' },
  { id: 'use', name: 'Use' },
  { id: 'nights', name: 'Nights' },
  { id: 'started', name: 'Started' },
];

/** The share with one decimal, for shares of a few percent. */
const pct = (share: number) => `${(100 * share).toFixed(1)}%`;

/** Where the listed dwellings are, what kind of dwellings they are, and when they are used. */
export const WherePage: FC = () => {
  const { data, error } = useDwellings();
  return (
    <Report
      title="Where are short-term rentals?"
      intro={
        <>
          The <DwellingTip /> on Airbnb in the Municipality of Anchorage: which neighborhoods and buildings they are in, how much of the year they are rented to visitors, on which nights guests come, and when they started.
        </>
      }
      sections={SECTIONS}
      error={error}
    >
      {data && <Figures data={data} />}
    </Report>
  );
};

const Figures: FC<{ data: Listings }> = ({ data }) => {
  const { dwellings, owners } = data;
  const stock = total([...owners.stock.values()], (n) => n);
  const councils = useMemo(() => kindsOf(dwellings, (d) => d.council), [dwellings]);
  const listings = useMemo(() => new Set(dwellings.flatMap((d) => d.listings)).size, [dwellings]);
  const half = councils.findIndex((_, i) => total(councils.slice(0, i + 1), (c) => c.dwellings.length) >= dwellings.length / 2) + 1;
  const [registered] = useQuery(REGISTRATIONS_SQL).previous;
  return (
    <>
      <Stats>
        <Stat value={int(dwellings.length)} label="dwellings listed on Airbnb" note={`with ${int(listings)} listings`} />
        <Stat value={pct(dwellings.length / stock)} label="of all dwellings in the Muni" note={`1 in ${int(stock / dwellings.length)}`} />
        <Stat value={int(half)} label="neighborhoods hold half of them" note={`of ${owners.stock.size - (owners.stock.has(null) ? 1 : 0)} community councils`} />
        <Stat value={pct1(dwellings.filter((d) => d.isWhole).length / dwellings.length)} label="are listed whole" note="The rest only by the room" />
      </Stats>
      <p className="text-muted-foreground mt-6 max-w-3xl text-sm leading-relaxed">
        This covers Airbnb alone. By a rough estimate, Airbnb has {ABOUT_SHARE} of the listings on Airbnb or Vrbo, so there are more short-term rentals than these: see <MethodLink method="coverage">what we miss</MethodLink>. Hotels, inns, RVs, tents and the like are not dwellings, so they are left out.
        {registered && (
          <>
            {' '}
            Of the Muni's {int(Number(registered.active))} active short-term rental registrations, {int(Number(registered.elsewhere))} are on no Airbnb listing. Those may be rented on another site, listed without their number, or not rented now.
          </>
        )}
      </p>
      <Neighborhoods data={data} councils={councils} stock={stock} />
      <Buildings dwellings={dwellings} stock={stock} />
      <Sizes dwellings={dwellings} />
      <Use dwellings={dwellings} councils={councils} />
      <Nights />
      <Started dwellings={dwellings} />
    </>
  );
};

const LAYER: MapLayer = {
  view: fixedView({ ...RECORD_SOURCES.dwelling, table: '(SELECT * FROM records_dwellings WHERE id IN (SELECT dwelling_id FROM who_listings))' }, 'true'),
  style: { shape: 'points', color: [28, 98, 179], colorBy: null, size: 3.5, opacity: 0.75 },
};
const LAYERS = [LAYER];

type Kinds = { key: string; dwellings: Listed[] }[];

const Neighborhoods: FC<{ data: Listings; councils: Kinds; stock: number }> = ({ data: { dwellings, owners }, councils, stock }) => {
  const [by, setBy] = useState<'share' | 'count'>('share');
  const shareOf = (c: Kinds[number]) => c.dwellings.length / (owners.stock.get(c.key) ?? Infinity);
  const whole: BarRow = { key: ALL, name: 'Whole Muni', color: GREY, marks: [{ value: dwellings.length / stock, text: pct(dwellings.length / stock), tip: `${int(dwellings.length)} of the Muni's ${int(stock)} dwellings are listed on Airbnb.` }] };
  const rows = councils.map((c): BarRow => {
    const share = shareOf(c);
    return {
      key: c.key,
      name: c.key,
      marks: [
        {
          value: by === 'share' ? share : c.dwellings.length,
          text: by === 'share' ? pct(share) : int(c.dwellings.length),
          note: by === 'share' ? dwellingCount(c.dwellings.length) : `${pct(share)} of dwellings there`,
          tip: `${int(c.dwellings.length)} of the ${int(owners.stock.get(c.key))} dwellings in ${c.key}, or ${pct(share)}, are listed on Airbnb.`,
        },
      ],
      dwellings: c.dwellings,
    };
  });
  const everything = useMemo(() => boundsOf(dwellings.flatMap(({ lng, lat }) => (lng === null || lat === null ? [] : [{ lng, lat }])), 1000), [dwellings]);
  const densest = councils.toSorted((a, b) => shareOf(b) - shareOf(a)).slice(0, 3);
  return (
    <Part
      id="neighborhoods"
      title="Which neighborhoods are they in?"
      info={
        <>
          <p>The neighborhoods are the Muni's community councils. We count each dwelling once, however many listings it has, and compare it with every dwelling the Muni counts on the parcels there.</p>
          <p>Neighborhoods with fewer than {FEWEST} listed dwellings are not shown. A few listings can't be placed at an address or a neighborhood, and are only in the totals.</p>
          <p>Several dwellings in one building are drawn side by side on the map.</p>
        </>
      }
      answer={
        <p>
          The share is highest in{' '}
          {densest.map((c, i) => (
            <span key={c.key}>
              {i > 0 && (i === densest.length - 1 ? ' and ' : ', ')}
              {c.key} ({pct(shareOf(c))})
            </span>
          ))}
          , against {pct(dwellings.length / stock)} in the whole Muni.
        </p>
      }
    >
      <div className="relative h-[28rem] overflow-hidden rounded-lg border">
        <LayerMap layers={LAYERS} legend={false} fit={everything} />
      </div>
      <Chart title={by === 'share' ? 'Listed dwellings, as a share of all dwellings in the neighborhood' : 'Listed dwellings in each neighborhood'}>
        <div className="mb-3 text-sm">
          <Segmented
            value={by}
            options={[
              { value: 'share', label: 'Share of dwellings' },
              { value: 'count', label: 'Number' },
            ]}
            onChange={setBy}
          />
        </div>
        <Bars rows={ranked(by === 'share' ? [...rows, whole] : rows)} />
      </Chart>
    </Part>
  );
};

/** How many listed dwellings share a parcel, in the order shown. */
const TOGETHER = ['Alone', '2', '3 or 4', '5 to 9', '10 or more'];
const togetherOf = (n: number) => (n === 1 ? TOGETHER[0]! : n === 2 ? TOGETHER[1]! : n < 5 ? TOGETHER[2]! : n < 10 ? TOGETHER[3]! : TOGETHER[4]!);

const Buildings: FC<{ dwellings: Listed[]; stock: number }> = ({ dwellings, stock }) => {
  const all = useQuery(TYPE_DWELLINGS_SQL).previous;
  const { types, together } = useMemo(() => {
    const onParcel = new Map<string, number>();
    for (const { parcel } of dwellings) if (parcel) onParcel.set(parcel, (onParcel.get(parcel) ?? 0) + 1);
    return { types: kindsOf(dwellings, (d) => d.type), together: kindsOf(dwellings, (d) => d.parcel && togetherOf(onParcel.get(d.parcel)!), TOGETHER) };
  }, [dwellings]);
  const stockOf = new Map(all.map((r) => [String(r.type), Number(r.dwellings)]));
  const shareOf = (t: Kinds[number]) => t.dwellings.length / (stockOf.get(t.key) ?? Infinity);
  const byShare = types.toSorted((a, b) => shareOf(b) - shareOf(a));
  const known = total(together, (t) => t.dwellings.length);
  const most = types[0];
  return (
    <Part
      id="buildings"
      title="What kinds of buildings are they in?"
      info={
        <p>
          The type comes from what the Muni says the parcel is used for. A condo is a way of owning, so it can be a flat, a townhouse or a detached house. Dwellings on parcels with another use, such as a shop with a flat above it, are left out here.
        </p>
      }
      answer={
        most &&
        byShare[0] &&
        all.length > 0 && (
          <p>
            The largest number, {int(most.dwellings.length)}, are {PLURAL[most.key] ?? most.key}. But the type most often used this way is {PLURAL[byShare[0].key] ?? byShare[0].key}: {pct(shareOf(byShare[0]))} of them are listed.
          </p>
        )
      }
    >
      {all.length > 0 && (
        <Chart title="Listed dwellings, as a share of all dwellings of the type">
          <Bars
            rows={ranked([
              { key: ALL, name: 'All types', color: GREY, marks: [{ value: dwellings.length / stock, text: pct(dwellings.length / stock), tip: `${int(dwellings.length)} of the Muni's ${int(stock)} dwellings are listed on Airbnb.` }] },
              ...types.map((t) => ({
                key: t.key,
                name: t.key,
                marks: [{ value: shareOf(t), text: pct(shareOf(t)), note: dwellingCount(t.dwellings.length), tip: `${int(t.dwellings.length)} of the Muni's ${int(stockOf.get(t.key))} dwellings of this type are listed on Airbnb.` }],
                dwellings: t.dwellings,
              })),
            ])}
          />
        </Chart>
      )}
      <Chart title="Listed dwellings, by how many are listed on the same parcel" note="A parcel is one piece of land in the Muni's records. Condos in one building are each a parcel of their own, so they count as alone.">
        <Bars
          rows={together.map((t) => ({
            key: t.key,
            name: t.key === TOGETHER[0] ? 'Only one on its parcel' : `${t.key} together`,
            marks: [
              {
                value: t.dwellings.length / known,
                text: pct1(t.dwellings.length / known),
                note: dwellingCount(t.dwellings.length),
                tip: `Of the listed dwellings on a known parcel, ${int(t.dwellings.length)}, or ${pct1(t.dwellings.length / known)}, are on one with ${t.key === TOGETHER[0] ? 'no other listed dwelling' : `${t.key} listed dwellings`}.`,
              },
            ],
            dwellings: t.dwellings,
          }))}
        />
      </Chart>
    </Part>
  );
};

const PLURAL: Record<string, string> = {
  'Single-family house': 'single-family houses',
  'House with ADU': 'houses with an accessory dwelling',
  Duplex: 'duplexes',
  Triplex: 'triplexes',
  Fourplex: 'fourplexes',
  Condo: 'condos',
  Apartment: 'apartments',
};

const Sizes: FC<{ dwellings: Listed[] }> = ({ dwellings }) => {
  const sizes = useMemo(() => kindsOf(dwellings, sizeOf, SIZES), [dwellings]);
  const small = total(sizes.filter((s) => SIZES.indexOf(s.key) < 3), (s) => s.dwellings.length);
  return (
    <Part id="sizes" title="How big are they?" answer={<p>Most are small: {pct1(small / dwellings.length)} are listed whole with two bedrooms or fewer.</p>}>
      <Chart title="Listed dwellings by bedrooms" note="Bedrooms are as the Airbnb listing states them. The Muni publishes no count of bedrooms, so we can't compare with all dwellings.">
        <Bars
          rows={sizes.map((s) => ({
            key: s.key,
            name: s.key,
            marks: [{ value: s.dwellings.length, text: int(s.dwellings.length), note: pct1(s.dwellings.length / dwellings.length), tip: `${int(s.dwellings.length)} of ${int(dwellings.length)} listed dwellings, or ${pct1(s.dwellings.length / dwellings.length)}.` }],
            dwellings: s.dwellings,
          }))}
        />
      </Chart>
    </Part>
  );
};

const Use: FC<{ dwellings: Listed[]; councils: Kinds }> = ({ dwellings, councils }) => {
  const judged = dwellings.filter((d) => d.isWhole && d.booked !== null && d.offered !== null);
  const mainly = dwellings.filter((d) => d.mainly === 'Yes');
  const known = dwellings.filter((d) => d.mainly === 'Yes' || d.mainly === 'No');
  if (!judged.length || !known.length) return null;
  const guests = total(judged, (d) => d.booked!) / judged.length;
  const offered = total(judged, (d) => d.offered!) / judged.length;
  const rows = councils
    .map((c) => ({ ...c, known: c.dwellings.filter((d) => d.mainly === 'Yes' || d.mainly === 'No'), mainly: c.dwellings.filter((d) => d.mainly === 'Yes') }))
    .filter((c) => c.known.length >= FEWEST);
  return (
    <Part
      id="use"
      title="How much are they rented to visitors?"
      info={
        <>
          <p>
            Airbnb shows whether a night is open or closed, not why. <Estimated>We estimate</Estimated> which closed nights had guests. On the rest, the owner or a tenant may have been there, or nobody.
          </p>
          <p>
            We call a dwelling mainly a short-term rental if it had guests on at least a quarter of its nights and was booked or open on at least half. Researchers use this test for listings, over a year. We apply it to dwellings, over the nights we
            have on record, so one rented only in a season we don't have does not pass.
          </p>
        </>
      }
      answer={
        <p>
          Some are rented all year and some only while their owner is away. Of the dwellings listed whole that we can judge, {int(mainly.length)}, or {pct1(mainly.length / known.length)}, are <b className="text-foreground font-medium">mainly short-term rentals</b>: often open to visitors, and often booked.
        </p>
      }
    >
      <Chart title={`How the average dwelling listed whole spends its nights (${int(judged.length)} dwellings)`} note={<Covered />}>
        <Split
          parts={[
            { name: 'Guests', share: guests, color: ORANGE },
            { name: 'Open, but not booked', share: offered - guests, color: BLUE },
            { name: 'Closed by the host', share: 1 - offered, color: GREY, note: 'Lived in, let some other way, or empty' },
          ]}
        />
      </Chart>
      <Chart title="Mainly short-term rentals, as a share of the dwellings listed whole in each neighborhood">
        <Bars
          max={1}
          counted="dwellings"
          rows={ranked([
            { key: ALL, name: 'Whole Muni', color: GREY, marks: [{ value: mainly.length / known.length, text: pct1(mainly.length / known.length), count: known.length, tip: `In the whole Muni, ${int(mainly.length)} of ${int(known.length)} dwellings listed whole are mainly short-term rentals.` }] },
            ...rows.map((c) => ({
              key: c.key,
              name: c.key,
              marks: [
                {
                  value: c.mainly.length / c.known.length,
                  text: pct1(c.mainly.length / c.known.length),
                  count: c.known.length,
                  tip: `In ${c.key}, ${int(c.mainly.length)} of ${int(c.known.length)} dwellings listed whole are mainly short-term rentals.`,
                },
              ],
              dwellings: c.mainly,
            })),
          ])}
        />
      </Chart>
    </Part>
  );
};

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const PLACES: { name: string; has: (council: string | null) => boolean }[] = [
  { name: 'Whole Muni', has: () => true },
  { name: 'Downtown', has: (c) => c === 'Downtown' },
  { name: 'Girdwood', has: (c) => c === 'Girdwood' },
];

const Nights: FC = () => {
  const model = useRoomStore((s) => s.estimates.assumptions.model);
  const { previous } = useQuery(weekdaysSql(model));
  if (!previous.length) return null;
  const shares = PLACES.map(({ has }) =>
    DAYS.map((_, weekday) => {
      const rows = previous.filter((r) => has(r.council as string | null) && Number(r.weekday) === weekday);
      return total(rows, (r) => Number(r.booked)) / total(rows, (r) => Number(r.nights));
    }),
  );
  /** How much likelier a guest is on a Friday or Saturday night than on another. */
  const weekend = (days: number[]) => (days[5]! + days[6]!) / 2 / (total(days.slice(0, 5), (n) => n) / 5) - 1;
  return (
    <Part
      id="nights"
      title="Which nights do guests come?"
      info={<p>A night belongs to the evening it starts, so Friday is the night from Friday to Saturday. A dwelling with two listings counts for each. Bookings are <Estimated>estimates</Estimated>.</p>}
      answer={
        <p>
          Weekends are busier. A Friday or Saturday night is {pct1(weekend(shares[0]!))} likelier to be booked than another night across the Muni, and {pct1(weekend(shares[2]!))} likelier in Girdwood.
        </p>
      }
    >
      <Chart title="Share of nights with guests, by day of the week" note="Over all past nights on record.">
        <Bars
          series={PLACES.map((p) => p.name)}
          rows={DAYS.map((day, d) => ({
            key: day,
            name: day,
            marks: PLACES.map(({ name }, i) => ({ value: shares[i]![d]!, text: pct1(shares[i]![d]), tip: `${name}: ${pct1(shares[i]![d])} of listed nights had guests.` })),
          }))}
        />
      </Chart>
    </Part>
  );
};

const Started: FC<{ dwellings: Listed[] }> = ({ dwellings }) => {
  const reviewed = useMemo(() => dwellings.filter((d) => d.started !== null), [dwellings]);
  if (!reviewed.length) return null;
  const year = (d: Listed) => new Date(d.started!).getUTCFullYear();
  const from = Math.min(...reviewed.map(year));
  const last = Math.max(...reviewed.map(year));
  const years = binned(reviewed, year, { from, step: 1, bins: last - from + 1 });
  const recent = reviewed.filter((d) => year(d) >= last - 4).length;
  return (
    <Part
      id="started"
      title="When did they start?"
      info={
        <>
          <p>The year is that of the first guest review on any of a dwelling's listings. A dwelling whose host deleted a listing and made a new one looks newer than it is.</p>
          <p>
            These are only the dwellings still listed. Many that started earlier have stopped since, so this does not show how many there were in a past year, or whether the number is growing.
          </p>
        </>
      }
      answer={
        <p>
          Most of those listed today are recent: {pct1(recent / reviewed.length)} of the {int(reviewed.length)} with a review got their first in {last - 4} or later.
        </p>
      }
    >
      <Chart title="Dwellings listed today, by the year of their first guest review" note="It leaves out those listed earlier and since gone, so it can't show how the total has changed.">
        <Columns
          name="Dwellings by the year of their first review"
          format={int}
          columns={years.map(({ at, items }) => ({ key: at, value: items.length, label: `’${String(at).slice(2)}`, title: String(at), lines: `${dwellingCount(items.length)} listed today had their first review in ${at}.`, dwellings: items }))}
        />
      </Chart>
    </Part>
  );
};
