import type { FC } from 'react';
import { Histogram } from '../../workspace/charts';
import { columnOf } from '../../workspace/view';
import { useXf } from './context';

/** The workspace histogram of one column of the chapter's table. */
export const XfHistogram: FC<{ column: string; label: string; bins?: number; cap?: number }> = ({ column, bins = 40, ...props }) => {
  const { view } = useXf();
  const c = columnOf(view.source, column);
  return c ? <Histogram view={view} column={c} bins={bins} {...props} /> : null;
};
