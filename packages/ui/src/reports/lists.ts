import { createContext, useContext } from 'react';

import type { Dwelling } from '../owners/figures';
import type { List } from '../owners/RecordList';
import { int } from '../format';

/** Opens the records behind a figure. */
export const OpenList = createContext<(list: List) => void>(() => {});

export const dwellingCount = (n: number) => `${int(n)} ${n === 1 ? 'dwelling' : 'dwellings'}`;

/** What opens the list of some dwellings: a button's label, and what it does. */
export function useDwellingList(): (label: string, text: string, dwellings: Dwelling[]) => { label: string; onClick: () => void } | undefined {
  const open = useContext(OpenList);
  return (label, text, dwellings) =>
    dwellings.length === 0
      ? undefined
      : {
          label: `See the ${dwellingCount(dwellings.length)}`,
          onClick: () => open({ of: 'dwelling', ids: dwellings.map((d) => d.id), title: `${label}: ${dwellingCount(dwellings.length)}`, text }),
        };
}
