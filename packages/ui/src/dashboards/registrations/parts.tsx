import { PROBLEM, PROBLEMS, type Case } from '@anchorage-housing/registration-problems/problems';
import type { Problem } from '@anchorage-housing/registration-problems/sql';
import { placesSql, type Place } from '@anchorage-housing/registration-problems/places';
import type { FC, ReactNode } from 'react';
import { Tag } from '../../records/Badge';
import type { Column } from '../../records/types';
import type { LayerStyle, MapLayer } from '../../workspace/layerStyle';
import { valueColor, type Rgb } from '../../workspace/palette';
import type { LayerType } from '../../workspace/sources';
import { fixedView } from '../../workspace/view';

const COLUMN: Column = {
  key: 'problem',
  label: "What doesn't match",
  kind: 'tag',
  values: PROBLEMS.map((p) => p.key),
  names: Object.fromEntries(PROBLEMS.map((p) => [p.key, p.label])),
  help: 'What does not match.',
};

export const problemColor = (problem: Problem): Rgb => valueColor(COLUMN, problem);

export const ProblemTag: FC<{ problem: Problem }> = ({ problem }) => (
  <span className="[&>span]:rounded-xl [&>span]:whitespace-normal">
    <Tag column={COLUMN} value={problem} />
  </span>
);

/** The kinds that have cases, and how many. */
export const kindsOf = (cases: Case[]) =>
  PROBLEMS.map(({ key }) => ({ ...PROBLEM[key], count: cases.filter((c) => c.problem === key).length })).filter((p) => p.count > 0);

/** A link to another site. */
export const Out: FC<{ href: string; children: ReactNode }> = ({ href, children }) => (
  <a href={href} target="_blank" rel="noreferrer" className="text-primary underline">
    {children}
  </a>
);

/** A layer over `places` themselves: a case puts a listing at its Airbnb pin, and the records table may have it at its registered address. */
export const layerOf = (noun: string, places: Place[], style: Pick<LayerStyle, 'color' | 'size'> & Partial<LayerStyle>, type?: LayerType): MapLayer => ({
  view: fixedView(
    { table: placesSql(places), needs: 'database', noun, type, idKey: 'id', labelKey: 'label', columns: [], mapped: true, defaultSort: { key: 'id', desc: false } },
    'true',
  ),
  style: { shape: 'points', colorBy: null, opacity: 0.9, ...style },
});

/** Gives the keyboard back to the button that opened a dialog, marked with `data-opens`, unless another dialog took its place. */
export function returnFocus(e: Event, hash: string): void {
  e.preventDefault();
  if (document.querySelector('[role=dialog]')) return;
  document.querySelector<HTMLElement>(`[data-opens="${hash}"]`)?.focus();
}

/** Starts the keyboard at the dialog itself, not at its first link. */
export function focusDialog(e: Event): void {
  e.preventDefault();
  (e.currentTarget as HTMLElement).focus();
}

export const ABOUT = 'about';
export const caseHash = (id: string) => `case-${id}`;
