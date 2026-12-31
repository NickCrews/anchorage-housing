import { Link } from '@tanstack/react-router';
import { useMemo, useState, type FC } from 'react';

import { Segmented } from '../../components/ui';
import { int, money } from '../../format';
import { ALL, FEWEST } from '../../owners/figures';
import { TAX_CLASSES } from '../../queries/stock';
import { averageHouseSql, COUNCIL_AVERAGES_SQL, COUNCIL_HOMES_SQL, homeValuesSql, TAX_CELLS_SQL, TAX_YEAR_SQL, topParcelsSql, type TaxCell } from '../../queries/taxes';
import { openRecord } from '../../records/route';
import { AreaPicker, useAreas, useStock } from '../AreaPicker';
import type { Areas, AreaSearch } from '../areas';
import { against, cellsIn, councilsOf, lower, share, shareRows } from '../cells';
import { Bars, BLUE, GREY, ORANGE, Spans, type BarRow, type SpanRow } from '../charts';
import { total } from '../dwellings';
import { GIRDWOOD_MAX_MILLS, LEVY_YEAR, MILL_LEVY_TABLE, SCHOOL_TAX_CALCULATION } from '../incentive/levies';
import { OWNERSHIP_REPORT_PAGE, TAX_REPORT_PAGE } from '../paths';
import { Chart, Part, Report, Stat, Stats } from '../Report';
import { DISTRICTS, districtMills } from './districts';
import { changeOf, gapOf, homeBill, levied } from './figures';
import { YourParcel } from './YourParcel';

const SECTIONS = [
  { id: 'base', name: 'What it is' },
  { id: 'payers', name: 'Who pays' },
  { id: 'change', name: 'Change' },
  { id: 'why', name: 'Why values differ' },
  { id: 'bills', name: 'Tax bills' },
  { id: 'budget', name: 'Budgets' },
  { id: 'yours', name: 'Your parcel' },
];

const NO_CELLS: TaxCell[] = [];
const taxable = (c: TaxCell) => c.taxable;
const big = (n: number) => (Math.abs(n) >= 1e9 ? `$${(n / 1e9).toFixed(1)} billion` : Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} million` : money(n, true));
/** `+17%`, `−2.1%`. */
const signed = (n: number) => `${n < 0 ? '−' : '+'}${share(Math.abs(n))}`;
const signedMoney = (n: number) => `${n < 0 ? '−' : '+'}$${int(Math.abs(n) / 1000)}k`;
/** `22% higher`. */
const moreOrLess = (n: number) => `${share(Math.abs(n))} ${n < 0 ? 'lower' : 'higher'}`;
const rose = (n: number) => `${n < 0 ? 'fell' : 'rose'} ${share(Math.abs(n))}`;

/** What property in the Muni is worth to the tax collector, who pays, and why it differs from place to place. */
export const TaxPage: FC<{ search: AreaSearch }> = ({ search }) => {
  const { rows: cells, error } = useStock(TAX_CELLS_SQL);
  const { rows: years } = useStock(TAX_YEAR_SQL);
  const councils = useMemo(() => councilsOf(cells.length ? cells : NO_CELLS, (c) => c.dwellings), [cells]);
  const areas = useAreas(search, councils);
  const year = years[0]?.year;
  return (
    <Report
      title="What is property worth, and who pays the taxes?"
      intro="Property tax pays for schools, police, fire departments, roads and parks. This is what the Municipality of Anchorage appraises property at, how that has changed, why one neighborhood is worth more than another, and what it means for a tax bill or a budget."
      sections={SECTIONS}
      loading="Adding up every parcel"
      controls={<AreaPicker page={TAX_REPORT_PAGE} areas={areas} councils={councils} />}
      error={error}
    >
      {cells.length > 0 && years.length > 0 && (year ? <Figures cells={cells} areas={areas} year={year} /> : <p className="mt-8">The database does not hold the taxable values yet. They come with the next daily copy of the Muni's property records.</p>)}
    </Report>
  );
};

const Figures: FC<{ cells: TaxCell[]; areas: Areas; year: number }> = ({ cells, areas, year }) => {
  const { mine, theirs } = cellsIn(cells, areas);
  const { here, there } = areas;
  const base = total(mine, taxable);
  const all = total(cells, taxable);
  const homes = shareRows(cells, areas, [{ key: 'home', name: '' }, { key: 'rest', name: '' }], (c) => (c.dwellings > 0 ? { home: c.taxable } : { rest: c.taxable }), { amount: big, of: 'taxable value' });
  const change = changeOf(mine);
  const theirChange = theirs && changeOf(theirs);
  const each = (some: TaxCell[]) => total(some.filter((c) => c.dwellings > 0), taxable) / total(some, (c) => c.dwellings);
  return (
    <>
      <Stats>
        <Stat value={big(base)} label={`of taxable property in ${here.name}, in ${year}`} note={here.id === ALL ? undefined : `${share(base / all)} of the Muni's`} />
        <Stat value={homes[0]?.text ?? '—'} label="of it is housing" note={there && homes[0]?.other !== undefined ? `${share(homes[0].other)} in ${there.name}` : undefined} />
        <Stat value={money(each(mine), true)} label="of taxable value for each dwelling" note={there && theirs ? `${money(each(theirs), true)} in ${there.name}` : undefined} />
        <Stat value={signed(change.all)} label={`in appraised value since ${year - 2}`} note={there && theirChange ? `${signed(theirChange.all)} in ${there.name}` : undefined} />
      </Stats>
      <Base cells={cells} areas={areas} />
      <Payers cells={cells} areas={areas} />
      <Change cells={cells} areas={areas} year={year} />
      <Why areas={areas} />
      <Bills cells={cells} areas={areas} />
      <Budget cells={cells} areas={areas} />
      <YourParcel year={year} />
    </>
  );
};

const CLASSES = TAX_CLASSES.map((key) => ({ key, name: key }));
const PARTS = [
  { key: 'taxable', name: 'Taxed' },
  { key: 'institution', name: 'Exempt institutions', about: 'Governments, churches, charities, Native corporations and others the law exempts for what they are or do.' },
  { key: 'homeowner', name: 'Homeowner exemption', about: 'Up to $75,000 off a home whose owner lives in it.' },
  { key: 'personal', name: 'Seniors and veterans', about: 'Up to $150,000 off the home of someone 65 or older, or of a disabled veteran.' },
] as const;

const Base: FC<{ cells: TaxCell[]; areas: Areas }> = ({ cells, areas }) => {
  const { here, there } = areas;
  const classes = shareRows(cells, areas, CLASSES, (c) => ({ [c.class]: c.taxable }), { amount: big, of: 'taxable value' });
  const parts = shareRows(cells, areas, PARTS, (c) => ({ taxable: c.taxable, institution: c.institution, homeowner: c.homeowner, personal: c.personal }), { amount: big, of: 'appraised value' });
  const top = classes.toSorted((a, b) => b.value - a.value)[0];
  const taxed = parts.find((p) => p.key === 'taxable');
  return (
    <Part
      id="base"
      title="What is the tax base made of?"
      info={
        <>
          <p>The Muni appraises each parcel every year at what it thinks it would sell for. Taking off what the law exempts leaves the taxable value, and the taxable value of everything together is the tax base.</p>
          <p>This counts land and buildings. Business equipment, mobile homes on rented land and other movable property are taxed as well, but are not in the parcel records.</p>
          <p>The neighborhoods are the Muni's community councils, which are not the same as tax districts. Many institutions' land is appraised roughly, since no one pays tax on it.</p>
        </>
      }
      answer={
        <p>
          {top && `${top.name} are ${top.text} of the taxable value in ${here.name}${against(there, top.other === undefined ? null : share(top.other))}.`}
          {taxed && ` Of all that the Muni appraises there, ${taxed.text} is taxed and the rest is exempt.`}
        </p>
      }
    >
      <Chart title="Taxable value by kind of property">
        <Bars rows={classes} other={there?.label} />
      </Chart>
      <Chart title="What happens to the appraised value">
        <Bars rows={parts} other={there?.label} />
      </Chart>
    </Part>
  );
};

const PLACES: { key: TaxCell['place']; name: string }[] = [
  { key: 'here', name: 'They live there' },
  { key: 'neighborhood', name: 'In the same neighborhood' },
  { key: 'muni', name: 'Elsewhere in the Muni' },
  { key: 'alaska', name: 'Elsewhere in Alaska' },
  { key: 'outside', name: 'Outside Alaska' },
  { key: 'unknown', name: 'Not known' },
];

const Payers: FC<{ cells: TaxCell[]; areas: Areas }> = ({ cells, areas }) => {
  const { here, there } = areas;
  const places = shareRows(cells, areas, PLACES, (c) => ({ [c.place]: c.taxable }), { amount: big, of: 'taxable value' });
  const { rows: top } = useStock(topParcelsSql(here.where));
  const live = places.find((p) => p.key === 'here');
  const outside = places.find((p) => p.key === 'outside');
  return (
    <Part
      id="payers"
      title="Who pays it?"
      info={
        <>
          <p>An owner lives there if they claim the homeowner exemption, are registered to vote there, or have the tax bill sent there. Otherwise this is where their own home in the Muni is, or else where the tax bill goes. A company based elsewhere can have its bill sent to an office here.</p>
          <p>Owners who rent a building out may pass its tax on to their tenants, so who pays in the end can differ from who gets the bill.</p>
        </>
      }
      answer={
        <p>
          {live && `Owners who live on the parcel hold ${live.text} of the taxable value in ${here.name}${against(there, live.other === undefined ? null : share(live.other))}.`}
          {outside && ` Owners outside Alaska hold ${outside.text}${against(there, outside.other === undefined ? null : share(outside.other))}.`} The report on{' '}
          <Link to={OWNERSHIP_REPORT_PAGE} search={{ area: here.id }} className="text-foreground underline underline-offset-2">
            who owns the housing
          </Link>{' '}
          says more about them.
        </p>
      }
    >
      <Chart title="Taxable value, by where the owner lives">
        <Bars rows={places} other={there?.label} />
      </Chart>
      {top.length > 0 && (
        <Chart title={`The most valuable taxable parcels in ${here.name}, other than homes`} note={`Together these ${top.length} hold ${share(total(top, (t) => t.share))} of the taxable value there. One business can own several parcels.`}>
          <ol className="text-sm">
            {top.map((t) => (
              <li key={t.parcel_id}>
                <button type="button" onClick={() => openRecord('parcel', t.parcel_id)} className="hover:bg-foreground/5 grid w-full grid-cols-[minmax(0,1fr)_5rem_3.5rem] gap-3 border-b py-1.5 text-left sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5rem_3.5rem]">
                  <span className="underline underline-offset-2">{t.address ?? t.parcel_id}</span>
                  <span className="text-muted-foreground order-last col-span-full sm:order-none sm:col-span-1">{t.land_use}</span>
                  <span className="text-right tabular-nums">{money(t.taxable, true)}</span>
                  <span className="text-right tabular-nums">{share(t.share)}</span>
                </button>
              </li>
            ))}
          </ol>
        </Chart>
      )}
    </Part>
  );
};

const Change: FC<{ cells: TaxCell[]; areas: Areas; year: number }> = ({ cells, areas, year }) => {
  const { here, there } = areas;
  const { mine, theirs } = cellsIn(cells, areas);
  const [kind, setKind] = useState<'Houses' | 'Condos'>('Houses');
  const { rows: homes } = useStock(homeValuesSql(here.where));
  const { rows: found } = useStock(there && homeValuesSql(there.where));
  const { rows: councils } = useStock(COUNCIL_HOMES_SQL);
  const all = changeOf(mine);
  const from = year - 2;
  const totals = ([['before_2', from], ['before_1', year - 1], ['now', year]] as const).map(([key, at]): BarRow => {
    const amount = total(mine, (c) => c[key]);
    return { key, name: String(at), value: amount, text: big(amount), tip: `What the property in ${here.name} that belongs to no exempt institution was appraised at in ${at}, by the parcels there are now.` };
  });
  const classes = TAX_CLASSES.flatMap((name): SpanRow[] => {
    const some = mine.filter((c) => c.class === name);
    const change = changeOf(some);
    // A few parcels say little about a kind.
    if (total(some, (c) => c.parcels) < FEWEST || !(change.before > 0)) return [];
    const others = theirs ? changeOf(theirs.filter((c) => c.class === name)) : null;
    const other = others && others.before > 0 ? others.all : undefined;
    return [
      {
        key: name,
        name,
        from: 0,
        to: change.all,
        text: signed(change.all),
        note: `to ${big(change.now)}`,
        other,
        color: change.all < 0 ? ORANGE : BLUE,
        tip: `From ${big(change.before)} in ${from} to ${big(change.now)} in ${year}. New buildings and parcels added ${share(change.built)}, and what was there before is appraised ${moreOrLess(change.reappraised)}.`,
      },
    ];
  });
  const house = homes.find((h) => h.class === 'Houses' && h.homes >= FEWEST);
  const condo = homes.find((h) => h.class === 'Condos' && h.homes >= FEWEST);
  const theirHouse = there ? found.find((h) => h.class === 'Houses' && h.homes >= FEWEST) : undefined;
  const bars = councils
    .filter((c) => c.class === kind && c.homes >= FEWEST && c.change !== null)
    .sort((a, b) => b.change - a.change)
    .map((c): SpanRow => ({
      key: c.council,
      name: c.council,
      from: 0,
      to: c.change,
      text: signed(c.change),
      note: `to ${money(c.value, true)}`,
      isPicked: c.council === here.id,
      color: c.change < 0 ? ORANGE : BLUE,
      tip: `The middle change of ${int(c.homes)} ${lower(kind)} in ${c.council} from ${from} to ${year}. The middle half changed between ${signed(c.change_low)} and ${signed(c.change_high)}.`,
    }));
  return (
    <Part
      id="change"
      title={`How have values changed since ${from}?`}
      info={
        <>
          <p>The Muni's record of each parcel gives its appraised value this year and in the two years before. We compare the parcels there are now, so one that was divided, joined or removed is not in the earlier totals, and the growth can look a little larger than it was.</p>
          <p>Exempt institutions are left out, because the earlier values of their property are not in the records. Exemptions that people get for their homes are not taken off here.</p>
          <p>A building counts as new if its parcel had none in {from}, or did not exist. The change of the middle home leaves those out.</p>
          <p>A higher value does not by itself mean higher taxes. The Muni's charter caps the total tax, so when all values rise together the rates tend to fall, and a tax bill grows mostly when a value rises faster than others.</p>
        </>
      }
      answer={
        <>
          <p>
            Appraised value in {here.name} {rose(all.all)}, to {big(all.now)}{theirs && against(there, signed(changeOf(theirs).all))}. New buildings added {share(all.built)}. What was already there is appraised {moreOrLess(all.reappraised)}.
          </p>
          {house && (
            <p>
              The middle house {rose(house.change)}{against(there, theirHouse ? signed(theirHouse.change) : null)}
              {house.land_change !== null && `. The land under the middle house changed by ${signed(house.land_change)} and the building by ${signed(house.building_change)}`}.{condo && ` The middle condo ${rose(condo.change)}.`}
            </p>
          )}
        </>
      }
    >
      <Chart title={`Appraised value of taxable property in ${here.name}`}>
        <Bars rows={totals} />
      </Chart>
      <Chart title={`Change from ${from} to ${year}, by kind of property`}>
        <Spans rows={classes} other={there?.label} />
      </Chart>
      <Chart title={`Change of the middle home in each neighborhood, ${from} to ${year}`}>
        <div className="mb-3 text-sm">
          <Segmented value={kind} options={['Houses', 'Condos'] as const} onChange={setKind} />
        </div>
        <Spans rows={bars} />
      </Chart>
    </Part>
  );
};

const MEASURES = [
  { value: 'land', label: 'Land', title: 'Land under houses, against lots of the same size across the Muni', says: 'The land under a house here is worth this much against the average for lots of its size in the whole Muni' },
  { value: 'building', label: 'Building', title: 'House buildings, against those of the same age across the Muni', says: 'A house here, without its land, is worth this much against the average for houses of its age in the whole Muni' },
] as const;

const Why: FC<{ areas: Areas }> = ({ areas: { here, there } }) => {
  const [by, setBy] = useState<'land' | 'building'>('land');
  const { rows: a } = useStock(averageHouseSql(here.where));
  const { rows: b } = useStock(there && averageHouseSql(there.where));
  const { rows: councils } = useStock(COUNCIL_AVERAGES_SQL);
  const mine = a[0] && a[0].houses >= FEWEST ? a[0] : null;
  const theirs = there && b[0] && b[0].houses >= FEWEST ? b[0] : null;
  const steps = useMemo((): SpanRow[] => {
    if (!mine || !theirs || !there) return [];
    const gap = gapOf(mine, theirs);
    let at = theirs.value;
    const step = (key: string, name: string, amount: number, tip: string): SpanRow => {
      const from = at;
      at += amount;
      return { key, name, from, to: at, text: signedMoney(amount), color: amount < 0 ? ORANGE : BLUE, tip };
    };
    return [
      { key: 'there', name: `Average house, ${there.label}`, from: 0, to: theirs.value, text: money(theirs.value, true), color: GREY, tip: `The average over ${int(theirs.houses)} houses.` },
      step('lot', 'Size of the lots', gap.lot, 'What the difference in lot sizes would be worth at the average price of each size of lot across the Muni.'),
      step('place', 'Price of the land', gap.place, 'What is left of the difference in land value: what a lot costs here beyond others of its size. This is the closest the records come to how much people want to live in a place.'),
      step('age', 'Age of the buildings', gap.age, 'What the difference in age would be worth at the average for each decade across the Muni.'),
      step('building', 'The buildings otherwise', gap.building, 'What is left of the difference in building value. The buildings may be larger or better finished, or the Muni may put the same building at more here because homes sell for more.'),
      { key: 'here', name: `Average house, ${here.label}`, from: 0, to: mine.value, text: money(mine.value, true), color: GREY, tip: `The average over ${int(mine.houses)} houses.` },
    ];
  }, [mine, theirs, here, there]);
  const gap = mine && theirs ? gapOf(mine, theirs) : null;
  const measure = MEASURES.find((m) => m.value === by)!;
  const bars = councils
    .filter((c) => c.houses >= FEWEST)
    .map((c): SpanRow => {
      const premium = (by === 'land' ? c.land / c.usual_land : c.building / c.usual_building) - 1;
      return { key: c.council, name: c.council, from: 0, to: premium, text: signed(premium), note: `${int(c.houses)} houses`, isPicked: c.council === here.id, color: premium < 0 ? ORANGE : BLUE, tip: `${measure.says}. It is the average over ${int(c.houses)} houses in ${c.council}.` };
    })
    .sort((x, y) => y.to - x.to);
  if (bars.length === 0) return <section id="why" />;
  return (
    <Part
      id="why"
      title={here.id === ALL ? 'Why are some places worth more?' : `Why are houses in ${here.name} worth more or less?`}
      info={
        <>
          <p>A house can be worth more because it is on more land, is newer, larger or better built, or because more people want to live where it is. To tell these apart, we compare each house with the average across the Muni for lots of about the same size, and for buildings from the same decade.</p>
          <p>
            <b className="font-semibold">What this can't tell.</b> The Muni doesn't publish the floor area of houses, so a larger house and one in a sought-after place look alike in “the buildings otherwise”. The Muni may also raise the value of buildings, not only land, where homes sell for more. The price of land is the cleaner sign of how wanted a place is, but views, water and sewer,
            slopes and zoning are in it too.
          </p>
          <p>This covers single-family houses on lots of 1,000 square feet to 5 acres. Condos have no land of their own to compare.</p>
        </>
      }
      answer={
        gap && mine && theirs && there ? (
          <>
            <p>
              The average house in {here.name} is appraised at {money(mine.value, true)}{against(there, money(theirs.value, true))}. The size of the lots makes a difference of {signedMoney(gap.lot)}, and the price of land for a lot of the same size {signedMoney(gap.place)}. The age of the buildings makes {signedMoney(gap.age)}, and whatever
              else is different about them {signedMoney(gap.building)}.
            </p>
            <p>
              Land here is appraised {moreOrLess(mine.land / mine.usual_land - 1)} than the Muni's average for lots of the same size. That part has nothing to do with the house on it.
            </p>
          </>
        ) : here.id === ALL ? (
          <p>
            For a lot of the same size, the land under a house is worth the most in {councilsTop(councils)}. Pick a neighborhood at the top to see how much of its difference comes from land, lot size and buildings.
          </p>
        ) : (
          <p>{mine ? 'Pick an area to compare with at the top to see where the difference comes from.' : `There are too few houses in ${here.name} to compare.`}</p>
        )
      }
    >
      {steps.length > 0 && (
        <Chart title={`From the average house in ${there!.name} to the average house in ${here.name}`}>
          <Spans rows={steps} />
        </Chart>
      )}
      <Chart title={measure.title}>
        <div className="mb-3 text-sm">
          <Segmented value={by} options={MEASURES.map(({ value, label }) => ({ value, label }))} onChange={setBy} />
        </div>
        <Spans rows={bars} />
      </Chart>
    </Part>
  );
};
const councilsTop = (councils: { council: string; houses: number; land: number; usual_land: number }[]) =>
  councils
    .filter((c) => c.houses >= FEWEST)
    .sort((a, b) => b.land / b.usual_land - a.land / a.usual_land)
    .slice(0, 3)
    .map((c) => c.council)
    .join(', ')
    .replace(/, ([^,]*)$/, ' and $1');

const Source: FC<{ href: string; children: string }> = ({ href, children }) => (
  <a href={href} target="_blank" rel="noreferrer" className="text-foreground underline underline-offset-2">
    {children}
  </a>
);

const Bills: FC<{ cells: TaxCell[]; areas: Areas }> = ({ cells, areas }) => {
  const { here, there } = areas;
  const { mine, theirs } = cellsIn(cells, areas);
  const { rows: homes } = useStock(homeValuesSql(here.where));
  const { rows: councils } = useStock(COUNCIL_HOMES_SQL);
  const every = levied(cells);
  const levies = levied(mine);
  const others = theirs && levied(theirs);
  const mills = total(levies, (l) => l.mills);
  const theirMills = others && total(others, (l) => l.mills);
  const house = homes.find((h) => h.class === 'Houses' && h.homes >= FEWEST);
  const district = house?.district ? DISTRICTS[house.district] : undefined;
  const paid = total(levies, (l) => l.dollars);
  const own = levies.find((l) => l.key === 'girdwood')!.mills > 0 && here.id !== ALL;
  const rows = levies.flatMap((l, i): BarRow[] => {
    const other = others?.[i]!.mills;
    if (l.mills === 0 && !other) return [];
    const all = every[i]!.dollars;
    return [{ key: l.key, name: l.name, value: l.mills, text: `${l.mills < 0.005 ? 0 : l.mills.toFixed(2)} mills`, note: big(l.dollars), other, tip: `Property in ${here.name} pays about ${big(l.dollars)} a year for this${here.id === ALL ? '' : `, which is ${share(l.dollars / all)} of what all property in the Muni pays for it`}.` }];
  });
  const bars = councils
    .flatMap((c): BarRow[] => {
      const district = c.district === null ? undefined : DISTRICTS[c.district];
      if (c.class !== 'Houses' || c.homes < FEWEST || !district) return [];
      const bill = homeBill(c.value, districtMills(district));
      return [
        {
          key: c.council,
          name: c.council,
          value: bill,
          text: money(bill),
          note: `${districtMills(district).toFixed(2)} mills`,
          isPicked: c.council === here.id,
          tip: `The middle house in ${c.council} is appraised at ${money(c.value)}. Most houses there are in tax district ${c.district}, which pays ${districtMills(district).toFixed(2)} mills.`,
        },
      ];
    })
    .sort((a, b) => b.value - a.value);
  return (
    <Part
      id="bills"
      title="What does that make a tax bill?"
      info={
        <>
          <p>A mill is a dollar of tax a year for each $1,000 of taxable value. Everyone in the Muni pays for schools. The other rates depend on which services a place gets, and the Muni sets them for about 50 tax districts.</p>
          <p>
            The rates are for {LEVY_YEAR}, from <Source href={MILL_LEVY_TABLE}>the Muni's table</Source>. For an area with several districts we show the average over its taxable value.
          </p>
          <p>The bills are for a house whose owner lives in it and claims the homeowner exemption, but no other. A fee charged to a few streets, for paving or a sewer, is not included.</p>
        </>
      }
      answer={
        <p>
          Property in {here.name} pays {mills.toFixed(2)} mills in {LEVY_YEAR}{against(there, theirMills === null ? null : theirMills.toFixed(2))}. That comes to about {big(paid)}
          {here.id !== ALL && `, or ${share(paid / total(every, (l) => l.dollars))} of the property tax in the Muni`}.
          {house && district && ` The middle house, appraised at ${money(house.value)}, pays about ${money(homeBill(house.value, districtMills(district)))} a year if its owner lives there.`}
        </p>
      }
    >
      <Chart title="What the tax pays for" note={`The dollar amounts are what all property in the area pays.${own ? " Girdwood's own levy pays for its police, fire department, roads and parks together." : ''}`}>
        <Bars rows={rows} other={there?.label} />
      </Chart>
      <Chart title={`A year's tax on the middle house in each neighborhood, if its owner lives there, ${LEVY_YEAR}`}>
        <Bars rows={bars} />
      </Chart>
    </Part>
  );
};

const STEP = 100_000;

const Budget: FC<{ cells: TaxCell[]; areas: Areas }> = ({ cells, areas: { here, there } }) => {
  const { mine } = cellsIn(cells, { here, there });
  const { rows: homes } = useStock(homeValuesSql(here.where));
  const base = total(mine, taxable);
  const mill = base / 1000;
  const house = homes.find((h) => h.class === 'Houses' && h.homes >= FEWEST);
  // Girdwood's levy is on its own district, which is nearly all of the council's area.
  const service = total(cells.filter((c) => c.district !== null && (DISTRICTS[c.district]?.girdwood ?? 0) > 0), taxable) / 1000;
  const rate = Math.max(...Object.values(DISTRICTS).map((d) => d.girdwood));
  return (
    <Part
      id="budget"
      title="What would more spending cost?"
      info={
        <>
          <p>This is what a levy on this area alone would raise. Most levies are shared more widely: schools by the whole Muni, and police, fire, roads and parks by service areas that take in many neighborhoods. Girdwood, and some road service areas on the Hillside and in Eagle River, set their own.</p>
          <p>It counts land and buildings only. Business equipment and other movable property add a few percent to the tax base, so the real cost to each home is a little lower. The Muni's cap on taxes and the limits of each service area can keep a levy from rising.</p>
          <p>
            The school district's own arithmetic, over the whole Muni, is in <Source href={SCHOOL_TAX_CALCULATION}>its tax calculation</Source>.
          </p>
        </>
      }
      answer={
        <>
          <p>
            One mill on all taxable property in {here.name} raises {big(mill)} a year. So each {money(STEP)} spent by {here.name} alone would take {(STEP / mill).toFixed(STEP / mill < 0.01 ? 4 : 3)} mills
            {house && `, or ${homeBill(house.value, STEP / mill) < 1 ? 'less than $1' : money(homeBill(house.value, STEP / mill))} a year on the middle house`}.
          </p>
          {here.id === 'Girdwood' && (
            <p>
              The Girdwood Valley Service Area levies {rate.toFixed(2)} mills in {LEVY_YEAR}, which raises about {big(rate * service)}. Its limit is {GIRDWOOD_MAX_MILLS} mills, which at these values would raise about {big((GIRDWOOD_MAX_MILLS - rate) * service)} more.
            </p>
          )}
        </>
      }
    >
      <Stats>
        <Stat value={big(mill)} label="a year from one mill" />
        {house && <Stat value={money(homeBill(house.value, 1))} label="a year from one mill on the middle house" note="If its owner lives in it" />}
        {house && <Stat value={money(house.value / 1000)} label="a year on the same house" note="If its owner lives somewhere else" />}
      </Stats>
    </Part>
  );
};
