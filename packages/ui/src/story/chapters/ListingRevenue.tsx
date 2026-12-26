import type { FC } from 'react';
import { int, money, monthName, pct1 } from '../../format';
import { useRow } from '../../lib/query';
import { Estimated } from '../../estimates/Estimated';
import { Chapter, ChapterGrid, useStepState } from '../Chapter';
import { useStory } from '../context';
import { useStartedMonths } from '../hooks';
import { revenueSummarySql } from '../../queries/story/listingRevenue';
import { Caveat, N, Select } from '../ui';
import { REVENUE_CAP, TABLE_COLUMNS } from '../xf/table';
import { XfHistogram } from '../xf/XfHistogram';
import { XfProvider } from '../xf/XfProvider';
import { XfSide } from '../xf/XfSide';

export const ListingRevenue: FC = () => {
  const { meta } = useStory();
  const focus = meta?.focusMonthSql ?? '';

  const { row: s } = useRow(revenueSummarySql(focus), { enabled: !!focus });

  const month = meta ? monthName(meta.focusMonth) : '…';

  return (
    <Chapter
      id="q1"
      title="How much does a short-term rental earn?"
      lede={
        <>
          Rent and mortgages are paid by the month, so we look at what each Airbnb listing earned in a month:
          the nights guests booked, times the price the listing was asking.
        </>
      }
      steps={[
        <>
          In <N>{month}</N>, the typical Anchorage listing earned about <N>{money(s?.p50)}</N>. Most earned
          between <N>{money(s?.p20)}</N> and <N>{money(s?.p80)}</N>, out of {int(s?.listings)} listings.
          <Caveat>{int(s?.zero)} listings probably had no guests that month.</Caveat>
        </>,
        <>
          A few listings earn most of the money. The top tenth took in <N>{pct1(s?.topShare)}</N> of all the
          earnings. Drag across the right end of the chart to see where those listings are and who runs them.
        </>,
        <>
          These are estimates. Depending on how we count nights the calendar shows as closed, the typical listing
          earned anywhere from <N>{money(s?.p50Low)}</N> to <N>{money(s?.p50High)}</N>.{' '}
          <Estimated>See why, and choose for yourself</Estimated>.
        </>,
        <>
          Click any dot on the map or row in the table to see one listing month by month: how many nights were
          booked, what it charged, who runs it and who owns the dwelling.
        </>,
      ]}
      visual={(step) => <Visual step={step} focusMonth={focus} />}
    />
  );
};

const Visual: FC<{ step: number; focusMonth: string }> = ({ step, focusMonth }) => {
  const months = useStartedMonths();
  const { state, update, exploring, reset } = useStepState<{ month: string }>(step, [{ month: focusMonth }]);
  return (
    <XfProvider chapterId="q1" month={state.month}>
      <ChapterGrid
        exploring={exploring}
        onReset={reset}
        controls={
          <Select
            label="Month"
            value={state.month}
            options={months.map((m) => ({ value: m.value, label: m.label }))}
            onChange={(month) => update({ month })}
          />
        }
        chart={<XfHistogram column="revenue" cap={REVENUE_CAP} label="Earnings for the month ($; $8,000 or more shown at 8,000)" />}
        caption="Number of listings by what they earned. The dashed line is the middle listing. Earnings are what guests paid, before Airbnb's fees, room tax and cleaning fees."
        side={<XfSide colorBy="revenue" columns={TABLE_COLUMNS.revenue} />}
      />
    </XfProvider>
  );
};
