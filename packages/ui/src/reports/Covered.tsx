import type { FC } from 'react';

import { int, monthName } from '../format';
import { DAYS_READ_SQL } from '../queries/dwellings';
import { useQuery } from '../records/sql';
import { hasSummer } from './dwellings';
import { useMonths } from './useDwellings';

const everywhere = () => true;

/** Says which finished months the figures are over, on how many of their days we looked, and whether they leave out the busy season. */
export const Covered: FC = () => {
  const months = useMonths(everywhere).filter((m) => m.finished);
  const [read] = useQuery(DAYS_READ_SQL, 'owners').previous;
  const [first, last] = [months[0], months.at(-1)];
  if (!first || !last) return null;
  return (
    <>
      These cover the finished months on record, {first === last ? monthName(first.month) : `${monthName(first.month)} to ${monthName(last.month)}`}.
      {read && ` We read the calendars on ${int(Number(read.looked))} of those ${int(Number(read.days))} days, and allow in the estimates for the bookings missed on the rest.`}
      {!hasSummer(months) && ' They hold none of the summer, when most visitors come, so a full year would look busier.'}
    </>
  );
};
