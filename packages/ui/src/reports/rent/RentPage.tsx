import { useMemo, useState, type FC } from 'react';

import { FMR_ROWS_SQL, type FmrRow, type OfferRow } from '@anchorage-housing/price-model/rows';

import { InfoDialog } from '../../components/InfoDialog';
import { Select } from '../../components/ui';
import { money, pct1 } from '../../format';
import { useRows } from '../../lib/query';
import { MethodLink } from '../../methods/MethodLink';
import { ALL, FEWEST, pick } from '../../owners/figures';
import { AD_POSTS_SQL, type AdPost } from '../../queries/offers';
import { AreaPicker, picksIn, useAreas, useSetPicks } from '../AreaPicker';
import { besideRest, namesOf, type Areas, type GroupsSearch } from '../areas';
import { beside } from '../cells';
import { Bars, Columns, Spreads, type Spread } from '../charts';
import { SERIES_COLORS } from '../colors';
import type { Group } from '../compare';
import { EachArea } from '../EachArea';
import { quantile, SIZES, spread } from '../dwellings';
import { RENT_REPORT_PAGE } from '../paths';
import { Chart, Part, Report, Stat, Stats } from '../Report';
import { scaleTo } from '../scale';
import { adsOf, bySize, fairRents, relativeBy, RENT_ROWS_SQL, ROOM, type Ad, type Kind } from './figures';
import { adCount, difference } from './words';
import { AdGrid } from './AdGrid';
import { PlaceList, RentMap } from './Places';

const SECTIONS = [
  { id: 'size', name: 'Size' },
  { id: 'place', name: 'Neighborhood' },
  { id: 'kind', name: 'Kind of dwelling' },
  { id: 'years', name: 'Over the years' },
  { id: 'ads', name: 'Every ad' },
];

const rentsIn = (ads: Ad[]) => ads.map((a) => a.rent);
const middleRent = (ads: Ad[]) => quantile(rentsIn(ads), 0.5);

interface Props {
  /** The ads in each area, however few. */
  groups: Group<Ad>[];
  areas: Areas;
}

/** What `of` makes of each area compared, leaving out those with too few ads. */
const theirs = (groups: Group<Ad>[], of: (ads: Ad[]) => string): (string | null)[] => groups.slice(1).map(({ items }) => (items.length >= FEWEST ? of(items) : null));
const only = (groups: Group<Ad>[], keep: (ad: Ad) => boolean): Group<Ad>[] => groups.map(({ area, items }) => ({ area, items: items.filter(keep) }));

/** What landlords ask of long-term tenants. */
export const RentPage: FC<{ search: GroupsSearch }> = ({ search }) => {
  const offers = useRows<OfferRow>(RENT_ROWS_SQL);
  const fmr = useRows<FmrRow>(FMR_ROWS_SQL);
  const posts = useRows<AdPost>(AD_POSTS_SQL);
  const ads = useMemo(() => adsOf(offers.rows), [offers.rows]);
  const areas = useAreas(search);
  // The places the ads name, which are councils and a few larger parts of town.
  const places = useMemo(() => relativeBy(ads.homes, (a) => a.place), [ads]);
  const names = useMemo(() => [...new Set([...ads.homes, ...ads.rooms].flatMap((a) => a.place ?? []))], [ads]);
  const loaded = !offers.isLoading && !fmr.isLoading && !posts.isLoading;
  return (
    <Report
      title="How much is rent?"
      intro={
        <>
          What landlords ask for dwellings rented long-term in the Municipality of Anchorage, from advertisements on Facebook, next to the rents the U.S. Department of Housing and Urban Development (HUD) sets for its programs. No public record shows what
          tenants pay.
        </>
      }
      sections={SECTIONS}
      controls={<AreaPicker page={RENT_REPORT_PAGE} picks={picksIn(areas)} councils={names} />}
      loading="Reading the advertisements"
      error={offers.error?.message ?? fmr.error?.message ?? posts.error?.message ?? null}
    >
      {loaded && (ads.homes.length < FEWEST ? <p className="mt-8">The database holds too few advertisements to say.</p> : <Figures homes={ads.homes} rooms={ads.rooms} places={places} areas={areas} fmr={fmr.rows} posts={posts.rows} />)}
    </Report>
  );
};

const Figures: FC<{ homes: Ad[]; rooms: Ad[]; places: Kind[]; areas: Areas; fmr: FmrRow[]; posts: AdPost[] }> = ({ homes, rooms, places, areas, fmr, posts }) => {
  const { here, others } = areas;
  const groups = useMemo(() => [here, ...others].map((area) => ({ area, items: [...rooms, ...homes].filter((a) => area.has(a.place)) })), [rooms, homes, here, others]);
  const [whole, two, room] = useMemo(() => [only(groups, (a) => a.size !== ROOM), only(groups, (a) => a.size === SIZES[2]), only(groups, (a) => a.size === ROOM)], [groups]);
  const mine = whole[0]!.items;
  const all = spread(rentsIn(mine));
  const middle = (some: Ad[]) => money(middleRent(some));
  return (
    <>
      {mine.length >= FEWEST ? (
        <Stats>
          <Stat value={money(all.middle)} label="a month, the middle rent asked for a whole dwelling" note={beside(others, theirs(whole, middle)) ?? `From ${adCount(mine.length)}`} />
          <Stat
            value={`${money(all.low)}–${money(all.high)}`}
            label="a month for the middle half of dwellings"
            note={beside(others, theirs(whole, (some) => {
              const { low, high } = spread(rentsIn(some));
              return `${money(low)}–${money(high)}`;
            }))}
          />
          {two[0]!.items.length >= FEWEST && <Stat value={middle(two[0]!.items)} label="a month, the middle rent asked for 2 bedrooms" note={beside(others, theirs(two, middle))} />}
          {room[0]!.items.length >= FEWEST && <Stat value={middle(room[0]!.items)} label="a month, the middle rent asked for a room" note={beside(others, theirs(room, middle)) ?? `From ${adCount(room[0]!.items.length)}`} />}
        </Stats>
      ) : (
        <p className="mt-8">
          {mine.length === 0 ? 'No ad for a whole dwelling says it is' : `Only ${adCount(mine.length)} for a whole dwelling ${mine.length === 1 ? 'says it is' : 'say they are'}`} in {here.name}, too few to say what is usual there.
        </p>
      )}
      <p className="text-muted-foreground mt-6 max-w-3xl text-sm leading-relaxed">
        These are asking rents, and what a tenant signs for can differ. Some include utilities and some don't. A dwelling posted again counts once, as far as we can tell, at its latest rent.{' '}
        <MethodLink method="ads">How we collect the ads</MethodLink>, and <MethodLink method="prices">an estimate for any address</MethodLink>.{' '}
        <InfoDialog title="What to know about these rents" className="-my-2 align-middle">
          <LeftOut />
        </InfoDialog>
      </p>
      <Size groups={groups} areas={areas} fmr={fmr} />
      <Neighborhoods homes={homes} places={places} posts={posts} areas={areas} />
      <Kinds groups={whole} areas={areas} />
      <Years fmr={fmr} />
      <EveryAd groups={groups} areas={areas} />
    </>
  );
};

const ADS = { one: 'ad', many: 'ads' };

/** The middle half of the rents some ads ask. Null with too few. */
function askedOf({ area }: Group<Ad>, ads: Ad[]): Spread | null {
  if (ads.length < FEWEST) return null;
  const { low, middle, high } = spread(rentsIn(ads));
  return { low, middle, high, text: money(middle), count: ads.length, tip: `In ${area.name}, the middle one of ${adCount(ads.length)} asks ${money(middle)} a month. The middle half ask between ${money(low)} and ${money(high)}.` };
}

const Size: FC<Props & { fmr: FmrRow[] }> = ({ groups, areas, fmr }) => {
  const { here } = areas;
  const sizes = useMemo(() => {
    const each = groups.map((g) => new Map(bySize(g.items).map((s) => [s.key, s.ads])));
    return [ROOM, ...SIZES].filter((key) => each.some((g) => g.has(key))).map((key) => ({ key, sets: each.map((g) => g.get(key) ?? []) }));
  }, [groups]);
  const year = Math.max(...fmr.map((r) => r.fiscal_year));
  const fair = new Map(fmr.filter((r) => r.fiscal_year === year).map((r) => [SIZES[r.bedrooms], r.fair_market_rent]));
  const mine = sizes.flatMap(({ key, sets: [ads] }) => (ads!.length > 0 ? [{ key, ads: ads! }] : []));
  const compared = mine.filter((s) => fair.has(s.key));
  const above = compared.filter((s) => middleRent(s.ads) > fair.get(s.key)!);
  const whole = mine.filter((s) => s.key !== ROOM);
  const [first, last] = [whole[0], whole.at(-1)];
  // HUD's rent takes a color of its own, so it needs one the areas leave over.
  const hasFair = groups.length < SERIES_COLORS.length && sizes.some((s) => fair.has(s.key));
  if (sizes.length === 0) return null;
  return (
    <Part
      id="size"
      title="What does each size cost?"
      info={
        <>
          <p>The number of bedrooms is what the advertisement says. Those that don't say are left out here, as are sizes with fewer than {FEWEST} ads.</p>
          <p>
            HUD's Fair Market Rent is its estimate of what a renter who moved in recently pays for a dwelling of standard quality, with utilities. It is set so that 40% of such rents are lower and 60% are higher, so the middle rent should be somewhat above it. Many asking rents
            leave out utilities, which makes them look lower beside it than they are.
          </p>
        </>
      }
      answer={
        first &&
        last &&
        first !== last && (
          <p>
            The middle ad in {here.name} asks {money(middleRent(first.ads))} for a {first.key.toLowerCase()} and {money(middleRent(last.ads))} for {last.key.toLowerCase()}. Rents vary within every size.
            {compared.length > 0 && ` The middle rent is above HUD's Fair Market Rent for ${above.length === compared.length ? 'every size that has one' : `${above.length} of the ${compared.length} sizes that have one`}.`}
          </p>
        )
      }
    >
      <Chart title="Monthly rent asked, by size">
        <Spreads
          format={(n) => money(n)}
          noun={ADS}
          series={[...namesOf(areas), ...(hasFair ? [`HUD's Fair Market Rent, fiscal year ${year}, with utilities`] : [])]}
          rows={sizes.map(({ key, sets }) => {
            const hud = fair.get(key);
            return {
              key,
              name: key,
              marks: [...sets.map((ads, i) => askedOf(groups[i]!, ads)), ...(hasFair ? [hud ? { middle: hud, text: money(hud), tip: `HUD's Fair Market Rent is ${money(hud)}, with utilities.` } : null] : [])],
            };
          })}
        />
      </Chart>
    </Part>
  );
};

const SameSize: FC = () => (
  <p>
    A place with larger dwellings has higher rents, whatever else is true of it. So we divide each rent by the middle rent asked across the Muni for the same number of bedrooms, and show the middle of those. Only bedrooms are evened out, not the age, condition or square feet.
  </p>
);

const Neighborhoods: FC<{ homes: Ad[]; places: Kind[]; posts: AdPost[]; areas: Areas }> = ({ homes, places, posts, areas }) => {
  const go = useSetPicks(RENT_REPORT_PAGE);
  const placed = homes.filter((a) => a.place !== null).length;
  const [first, last] = [places[0], places.at(-1)];
  return (
    <Part
      id="place"
      title="Which neighborhoods cost more?"
      info={
        <>
          <SameSize />
          <p>
            An ad with a street address is in the community council there. One without is in the part of town it names, so some names here, such as South Anchorage, cover several councils, and an ad is counted under one name only. Places with fewer than {FEWEST} ads are left out of the list.
          </p>
          <p>The map has only the ads with a street address and a number of bedrooms.</p>
        </>
      }
      answer={
        first && last && first !== last ? (
          <p>
            For the same number of bedrooms, rents asked are highest in {first.key} and lowest in {last.key}, among places with enough ads. Only {pct1(placed / homes.length)} of ads say where in the Muni they are, so each place rests on few of them, and small differences may be chance.
          </p>
        ) : (
          <p>Too few ads say where they are.</p>
        )
      }
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <RentMap homes={homes} posts={posts} area={areas.here} />
        <PlaceList places={places} areas={areas} onArea={(area) => go(area === ALL ? [pick(ALL)] : besideRest(area))} />
      </div>
    </Part>
  );
};

const yesNo = (value: boolean | null, yes: string, no: string) => (value === null ? 'Not stated' : value ? yes : no);

const WAYS: { value: string; label: string; of: (a: Ad) => string | null }[] = [
  { value: 'building', label: 'Building', of: (a) => a.building },
  { value: 'furnished', label: 'Furniture', of: (a) => yesNo(a.furnished, 'Furnished', 'Unfurnished') },
  { value: 'utilities', label: 'Utilities', of: (a) => yesNo(a.utilities, 'Some or all included', 'Not included') },
];

const Kinds: FC<Props> = ({ groups, areas }) => {
  const { here } = areas;
  const [by, setBy] = useState('building');
  const kinds = useMemo(() => groups.map((g) => relativeBy(g.items, WAYS.find((w) => w.value === by)!.of)), [groups, by]);
  const [first, last] = [kinds[0]![0], kinds[0]!.at(-1)];
  const names = [...new Set(kinds.flatMap((some) => some.map((k) => k.key)))];
  return (
    <Part
      id="kind"
      title="Which kinds of homes cost more?"
      info={
        <>
          <SameSize />
          <p>These are differences between groups, not effects. Dwellings with utilities included may differ in other ways that change the rent, for example, such as the kind of building.</p>
        </>
      }
      answer={
        first &&
        last &&
        first !== last && (
          <p>
            {difference(first.relative) === difference(last.relative)
              ? `Grouped this way, and for the same number of bedrooms, the middle rents asked in ${here.name} are about the same.`
              : `Grouped this way, and for the same number of bedrooms, rents asked in ${here.name} are highest under “${first.key}” and lowest under “${last.key}”.`}
          </p>
        )
      }
    >
      <div className="text-sm">
        <Select label="Group by" value={by} options={WAYS.map(({ value, label }) => ({ value, label }))} onChange={setBy} />
      </div>
      <Chart title="Rent asked, against the Muni's middle for the same number of bedrooms">
        <Bars
          counted="ads"
          series={namesOf(areas)}
          rows={names.map((name) => ({
            key: name,
            name,
            marks: kinds.map((some, i) => {
              const kind = some.find((k) => k.key === name);
              return kind
                ? {
                    value: kind.relative - 1,
                    text: difference(kind.relative),
                    count: kind.ads.length,
                    tip: `In ${groups[i]!.area.name}, the middle one of ${adCount(kind.ads.length)} asks ${kind.relative.toFixed(2)} times the Muni's middle rent for its number of bedrooms. In dollars, the middle rent is ${money(middleRent(kind.ads))} a month over all sizes.`,
                  }
                : null;
            }),
          }))}
        />
      </Chart>
    </Part>
  );
};

const Years: FC<{ fmr: FmrRow[] }> = ({ fmr }) => {
  const [bedrooms, setBedrooms] = useState(2);
  const years = useMemo(() => fairRents(fmr, bedrooms), [fmr, bedrooms]);
  const [first, before, last] = [years[0], years.at(-2), years.at(-1)];
  if (!first || !before || !last) return null;
  const change = (from: FmrRow) => {
    const share = last.fair_market_rent / from.fair_market_rent - 1;
    return Math.round(100 * share) === 0 ? 'about the same as' : `${pct1(Math.abs(share))} ${share > 0 ? 'above' : 'below'}`;
  };
  return (
    <Part
      id="years"
      title="How has rent changed?"
      info={
        <>
          <p>HUD sets a Fair Market Rent for the Anchorage area each fiscal year, which starts in the October before. It works them out from Census surveys and price indexes, so they lag what is happening now, and a change from one year to the next can come from the survey or the method and not the market.</p>
          <p>The amounts are not adjusted for inflation. We don't chart the advertisements by month, because which posts we could read, and how many, differs by month.</p>
        </>
      }
      answer={
        <p>
          HUD's Fair Market Rents give the longest record. For {SIZES[bedrooms]!.toLowerCase().replace(/^studio/, 'a studio').replace(/^1 bedroom/, 'one bedroom')}, the one for {last.fiscal_year} is {money(last.fair_market_rent)} a month, {change(first)} that for {first.fiscal_year} and {change(before)} that for{' '}
          {before.fiscal_year}, before inflation.
        </p>
      }
    >
      <div className="text-sm">
        <Select label="Size" value={bedrooms} options={SIZES.slice(0, 5).map((label, value) => ({ value, label }))} onChange={setBedrooms} />
      </div>
      <Chart title="HUD's Fair Market Rent by fiscal year" note="A month, with utilities, in the dollars of each year.">
        <Columns
          name="HUD's Fair Market Rent by fiscal year"
          format={(n) => money(n)}
          columns={years.map((r) => ({ key: r.fiscal_year, value: r.fair_market_rent, label: `’${String(r.fiscal_year).slice(2)}`, title: `Fiscal year ${r.fiscal_year}`, lines: `${money(r.fair_market_rent)} a month.` }))}
        />
      </Chart>
    </Part>
  );
};

const LeftOut: FC = () => (
  <>
    <p>Asking rents on Facebook are one part of the market.</p>
    <ul className="list-disc space-y-2 pl-5">
      <li>
        <b>Signed rents.</b> A tenant may agree to less than was asked, or more.
      </li>
      <li>
        <b>Current tenants.</b> People who have not moved lately often pay less than a new tenant is asked.
      </li>
      <li>
        <b>Other advertisements.</b> Large landlords and property managers advertise on their own sites or elsewhere, and some dwellings are rented by word of mouth.
      </li>
      <li>
        <b>Condition.</b> The posts rarely say whether a dwelling is new or worn in a way we can count.
      </li>
      <li>
        <b>Repeats we miss.</b> Ads in one neighborhood with the same rent, size and building count once. The same dwelling can still count twice if its ads differ in those, or name no neighborhood.
      </li>
      <li>
        <b>Mistakes in reading.</b> An AI model reads the posts, and misreads a few. Some ads may be scams, with rents too low to be true.
      </li>
    </ul>
  </>
);

/** The end of the scale for the ads of every area. A few very high rents would squeeze the rest together, so they sit at the end. */
const topOf = (groups: Group<Ad>[]) => scaleTo(Math.max(1, ...groups.map((g) => quantile(rentsIn(g.items), 0.98)))).top;

const EveryAd: FC<Props> = ({ groups, areas: { here, others } }) => (
  <Part
    id="ads"
    title="What does each ad ask?"
    info={<p>Every ad behind this page is here, however few there are of a kind. Bedrooms and the kind of building are what the ad says. An ad that names no neighborhood is not in any, but is in the whole Muni.</p>}
    answer={<p>Each dot is one ad, and the figure above the dots is the middle rent. Where there are few dots, the middle says little. Click a cell to see its ads, and pick a neighborhood at the top to see only its own.</p>}
  >
    <EachArea areas={[here, ...others]} isWide>
      {(area, i) => groups[i]!.items.length > 0 && <AdGrid ads={groups[i]!.items} top={topOf(groups)} place={area.name} />}
    </EachArea>
  </Part>
);
