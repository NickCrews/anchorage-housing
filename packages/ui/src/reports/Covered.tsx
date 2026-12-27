import type { FC } from 'react';

import { monthName } from '../format';
import { hasSummer } from './dwellings';
import { useMonths } from './useDwellings';

const everywhere = () => true;

/** Says which finished months the figures are over, and whether they leave out the busy season. */
export const Covered: FC = () => {
  const months = useMonths(everywhere).filter((m) => m.finished);
  const [first, last] = [months[0], months.at(-1)];
  if (!first || !last) return null;
  return (
    <>
      These cover the finished months on record, {first === last ? monthName(first.month) : `${monthName(first.month)} to ${monthName(last.month)}`}.
      {!hasSummer(months) && ' They hold none of the summer, when most visitors come, so a full year would look busier.'}
    </>
  );
};
