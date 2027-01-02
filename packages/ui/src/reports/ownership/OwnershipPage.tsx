import { Link } from '@tanstack/react-router';
import { useMemo, useState, type FC } from 'react';

import { Segmented } from '../../components/ui';
import { int } from '../../format';
import { ALL, FEWEST } from '../../owners/figures';
import { DwellingTip } from '../../owners/Tips';
import { holdingsSql, OWNER_CELLS_SQL, VOTER_CELLS_SQL, type Holding, type OwnerCell } from '../../queries/stock';
import { AreaPicker, picksIn, useAreas, useStock, useStocks } from '../AreaPicker';
import { areaOf, namesOf, type Area, type Areas, type GroupsSearch } from '../areas';
import { beside, cellsIn, compared, councilsOf, ranked, rankOf, share, shareRows, sumBy, theirTexts, type AreaRow } from '../cells';
import { Bars, type Bar, type BarRow } from '../charts';
import { GREY } from '../colors';
import { total } from '../dwellings';
import { dwellingCount } from '../lists';
import { OWNERS_REPORT_PAGE, OWNERSHIP_REPORT_PAGE } from '../paths';
import { Chart, Part, Report, Stat, Stats } from '../Report';
import { InfoDialog } from '../../components/InfoDialog';
import { DeedTip, NeighborhoodTip, ParcelTip } from '../Terms';
import { HowWeKnow } from './HowWeKnow';

const SECTIONS = [
  { id: 'who', name: 'Who' },
  { id: 'where', name: 'Where they live' },
  { id: 'second', name: 'Second homes' },
  { id: 'landlords', name: 'Large owners' },
  { id: 'names', name: 'Companies' },
  { id: 'years', name: 'Years owned' },
  { id: 'buildings', name: 'Buildings' },
  { id: 'neighborhoods', name: 'Neighborhoods' },
];

const count = (c: OwnerCell) => c.dwellings;
const NO_CELLS: OwnerCell[] = [];

/** Who owns the housing, listed on Airbnb or not. */
export const OwnershipPage: FC<{ search: GroupsSearch }> = ({ search }) => {
  const { rows: cells, error } = useStock(OWNER_CELLS_SQL);
  const councils = useMemo(() => councilsOf(cells.length ? cells : NO_CELLS, count), [cells]);
  const areas = useAreas(search, councils);
  return (
    <Report
      title="Who owns the housing?"
      intro={
        <>
          Who the <DwellingTip /> in the Municipality of Anchorage belong to: people who live in them, landlords, people with a home somewhere else, companies and nonprofits. Pick one of the <NeighborhoodTip /> to see only that, next to the rest of the Muni or any others.
        </>
      }
      sections={SECTIONS}
      loading="Matching every parcel with its owner"
      controls={<AreaPicker page={OWNERSHIP_REPORT_PAGE} picks={picksIn(areas)} councils={councils} />}
      error={error}
    >
      {cells.length > 0 && <Figures cells={cells} areas={areas} />}
    </Report>
  );
};

type Use = 'own' | 'onsite' | 'airbnb' | 'one' | 'small' | 'large' | 'public' | 'unknown';
const USES: { key: Use; name: string; about?: string }[] = [
  { key: 'own', name: 'Lived in by the owner', about: 'The owner claims the tax exemption for living there, votes there, or gets the tax bill there.' },
  { key: 'onsite', name: "Beside the owner's home", about: "On a parcel where the owner lives in another dwelling: the other half of a duplex, or an accessory dwelling. Some are rented and some are used by family." },
  { key: 'airbnb', name: 'Rented whole on Airbnb', about: 'Listed whole on Airbnb now, whoever owns them, unless the owner lives there.' },
  { key: 'one', name: 'Owner has one extra dwelling', about: 'The owner lives somewhere else, and has no other dwelling in the Muni besides their own home. It can be a second home, a rental, a relative’s home, or empty.' },
  { key: 'small', name: 'Owner has 2 to 9 extra', about: 'The owner has 2 to 9 dwellings in the Muni besides their own home. Most of these are probably rented.' },
  { key: 'large', name: 'Owner has 10 or more extra', about: 'The owner has 10 or more dwellings in the Muni besides their own home. Nearly all of these are rented.' },
  { key: 'public', name: 'Public or nonprofit owner', about: 'Such as Cook Inlet Housing, the Alaska Housing Finance Corporation, NeighborWorks or a church.' },
  { key: 'unknown', name: 'Owner not named' },
];
const usesOf = (c: OwnerCell): Partial<Record<Use, number>> => ({ own: c.own, airbnb: c.listed, [c.kind]: c.dwellings - c.own - c.listed });

const PLACES: { key: OwnerCell['place']; name: string; about?: string }[] = [
  { key: 'here', name: 'On the same parcel', about: 'In the dwelling itself, or in another one on the same parcel, such as the other half of a duplex. So this is more than the share that owners live in.' },
  { key: 'neighborhood', name: 'In the same neighborhood' },
  { key: 'muni', name: 'Elsewhere in the Muni' },
  { key: 'alaska', name: 'Elsewhere in Alaska' },
  { key: 'outside', name: 'Outside Alaska' },
  { key: 'unknown', name: 'Not known' },
];
const AWAY = PLACES.filter((p) => p.key !== 'here');

const Figures: FC<{ cells: OwnerCell[]; areas: Areas }> = ({ cells, areas }) => {
  const { here, others } = areas;
  const { mine, theirs } = cellsIn(cells, areas);
  const all = total(mine, count);
  const shareOf = (some: OwnerCell[], part: (c: OwnerCell) => number) => total(some, part) / total(some, count);
  const inOthers = (part: (c: OwnerCell) => number) => theirs.map((some) => share(shareOf(some, part)));
  const own = (c: OwnerCell) => c.own;
  const outside = (c: OwnerCell) => (c.place === 'outside' ? c.dwellings : 0);
  const large = (c: OwnerCell) => usesOf(c).large ?? 0;
  const uses = shareRows(cells, areas, USES, usesOf, { of: 'dwellings' });
  const only = uses.find((u) => u.key === 'one');
  const airbnb = uses.find((u) => u.key === 'airbnb');
  const rented = total(uses.filter((u) => u.key === 'small' || u.key === 'large'), (u) => u.marks[0].value);
  return (
    <>
      <Stats>
        <Stat value={int(all)} label={`dwellings in ${here.name}`} />
        <Stat value={share(shareOf(mine, own))} label="of dwellings have their owner living in them" note={beside(others, inOthers(own))} />
        <Stat value={share(shareOf(mine, outside))} label="of dwellings belong to an owner outside Alaska" note={beside(others, inOthers(outside))} />
        <Stat value={share(shareOf(mine, large))} label="of dwellings belong to a landlord with 10 or more" note={beside(others, inOthers(large))} />
      </Stats>
      <p className="text-muted-foreground mt-6 max-w-3xl text-sm leading-relaxed">
        The Muni records who owns each parcel, but not who lives there or what the owner does with it. We work that out by comparing its records with voter registrations and Airbnb listings. This report shows only totals, not individual dwellings or people.{' '}
        <InfoDialog title="How do we know who the owners are?" className="-my-2 align-middle">
          <HowWeKnow />
        </InfoDialog>
      </p>
      <Part
        id="who"
        title="Who are the owners?"
        lead="Who does your neighborhood belong to: the people who live in it, a landlord with one rental, a company with hundreds, or someone who comes for the weekend?"
        info={<HowWeKnow />}
        answer={
          <>
            <p>
              In {here.name}, {share(shareOf(mine, own))} of dwellings have their owner living in them.{compared(others, inOthers(own))} Another {share(rented)} of the dwellings in {here.name} belong to owners who have two or more besides the home they live in, and are probably rented out.{airbnb && ` And ${airbnb.marks[0].text} are rented whole on Airbnb, whoever owns them.`}
            </p>
            {only && (
              <p>
                Then there are the {only.marks[0].text} of dwellings that belong to someone who lives somewhere else and owns just this one extra dwelling in the Muni.{compared(others, theirTexts(only))} No public record says how each of those is used. They may be second homes, be rented by the month or by the season, or stand empty.
              </p>
            )}
          </>
        }
      >
        <Chart title="Share of dwellings, by what kind of owner they have" note="Extra dwellings are everything an owner has in the Muni, except the home they live in.">
          <Bars rows={uses} series={namesOf(areas)} />
        </Chart>
      </Part>
      <Where cells={cells} areas={areas} />
      <Second cells={cells} areas={areas} />
      <Large areas={areas} />
      <Names cells={cells} areas={areas} />
      <Years cells={cells} areas={areas} />
      <Buildings cells={cells} areas={areas} />
      <Neighborhoods cells={cells} areas={areas} />
    </>
  );
};

const Where: FC<{ cells: OwnerCell[]; areas: Areas }> = ({ cells, areas }) => {
  const { here, others } = areas;
  const all = shareRows(cells, areas, PLACES, (c) => ({ [c.place]: c.dwellings }), { of: 'dwellings' });
  const away = shareRows(cells, areas, AWAY, (c) => (c.place === 'here' ? {} : { [c.place]: c.dwellings }), { of: "dwellings the owner doesn't live beside" });
  const near = all.filter((r) => r.key === 'here' || r.key === 'neighborhood');
  const nearIn = (i: number) => share(total(near, (r) => r.marks[i]?.value ?? 0));
  const muni = away.find((r) => r.key === 'muni');
  const outside = away.find((r) => r.key === 'outside');
  return (
    <Part
      id="where"
      title="Where do the owners live?"
      lead="Is the owner right there, across town, or in another state?"
      info={
        <>
          <p>An owner lives where they claim the homeowner exemption, or else where they are registered to vote, or else where their tax bill goes if that is a parcel of theirs. Someone who does none of these at any of their parcels lives where their tax bill goes, as far as we can tell.</p>
          <p>For a company, a trust or a nonprofit, this is where its tax bill goes. That can be an office, or a manager's.</p>
          <p>The Muni is all of the Municipality of Anchorage, from Girdwood to Eklutna.</p>
        </>
      }
      answer={
        <p>
          For {nearIn(0)} of the dwellings in {here.name}, the owner lives on the same <ParcelTip /> or in the same neighborhood.{compared(others, others.map((_, i) => nearIn(i + 1)))}
          {muni && outside && ` Look only at those without the owner on the parcel: ${muni.marks[0].text} belong to someone who lives elsewhere in the Muni, and ${outside.marks[0].text} to someone outside Alaska.`}
        </p>
      }
    >
      <Chart title="Share of dwellings, by where the owner lives">
        <Bars rows={all} series={namesOf(areas)} />
      </Chart>
      <Chart title="Only dwellings without the owner on the parcel, by where the owner lives">
        <Bars rows={away} series={namesOf(areas)} />
      </Chart>
    </Part>
  );
};

/** The uses of a house its owner lives away from, as far as the records tell them apart. */
const WAYS = [
  { key: 'airbnb', name: 'Rented to visitors', about: 'The whole house is listed on Airbnb now. Houses only on other sites are not counted here.' },
  { key: 'voted', name: 'Probably lived in', about: 'Someone is registered to vote there, so it is probably someone’s main home, such as a tenant or a relative of the owner.' },
  { key: 'unclear', name: 'No voter: use unknown', about: 'No one is registered to vote there. It may be a second home, stand empty, or be rented to tenants who are not registered at that address. The records don’t say which.' },
] as const;

/** What owners' places say about which houses are lived in. */
const Second: FC<{ cells: OwnerCell[]; areas: Areas }> = ({ cells, areas }) => {
  const { rows } = useStock(VOTER_CELLS_SQL);
  const { here, others } = areas;
  const { mine, theirs } = cellsIn(rows, areas);
  const bars = PLACES.filter((p) => p.key !== 'unknown').flatMap(({ key }): AreaRow[] => {
    const markOf = (some: typeof rows, area: Area): Bar | null => {
      const placed = some.filter((c) => c.place === key);
      const houses = total(placed, (c) => c.houses);
      const voted = total(placed, (c) => c.voted);
      return houses < FEWEST ? null : { value: voted / houses, text: share(voted / houses), count: houses, tip: `Someone is registered to vote at ${int(voted)} of these ${int(houses)} houses in ${area.name}, or ${share(voted / houses)}.` };
    };
    const first = markOf(mine, here);
    if (!first) return [];
    return [{ key, name: key === 'here' ? 'Owner lives there' : `Owner lives ${lowerPlace[key]}`, marks: [first, ...others.map((area, i) => markOf(theirs[i]!, area))] }];
  });
  const lived = bars.find((b) => b.key === 'here');
  const muni = bars.find((b) => b.key === 'muni');
  const away = mine.filter((c) => c.place !== 'here' && c.place !== 'unknown');
  const awayHouses = total(away, (c) => c.houses);
  if (!lived || awayHouses < FEWEST) return <section id="second" />;
  const isAway = (c: { place: OwnerCell['place'] }) => c.place !== 'here' && c.place !== 'unknown';
  const usedAs = (houses: typeof rows, owned: OwnerCell[]) => {
    const empty = houses.filter(isAway);
    const voted = total(empty, (c) => c.voted);
    return { airbnb: total(owned.filter((c) => isAway(c) && c.type === 'Single-family house' && c.sort !== 'public'), (c) => c.listed), voted, unclear: total(empty, (c) => c.houses) - voted };
  };
  const owned = cellsIn(cells, areas);
  const used = [usedAs(mine, owned.mine), ...others.map((_, i) => usedAs(theirs[i]!, owned.theirs[i]!))];
  const sum = (u: (typeof used)[number]) => u.airbnb + u.voted + u.unclear;
  const all = sum(used[0]!);
  const ways = WAYS.map(({ key, name, about }): AreaRow => {
    const markOf = (u: (typeof used)[number], area: Area): Bar => ({
      value: u[key] / sum(u),
      text: share(u[key] / sum(u)),
      note: `${int(u[key])} houses`,
      tip: `In ${area.name}, this is ${int(u[key])} of the ${int(sum(u))} houses whose owner lives somewhere else, or ${share(u[key] / sum(u))}.`,
    });
    return { key, name, help: about, marks: [markOf(used[0]!, here), ...others.map((area, i) => (sum(used[i + 1]!) >= FEWEST ? markOf(used[i + 1]!, area) : null))] };
  });
  const [airbnb, voted, unclear] = ways as [AreaRow, AreaRow, AreaRow];
  const theirMuni = muni?.marks[1];
  return (
    <Part
      id="second"
      title="What happens to houses their owner doesn’t live in?"
      lead="When someone owns a house they don't live in, do they rent it to a tenant, rent it to visitors, keep it for themselves, or something else?"
      info={
        <>
          <p>No public record lists second homes. A house that someone lives in all year usually has a person registered to vote at it, whether they own it or rent it. A house used on weekends usually doesn't, because its owners vote from their other home.</p>
          <p>
            It is a sign and not a count. Many tenants are registered at an old address or not at all, some people keep their address private, and some addresses don't match. So compare each bar with houses whose owner lives there, and with the same kind of house in other areas.
          </p>
          <p>This covers detached houses that are not listed on Airbnb. Condos are left out, because the unit numbers in the voter list often don't match the Muni's.</p>
          <p>We show only totals, and not which houses look empty, so as not to help burglars.</p>
        </>
      }
      answer={
        <p>
          Of the {int(all)} houses in {here.name} whose owner lives somewhere else, {airbnb.marks[0].text} are rented whole on Airbnb. Another {voted.marks[0].text} have someone registered to vote there, so they are probably someone's main home, such as a tenant's. At the other {unclear.marks[0].text}, no one is registered. Those may be second homes, stand empty, or have people living there
          who are registered somewhere else or not at all.{compared(others, theirTexts(unclear), 'that last share is')}
          {muni && theirMuni && muni.marks[0].value < theirMuni.value / 2 && ` Second homes are probably part of the reason, but voter records miss many people: even among the houses in ${here.name} that the owner lives in, ${share(1 - lived.marks[0].value)} have no one registered. So we can't say how many are second homes.`}
        </p>
      }
    >
      <Chart title="How houses are used when the owner lives somewhere else">
        <Bars rows={ways} series={namesOf(areas)} />
      </Chart>
      <Chart title="Share of houses where someone is registered to vote, by where the owner lives" note="Houses on Airbnb are left out, even if the owner lives there, so there are fewer here than in other charts.">
        <Bars rows={bars} counted="houses" max={1} series={namesOf(areas)} />
      </Chart>
    </Part>
  );
};
const lowerPlace: Record<string, string> = { neighborhood: 'in the neighborhood', muni: 'elsewhere in the Muni', alaska: 'elsewhere in Alaska', outside: 'outside Alaska' };

const HOLDINGS: { size: Holding['size']; name: string }[] = [
  { size: 1, name: 'One extra dwelling' },
  { size: 2, name: '2 to 9' },
  { size: 10, name: '10 to 49' },
  { size: 50, name: '50 or more' },
];

const Large: FC<{ areas: Areas }> = ({ areas }) => {
  const { here, others } = areas;
  const { mine: rows, theirs } = useStocks(areas, (area) => holdingsSql(area.where));
  const allOf = (some: Holding[]) => total(some, (h) => h.dwellings);
  const shareOf = (some: Holding[], has: (size: Holding['size']) => boolean) => share(allOf(some.filter((h) => has(h.size))) / allOf(some));
  const all = allOf(rows);
  if (all === 0) return <section id="landlords" />;
  const bars = HOLDINGS.flatMap(({ size, name }): BarRow[] => {
    const markOf = (some: Holding[], area: Area): Bar | null => {
      if (allOf(some) === 0) return null;
      const { owners, dwellings } = some.find((h) => h.size === size) ?? { owners: 0, dwellings: 0 };
      const value = dwellings / allOf(some);
      return {
        value,
        text: share(value),
        note: `${int(owners)} ${owners === 1 ? 'owner' : 'owners'}`,
        tip: `${int(owners)} ${owners === 1 ? 'owner has' : 'owners have'} this many dwellings in the Muni besides their own home. Together they own ${dwellingCount(dwellings)} in ${area.name}.`,
      };
    };
    const marks = [markOf(rows, here), ...others.map((area, i) => markOf(theirs[i]!, area))];
    return marks.some((m) => m && m.value > 0) ? [{ key: String(size), name, marks }] : [];
  });
  const big = rows.filter((h) => h.size >= 10);
  const owners = total(big, (h) => h.owners);
  return (
    <Part
      id="landlords"
      title="Do a few owners have most of it?"
      lead="Are rentals spread among many small landlords, or do a few big ones have most of them?"
      info={
        <>
          <p>This counts the dwellings that are not the owner's own home, by how many of those the owner has in the whole Muni. Public and nonprofit owners are left out.</p>
          <p>
            Many buildings belong to a company set up for that one building. We count companies as one owner when their tax bills go to the same mailing address, unless it is the address of a business that takes mail for many. That can join two owners who share a manager,
            and it misses a company that uses more than one address.
          </p>
        </>
      }
      answer={
        <p>
          {owners > 0
            ? `Leave out the dwellings owners live in, and ${int(all)} privately owned dwellings remain in ${here.name}. Of those, ${share(total(big, (h) => h.dwellings) / all)} belong to just ${int(owners)} ${owners === 1 ? 'owner who has' : 'owners who each have'} 10 or more in the Muni.`
            : `No private owner of a dwelling in ${here.name} has 10 or more in the Muni.`}{' '}
          {shareOf(rows, (size) => size === 1)} belong to someone who has just that one extra dwelling, on Airbnb or not.
          {compared(others, theirs.map((some) => (allOf(some) > 0 ? `${shareOf(some, (size) => size >= 10)} belong to owners with 10 or more, and ${shareOf(some, (size) => size === 1)} to someone with just one` : null)), '')}
        </p>
      }
    >
      <Chart title="Share of the dwellings that are not the owner's home, by how many the owner has in the Muni">
        <Bars rows={bars} series={namesOf(areas)} />
      </Chart>
    </Part>
  );
};

const SORTS: { key: OwnerCell['sort']; name: string; about?: string }[] = [
  { key: 'person', name: 'People' },
  { key: 'trust', name: 'Trusts', about: 'Most are family trusts, which people set up to pass on a house or condo.' },
  { key: 'company', name: 'Companies', about: 'Including many owned by one person or a couple.' },
  { key: 'public', name: 'Public or nonprofit' },
  { key: 'unknown', name: 'Not named' },
];

const Names: FC<{ cells: OwnerCell[]; areas: Areas }> = ({ cells, areas }) => {
  const { here, others } = areas;
  const all = shareRows(cells, areas, SORTS, (c) => ({ [c.sort]: c.dwellings }), { of: 'dwellings' });
  const { mine } = cellsIn(cells, areas);
  const companies = all.find((r) => r.key === 'company');
  const houses = mine.filter((c) => c.type === 'Single-family house');
  return (
    <Part
      id="names"
      title="How many belong to companies?"
      lead="Is the name on the deed a person, a family trust or a company?"
      info={<p>This goes by the name on the parcel record. A company can be one couple with a cabin or a business with thousands of apartments. The report on short-term rentals traces the people behind companies, but only for dwellings on Airbnb.</p>}
      answer={
        <p>
          Companies own {companies?.marks[0].text ?? '0%'} of the dwellings in {here.name}.{compared(others, theirTexts(companies))}
          {total(houses, count) >= FEWEST && ` They own ${share(total(houses.filter((c) => c.sort === 'company'), count) / total(houses, count))} of the single-family houses in ${here.name}.`}
        </p>
      }
    >
      <Chart title="Share of dwellings, by whose name they are in">
        <Bars rows={all} series={namesOf(areas)} />
      </Chart>
    </Part>
  );
};

const HELD = [
  { key: '0', name: 'Less than 2 years' },
  { key: '2', name: '2 to 4 years' },
  { key: '5', name: '5 to 9 years' },
  { key: '10', name: '10 to 19 years' },
  { key: '20', name: '20 years or more' },
];

const Years: FC<{ cells: OwnerCell[]; areas: Areas }> = ({ cells, areas }) => {
  const known = cells.filter((c) => c.held !== null);
  const { here, others } = areas;
  const rows = shareRows(known, areas, HELD, (c) => ({ [String(c.held)]: c.dwellings }), { of: 'dwellings' });
  if (rows.length === 0) return <section id="years" />;
  const recent = rows.filter((r) => Number(r.key) < 5);
  const recentIn = (i: number) => share(total(recent, (r) => r.marks[i]?.value ?? 0));
  const longest = rows.find((r) => r.key === '20');
  return (
    <Part
      id="years"
      title="How long have they owned them?"
      lead="Do people buy here and stay for decades, or do dwellings change hands every few years?"
      info={<p>This counts from the date of the newest deed the Muni has. A deed is also recorded when an owner moves a dwelling into a trust or a company, or adds a spouse, so some have owned longer than this shows.</p>}
      answer={
        <p>
          In {here.name}, {recentIn(0)} of dwellings have a <DeedTip /> less than five years old, so in that time they were probably sold, given away or put in a trust.{compared(others, others.map((_, i) => recentIn(i + 1)))}{longest && ` Another ${longest.marks[0].text} have had no new deed for 20 years or more.`}
        </p>
      }
    >
      <Chart title="Share of dwellings, by the years since the newest deed">
        <Bars rows={rows} series={namesOf(areas)} />
      </Chart>
    </Part>
  );
};

const Buildings: FC<{ cells: OwnerCell[]; areas: Areas }> = ({ cells, areas }) => {
  const { mine, theirs } = cellsIn(cells, areas);
  const { here, others } = areas;
  const by = (some: OwnerCell[]) => ({ all: sumBy(some, (c) => c.type, count), own: sumBy(some, (c) => c.type, (c) => c.own) });
  const a = by(mine);
  const b = theirs.map(by);
  const rows = ranked(
    [...a.all.keys()].flatMap((type): AreaRow[] => {
      if (type === null) return [];
      const markOf = ({ all, own }: typeof a, area: Area): Bar | null => {
        const n = all.get(type) ?? 0;
        const lived = own.get(type) ?? 0;
        return n < FEWEST ? null : { value: lived / n, text: share(lived / n), count: n, tip: `An owner lives in ${int(lived)} of the ${int(n)} dwellings of this kind in ${area.name}, or ${share(lived / n)}.` };
      };
      const first = markOf(a, here);
      return first ? [{ key: type, name: type, marks: [first, ...others.map((area, i) => markOf(b[i]!, area))] }] : [];
    }),
  );
  const top = rows[0];
  const house = rows.find((r) => r.key === 'Single-family house');
  const condo = rows.find((r) => r.key === 'Condo');
  if (!top) return <section id="buildings" />;
  return (
    <Part
      id="buildings"
      title="Which kinds do owners live in?"
      lead="Are owners more likely to live in a house or in a condo?"
      answer={
        <p>
          {house && condo
            ? `Owners live in ${house.marks[0].text} of the single-family houses in ${here.name} and ${condo.marks[0].text} of the condos. The rest may be rented, second homes or empty.`
            : `Owners most often live in this kind in ${here.name}: ${top.name} (${top.marks[0].text}).`}{' '}
          In a duplex or an apartment building, an owner can live in only one of the dwellings.
        </p>
      }
    >
      <Chart title="Share of each kind of dwelling that the owner lives in">
        <Bars rows={rows} counted="dwellings" max={1} series={namesOf(areas)} />
      </Chart>
    </Part>
  );
};

const MEASURES = [
  { value: 'own', label: 'Lived in by owner', of: (c: OwnerCell) => c.own, says: 'have their owner living in them' },
  { value: 'outside', label: 'Outside Alaska', of: (c: OwnerCell) => (c.place === 'outside' ? c.dwellings : 0), says: 'belong to an owner outside Alaska' },
  { value: 'one', label: 'One extra dwelling', of: (c: OwnerCell) => usesOf(c).one ?? 0, says: 'belong to an owner who has just that one in the Muni besides their own home' },
  { value: 'large', label: '10 or more', of: (c: OwnerCell) => usesOf(c).large ?? 0, says: 'belong to an owner with 10 or more' },
  { value: 'airbnb', label: 'Airbnb', of: (c: OwnerCell) => c.listed, says: 'are rented whole on Airbnb' },
] as const;

const Neighborhoods: FC<{ cells: OwnerCell[]; areas: Areas }> = ({ cells, areas: { here, others } }) => {
  const [by, setBy] = useState<(typeof MEASURES)[number]['value']>('own');
  const measure = MEASURES.find((m) => m.value === by)!;
  const all = total(cells, measure.of) / total(cells, count);
  const rows = useMemo(() => {
    const sums = sumBy(cells, (c) => c.council, count);
    const parts = sumBy(cells, (c) => c.council, measure.of);
    return ranked(
      [...sums].flatMap(([council, n]): BarRow[] => {
        if (council === null || n < FEWEST) return [];
        const part = parts.get(council)!;
        return [{ key: council, name: council, isPicked: [here, ...others].some((a) => a.id === council), marks: [{ value: part / n, text: share(part / n), note: `${int(part)} of ${int(n)}`, tip: `In ${council}, ${int(part)} of ${int(n)} dwellings ${measure.says}.` }] }];
      }),
    );
  }, [cells, measure, here, others]);
  const whole: BarRow = { key: ALL, name: areaOf(ALL).label, color: GREY, marks: [{ value: all, text: share(all), tip: `In ${areaOf(ALL).name}, ${share(all)} of dwellings ${measure.says}.` }] };
  const place = rows.findIndex((r) => r.key === here.id);
  if (!rows[0]) return null;
  return (
    <Part
      id="neighborhoods"
      title="How do the neighborhoods differ?"
      lead="Where do most owners live in their own homes, and where do most dwellings belong to someone else?"
      info={<p>The neighborhoods are the Muni's community councils. Those with fewer than {FEWEST} dwellings are not shown.</p>}
      answer={
        <p>
          In {areaOf(ALL).name}, {share(all)} of dwellings {measure.says}. {rows[0].name} has the highest share, {rows[0].marks[0]!.text}.{place >= 0 && ` ${here.label}, at ${rows[place]!.marks[0]!.text}, is ${rankOf(place, rows.length)}.`} For the dwellings on Airbnb,{' '}
          <Link to={OWNERS_REPORT_PAGE} className="text-foreground underline underline-offset-2">
            who owns short-term rentals?
          </Link>{' '}
          goes further.
        </p>
      }
    >
      <Chart title={`Share of each neighborhood's dwellings that ${measure.says}`}>
        <div className="mb-3 overflow-x-auto text-sm">
          <Segmented value={by} options={MEASURES.map(({ value, label }) => ({ value, label }))} onChange={setBy} />
        </div>
        <Bars rows={ranked([...rows, whole])} />
      </Chart>
    </Part>
  );
};
