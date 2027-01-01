import { useState, type FC } from 'react';

import { int, money } from '../../format';
import { FEWEST } from '../../owners/figures';
import { findParcelsSql, NEAR_LOT, NEAR_YEARS, similarSql, type Taxed } from '../../queries/taxes';
import { openRecord } from '../../records/route';
import { useStock } from '../AreaPicker';
import { lower, share } from '../cells';
import { Spreads, type SpreadRow } from '../charts';
import { LEVY_YEAR } from '../incentive/levies';
import { Chart, Part, Stat, Stats } from '../Report';
import { AppraisedTip, MillTip, ParcelTip, TaxableTip } from '../Terms';
import { DISTRICTS, districtMills } from './districts';

const MIN_TYPED = 3;

/** Any parcel, found by its address, beside those like it in each neighborhood. */
export const YourParcel: FC<{ year: number }> = ({ year }) => {
  const [typed, setTyped] = useState('');
  const [chosen, setChosen] = useState<Taxed | null>(null);
  const searching = !chosen && typed.trim().length >= MIN_TYPED;
  const { rows: found, loading } = useStock(searching ? findParcelsSql(typed) : null);
  return (
    <Part
      id="yours"
      title="How does your property compare?"
      lead="Is your dwelling appraised in line with others like it, and what would it be worth in another neighborhood?"
      info={
        <>
          <p>
            Similar parcels are used for the same kind of thing, hold as many dwellings, are on a lot within {share(NEAR_LOT)} of the same size, and were built within {NEAR_YEARS} years. Condos have no lot to compare. The Muni doesn't publish floor area, so a similar parcel can hold a much larger or smaller dwelling.
          </p>
          <p>If your dwelling is appraised well above similar ones nearby, that can be right: it may be larger or newer inside. If you think it is wrong, you can appeal. The Muni mails each year's values in January, and the time to appeal is short.</p>
        </>
      }
      answer={<p>Type the address of a dwelling or any other <ParcelTip /> in the Muni to see what the Muni says it is worth, its tax, and what similar ones are worth in each neighborhood.</p>}
    >
      <div className="max-w-xl">
        <label className="text-sm">
          Address or parcel id
          <input
            className="bg-background mt-1 w-full rounded-md border px-2 py-1.5"
            value={typed}
            placeholder="160 Crystal Mountain"
            onChange={(e) => {
              setTyped(e.target.value);
              setChosen(null);
            }}
          />
        </label>
        {searching && !loading && (
          <ul className="mt-1 divide-y rounded border text-sm">
            {found.map((p) => (
              <li key={p.parcel_id}>
                <button
                  type="button"
                  className="hover:bg-muted w-full px-2 py-1.5 text-left"
                  onClick={() => {
                    setChosen(p);
                    setTyped(p.address ?? p.parcel_id);
                  }}
                >
                  {p.address ?? p.parcel_id} <span className="text-muted-foreground">{[p.council, p.land_use].filter(Boolean).join(', ')}</span>
                </button>
              </li>
            ))}
            {found.length === 0 && <li className="text-muted-foreground px-2 py-1.5">No parcel has an address that starts like that.</li>}
          </ul>
        )}
      </div>
      {chosen && <Compared parcel={chosen} year={year} />}
    </Part>
  );
};

const Compared: FC<{ parcel: Taxed; year: number }> = ({ parcel: p, year }) => {
  const { rows, loading } = useStock(similarSql(p));
  const district = p.district === null ? undefined : DISTRICTS[p.district];
  const shown = rows.filter((r) => r.parcels >= FEWEST).sort((a, b) => b.value - a.value);
  const near = shown.find((r) => r.council === p.council);
  const change = p.value_2 ? p.value / p.value_2 - 1 : null;
  const signed = (n: number) => `${n < 0 ? '−' : '+'}${share(Math.abs(n))}`;
  const bars = shown.map((r): SpreadRow => ({
    key: r.council,
    name: r.council,
    low: r.value_low,
    middle: r.value,
    high: r.value_high,
    count: r.parcels,
    other: p.value,
    isPicked: r.council === p.council,
    text: money(r.value, true),
    tip: `The middle one of ${int(r.parcels)} is appraised at ${money(r.value)}: the middle land at ${money(r.land)} and the middle building at ${money(r.building)}.${r.change === null ? '' : ` Since ${year - 2}, the middle one changed by ${signed(r.change)}.`}`,
  }));
  return (
    <>
      <Stats>
        <Stat value={money(p.value)} label={<><AppraisedTip word="appraised value" /> in {year}</>} note={`Land ${money(p.land)}, building ${money(p.building)}`} />
        <Stat value={change === null ? 'New' : signed(change)} label={`change in appraised value since ${year - 2}`} note={near?.change != null ? `${signed(near.change)} for the middle similar one in ${p.council}` : undefined} />
        <Stat value={money(p.taxable)} label={<><TaxableTip />, after exemptions</>} />
        {district && <Stat value={money((p.taxable * districtMills(district)) / 1000)} label={`tax in ${LEVY_YEAR}, about`} note={<>{districtMills(district).toFixed(2)} <MillTip /> in tax district {p.district}</>} />}
      </Stats>
      {!loading &&
        (bars.length > 0 ? (
          <Chart
            title={`Similar ${lower(p.class)}: ${[p.lot_size !== null && p.class !== 'Condos' && `lots of ${int(p.lot_size * (1 - NEAR_LOT))} to ${int(p.lot_size * (1 + NEAR_LOT))} square feet`, p.year_built !== null && `built ${p.year_built - NEAR_YEARS} to ${p.year_built + NEAR_YEARS}`].filter(Boolean).join(', ')}`}
            note={`Each row is a neighborhood, and the orange mark is this parcel's own value. The number beside each name is how many similar parcels are there. Neighborhoods with fewer than ${FEWEST} are not shown.`}
          >
            <Spreads rows={bars} format={(n) => money(n, true)} other="This parcel" noun={{ one: 'similar parcel', many: 'similar parcels' }} />
          </Chart>
        ) : (
          <p className="text-muted-foreground text-sm">No neighborhood has {FEWEST} parcels like this one.</p>
        ))}
      <button type="button" onClick={() => openRecord('parcel', p.parcel_id)} className="text-sm underline underline-offset-2">
        Everything on record about this parcel
      </button>
    </>
  );
};
