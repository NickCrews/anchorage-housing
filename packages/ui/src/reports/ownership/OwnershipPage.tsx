import { useMemo, useState, type FC } from 'react';

import { Segmented, Select } from '../../components/ui';
import { int, pct1 } from '../../format';
import { useRows } from '../../lib/query';
import { ALL } from '../../owners/figures';
import { DwellingTip } from '../../owners/Tips';
import { presentSql } from '../../queries/offers';
import { BANDS, HOMES_SQL, LARGE_OWNERS_SQL, OWNER_BANDS_SQL, type BandRow, type HomesRow, type LargeOwner } from '../../queries/ownership';
import { Bars, BLUE, Columns, GREY, ORANGE, Split } from '../charts';
import { total } from '../dwellings';
import { Chart, Part, Report, Stat, Stats } from '../Report';
import { BAND_NAMES, groupsBy, homesIn, KIND_NAMES, livedIn, MEASURES, ownerName, placesBy, shareOf, type Measure } from './figures';

const SECTIONS = [
  { id: 'lived', name: 'Owner lives there' },
  { id: 'size', name: 'Homes per owner' },
  { id: 'kind', name: 'Kind of owner' },
  { id: 'where', name: 'Where owners are' },
  { id: 'largest', name: 'Largest owners' },
  { id: 'places', name: 'Neighborhoods' },
];

const homeCount = (n: number) => `${int(n)} ${n === 1 ? 'home' : 'homes'}`;

/** Whose the Muni's dwellings are, listed on Airbnb or not. */
export const OwnershipPage: FC = () => {
  const present = useRows(presentSql('derived_combined_owners'));
  const enabled = (present.rows[0]?.n ?? 0) > 0;
  const homes = useRows(HOMES_SQL, { enabled });
  const bands = useRows(OWNER_BANDS_SQL, { enabled });
  const large = useRows(LARGE_OWNERS_SQL, { enabled });
  const [area, setArea] = useState(ALL);
  const { rows } = homes;
  const councils = useMemo(() => groupsBy(rows, (r) => r.council).map((g) => g.key).sort(), [rows]);
  const loaded = rows.length > 0 && bands.rows.length > 0 && !large.isLoading;
  return (
    <Report
      title="Who owns Anchorage's homes?"
      intro={
        <>
          The owners of every <DwellingTip word="home" /> in the Municipality of Anchorage: how many homes are lived in by their owner, how many homes each owner has, what kind of owner has them, and where those owners get their mail.
        </>
      }
      sections={SECTIONS}
      controls={
        loaded && (
          <div className="py-2 text-sm">
            <Select label="Neighborhood" value={area} options={[{ value: ALL, label: 'Whole Muni' }, ...councils.map((value) => ({ value, label: value }))]} onChange={setArea} />
          </div>
        )
      }
      loading="Matching homes and owners"
      error={[present, homes, bands, large].find((q) => q.error)?.error?.message ?? null}
    >
      {!present.isLoading && !enabled ? (
        <p className="mt-8">This copy of the database does not say which parcels have the same owner.</p>
      ) : (
        loaded && <Figures all={rows} bands={bands.rows} large={large.rows} area={area} />
      )}
    </Report>
  );
};

const Figures: FC<{ all: HomesRow[]; bands: BandRow[]; large: LargeOwner[]; area: string }> = ({ all, bands, large, area }) => {
  const rows = useMemo(() => (area === ALL ? all : all.filter((r) => r.council === area)), [all, area]);
  const place = area === ALL ? 'the Muni' : area;
  const homes = homesIn(rows);
  return (
    <>
      <Stats>
        <Stat value={int(homes)} label={`homes in ${place}`} />
        <Stat value={pct1(livedIn(rows) / homes)} label="are claimed by their owner as their primary residence" note="At least this many are lived in by their owner" />
        <Stat value={pct1(shareOf(rows, (r) => r.band === 1))} label="belong to an owner with no other home in the Muni" />
        <Stat value={pct1(shareOf(rows, (r) => r.band === 100))} label="belong to an owner with 100 or more homes in the Muni" />
      </Stats>
      <p className="text-muted-foreground mt-6 max-w-3xl text-sm leading-relaxed">
        From the Muni's property records, which name the owner of each parcel. An apartment building is one parcel, and each apartment in it counts as a home. Homes in mobile home parks are left out, because the records give the owner of the
        park's land and not how many homes are on it. So are the few parcels whose owner the records don't name.
      </p>
      <LivedIn rows={rows} place={place} />
      <Sizes rows={rows} bands={bands} place={place} />
      <Kinds rows={rows} place={place} />
      <Where rows={rows} place={place} />
      <Largest large={large} />
      <Places all={all} />
    </>
  );
};

const LivedIn: FC<{ rows: HomesRow[]; place: string }> = ({ rows, place }) => {
  const types = groupsBy(rows, (r) => r.type).filter((g) => g.homes >= 10);
  const share = livedIn(rows) / homesIn(rows);
  return (
    <Part
      id="lived"
      title="How many homes are lived in by their owner?"
      info={
        <>
          <p>An owner who lives in their home can claim a property tax exemption for a primary residence, or for a senior's or disabled veteran's. We count one home as lived in by its owner on each parcel with one of those.</p>
          <p>The rest are not all rentals. Some owners who live in their home have not claimed the exemption, such as people who bought it lately, and some homes are second homes or empty. Nothing in the records tells these apart.</p>
          <p>A duplex whose owner lives on one side has one home lived in by its owner and one that is not.</p>
        </>
      }
      answer={
        <p>
          Owners claim {pct1(share)} of the homes in {place} as their primary residence. The other {pct1(1 - share)} are rented, second homes or empty, or lived in by an owner who has not claimed the exemption.
        </p>
      }
    >
      <Chart title="Share of homes claimed as the owner's primary residence, by kind of building">
        <Bars
          max={1}
          mark={{ value: share, name: `All homes in ${place}` }}
          rows={types.map((g) => {
            const lived = livedIn(g.rows);
            return { key: g.key, name: g.key, value: lived / g.homes, text: pct1(lived / g.homes), note: `of ${int(g.homes)}`, tip: `Owners claim ${int(lived)} of the ${homeCount(g.homes)} of this kind in ${place} as their primary residence.` };
          })}
        />
      </Chart>
    </Part>
  );
};

const Sizes: FC<{ rows: HomesRow[]; bands: BandRow[]; place: string }> = ({ rows, bands, place }) => {
  const matched = bands.filter((b) => b.matched);
  const raw = bands.filter((b) => !b.matched);
  const owners = total(matched, (b) => b.owners);
  const shareIn = (some: BandRow[], from: number) => total(some.filter((b) => b.band >= from), (b) => b.homes) / total(some, (b) => b.homes);
  const several = shareOf(rows, (r) => r.band >= 5);
  return (
    <Part
      id="size"
      title="How many homes does each owner have?"
      info={
        <>
          <p>An owner's homes are counted across the whole Muni, whichever neighborhood is picked. Homes they have elsewhere are not counted.</p>
          <p>
            Large owners often hold each building in a company of its own. We count parcels as one owner's when the owner has the same name, similar names at one mailing address, or companies that State filings say have the same owner. We also do when
            most companies at a mailing address turn out to have one owner.
          </p>
          <p>
            By the names in the property records alone, owners with 100 or more homes would have {pct1(shareIn(raw, 100))} of homes instead of {pct1(shareIn(matched, 100))}. Some matches are still missed, so large owners may have more than this shows. A
            few may be wrong.
          </p>
          <p>Several people can own a company together. Their other homes then count as one owner's.</p>
        </>
      }
      answer={
        <p>
          {pct1(several)} of the homes in {place} belong to an owner with 5 or more. Across the Muni, {pct1(matched.find((b) => b.band === 1)!.owners / owners)} of the {int(owners)} owners have one home.
        </p>
      }
    >
      <Chart title={`Share of homes in ${place}, by how many homes their owner has`}>
        <Columns
          name="Share of homes by how many homes their owner has"
          format={pct1}
          columns={BANDS.map((band) => {
            const share = shareOf(rows, (r) => r.band === band);
            const muni = matched.find((b) => b.band === band);
            return {
              key: band,
              value: share,
              label: BAND_NAMES[band].replace(' or more homes', '+').replace(/ homes?$/, '').replace(' to ', '–'),
              title: `Owners with ${BAND_NAMES[band]}`,
              lines: `${pct1(share)} of the homes in ${place}. Across the Muni, ${int(muni?.owners ?? 0)} owners have this many, with ${homeCount(muni?.homes ?? 0)}.`,
            };
          })}
        />
      </Chart>
    </Part>
  );
};

const Kinds: FC<{ rows: HomesRow[]; place: string }> = ({ rows, place }) => {
  const kinds = groupsBy(rows, (r) => r.kind);
  const all = homesIn(rows);
  const share = (kind: string) => (kinds.find((k) => k.key === kind)?.homes ?? 0) / all;
  return (
    <Part
      id="kind"
      title="What kind of owner has them?"
      info={
        <>
          <p>We read the kind from the owner's name and from State filings. A company can be one person's: many people hold a rental in a company of their own. Most trusts are a family's.</p>
          <p>Governments include the public housing agencies: Cook Inlet Housing Authority, which is tribal, and Alaska Housing Finance Corporation. Homes that a government or nonprofit owns through a company count as theirs, where State filings say so.</p>
        </>
      }
      answer={
        <p>
          People own {pct1(share('person'))} of the homes in {place} in their own names, and companies own {pct1(share('company'))}.
        </p>
      }
    >
      <Chart title={`Share of homes in ${place}, by kind of owner`}>
        <Bars
          rows={kinds.map((g) => ({
            key: g.key,
            name: KIND_NAMES[g.key] ?? g.key,
            value: g.homes / all,
            text: pct1(g.homes / all),
            note: homeCount(g.homes),
            tip: `${homeCount(g.homes)} in ${place}. Owners claim ${pct1(livedIn(g.rows) / g.homes)} of them as their primary residence.`,
          }))}
        />
      </Chart>
    </Part>
  );
};

const Where: FC<{ rows: HomesRow[]; place: string }> = ({ rows, place }) => {
  const known = rows.filter((r) => r.mail !== 'unknown');
  const share = (mail: string) => shareOf(known, (r) => r.mail === mail);
  const outside = known.filter((r) => r.mail === 'outside');
  const states = groupsBy(outside, (r) => r.state);
  return (
    <Part
      id="where"
      title="Where are the owners?"
      info={
        <>
          <p>This is where the Muni mails the owner's property tax bill. It is the best sign the records give of where an owner is, and it can be wrong either way: a company from outside Alaska can have its mail sent to an office here, and a local owner can have an accountant elsewhere.</p>
          <p>States are by the postal code in the address. Military addresses overseas have codes of their own: AE, AP and AA.</p>
        </>
      }
      answer={
        <p>
          The tax bill for {pct1(share('muni'))} of the homes in {place} goes to an address in the Muni, and for {pct1(share('outside'))} it goes outside Alaska.
        </p>
      }
    >
      <Chart title={`Homes in ${place}, by where their owner's tax bill goes`}>
        <Split
          parts={[
            { name: 'in the Muni', share: share('muni'), color: BLUE },
            { name: 'elsewhere in Alaska', share: share('alaska'), color: GREY },
            { name: 'outside Alaska', share: share('outside'), color: ORANGE },
          ]}
        />
      </Chart>
      {states.length > 0 && (
        <Chart title="Homes whose owner's tax bill goes outside Alaska, by state">
          <Bars rows={states.slice(0, 10).map((g) => ({ key: g.key, name: g.key, value: g.homes, text: int(g.homes), note: `${pct1(g.homes / homesIn(outside))} of these`, tip: `The tax bills for ${homeCount(g.homes)} in ${place} go to ${g.key}.` }))} />
        </Chart>
      )}
    </Part>
  );
};

const MAIL: Record<string, string> = { muni: 'the Muni', alaska: 'elsewhere in Alaska', unknown: 'an unknown place' };

const Largest: FC<{ large: LargeOwner[] }> = ({ large }) => {
  const [first] = large;
  return (
    <Part
      id="largest"
      title="Who are the largest owners?"
      info={
        <>
          <p>Every owner we find with 100 or more homes in the whole Muni. The name is the one that covers the most of an owner's homes, or that of the company State filings say is behind them.</p>
          <p>These are the owners of record, who are often not who a tenant deals with: a management company may run the building. Some buildings have several owners, who are counted as one here. An owner a State filing names can also be only an investor.</p>
          <p>The number of homes is the Muni's count of living units, which has mistakes.</p>
        </>
      }
      answer={
        first && (
          <p>
            {large.length} owners have 100 or more homes. The largest is {ownerName(first.name)}, with {int(first.homes)}, under {int(first.names)} different names in the property records.
          </p>
        )
      }
    >
      <Chart title="Homes in the whole Muni, for each owner with 100 or more">
        <Bars
          rows={large.map((o) => ({
            key: o.id,
            name: ownerName(o.name),
            value: o.homes,
            text: int(o.homes),
            note: o.parcels === 1 ? 'on 1 parcel' : `on ${int(o.parcels)} parcels`,
            tip: `${homeCount(o.homes)} on ${int(o.parcels)} ${o.parcels === 1 ? 'parcel' : 'parcels'}, under ${int(o.names)} ${o.names === 1 ? 'name' : 'names'} in the property records. Most of the tax bills go to ${o.mail === 'outside' ? o.state : MAIL[o.mail]}.`,
          }))}
        />
      </Chart>
    </Part>
  );
};

const Places: FC<{ all: HomesRow[] }> = ({ all }) => {
  const [measure, setMeasure] = useState<Measure>('lived');
  const places = useMemo(() => placesBy(all, measure), [all, measure]);
  const { of, label } = MEASURES.find((m) => m.value === measure)!;
  const [first, last] = [places[0], places.at(-1)];
  return (
    <Part
      id="places"
      title="How do neighborhoods differ?"
      info={<p>Neighborhoods are the Muni's community councils. An owner's homes are counted across the whole Muni, so a neighborhood can have homes of a large owner and few of them.</p>}
      answer={
        first &&
        last &&
        first !== last && (
          <p>
            By this measure, {first.key} has the highest share, {pct1(first.share)}, and {last.key} the lowest, {pct1(last.share)}.
          </p>
        )
      }
    >
      <div className="text-sm">
        <Segmented value={measure} options={MEASURES.map(({ value, label }) => ({ value, label }))} onChange={setMeasure} />
      </div>
      <Chart title={`Share of homes, by neighborhood: ${label.toLowerCase()}`}>
        <Bars
          max={Math.max(...places.map((p) => p.share))}
          mark={{ value: of(all), name: 'The whole Muni' }}
          rows={places.map((p) => ({ key: p.key, name: p.key, value: p.share, text: pct1(p.share), note: `of ${int(p.homes)}`, tip: `${pct1(p.share)} of the ${homeCount(p.homes)} in ${p.key}.` }))}
        />
      </Chart>
    </Part>
  );
};
