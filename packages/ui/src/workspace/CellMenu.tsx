import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@sqlrooms/ui';
import { useState, type FC, type ReactElement } from 'react';
import { isoDate, money } from '../format';
import { recordName } from '../records/Badge';
import { titleCaseAddress } from '../records/address';
import { useLabel } from '../records/labels';
import { openRecord } from '../records/route';
import type { Row } from '../records/sql';
import type { Column } from '../records/types';
import { isCategory, isNumeric, valueName, type Filter } from '../queries/filters';
import { columnOf, type View } from './view';

/** Most values of one cell the menu lists. */
const LISTED = 8;

interface Target {
  column: Column;
  /** The cell's values the menu offers, as text; none for an empty cell. */
  values: string[];
  /** The name an unmatched owner or registrant is shown by. */
  name?: string;
}

/** What was right-clicked: the badge or tag under the pointer, or else everything in its cell. */
function targetOf(element: Element, view: View, rowOf: (index: number) => Row | undefined): Target | null {
  const cell = element.closest<HTMLElement>('[data-column]');
  const column = cell && columnOf(view.source, cell.dataset.column!);
  const row = cell && rowOf(Number(cell.dataset.row));
  if (!column || !row || column.kind === 'url') return null;
  const one = element.closest<HTMLElement>('[data-value]')?.dataset.value;
  if (one !== undefined) return { column, values: [one] };
  const value = row[column.key];
  const text = (v: unknown) => (column.kind === 'date' && typeof v === 'number' ? isoDate(v) : String(v));
  const name = column.unlinked && row[column.unlinked.name];
  if (name && Array.isArray(value) && value.length === 0) return { column, values: [], name: String(name) };
  return { column, values: (Array.isArray(value) ? value : value == null || value === '' ? [] : [value]).map(text) };
}

function filterFor(column: Column, value: string): Filter {
  if (isNumeric(column)) return { op: 'range', min: Number(value), max: Number(value) };
  if (column.kind === 'date') return { op: 'range', min: value, max: value };
  return { op: 'in', values: [value] };
}

/** Wraps a grid's rows: right-clicking a cell offers to keep only the rows that share its value. */
export const CellMenu: FC<{ view: View; rowOf: (index: number) => Row | undefined; children: ReactElement }> = ({ view, rowOf, children }) => {
  const [target, setTarget] = useState<Target | null>(null);
  return (
    <ContextMenu modal={false}>
      <ContextMenuTrigger
        asChild
        onContextMenuCapture={(e) => {
          const next = targetOf(e.target as Element, view, rowOf);
          // Off the cells, the browser's own menu opens.
          if (next) setTarget(next);
          else e.stopPropagation();
        }}
        // On a touch screen a long press opens the menu, with no such event.
        onPointerDownCapture={(e) => e.pointerType !== 'mouse' && setTarget(targetOf(e.target as Element, view, rowOf))}
      >
        {children}
      </ContextMenuTrigger>
      {target && (
        <ContextMenuContent className="max-w-96 text-xs">
          {target.values.slice(0, LISTED).map((value) => (
            <ValueItem key={value} view={view} column={target.column} value={value} />
          ))}
          {target.name && (
            <ContextMenuItem className="text-xs" onSelect={() => view.setFilter(target.column.key, { op: 'contains', text: target.name! })}>
              <span className="truncate">
                Show only <b className="font-semibold">{target.name}</b>
              </span>
            </ContextMenuItem>
          )}
          {target.values.length === 0 && !target.name && (
            <ContextMenuItem className="text-xs" onSelect={() => view.setFilter(target.column.key, isCategory(target.column) ? { op: 'in', values: [null] } : { op: 'filled', filled: false })}>
              Show only {view.source.noun} with no value for {target.column.label}
            </ContextMenuItem>
          )}
          {target.column.key in view.filters && (
            <ContextMenuItem className="text-xs" onSelect={() => view.setFilter(target.column.key, null)}>
              Clear the filter on {target.column.label}
            </ContextMenuItem>
          )}
          {target.values.length === 1 && <OneValueItems column={target.column} value={target.values[0]!} />}
        </ContextMenuContent>
      )}
    </ContextMenu>
  );
};

/** A stored value as the grid shows it. */
function useName(column: Column, value: string): string {
  const to = column.kind === 'link' || column.kind === 'links' ? column.to : null;
  const label = useLabel(to ?? 'listing', to ? value : null);
  if (to) return recordName(to, label?.badge ?? value);
  if (column.kind === 'money') return money(Number(value));
  if (isCategory(column)) return valueName(column, value);
  return column.address ? titleCaseAddress(value) : value;
}

const ValueItem: FC<{ view: View; column: Column; value: string }> = ({ view, column, value }) => {
  const name = useName(column, value);
  return (
    <ContextMenuItem className="text-xs" onSelect={() => view.setFilter(column.key, filterFor(column, value))}>
      <span className="truncate">
        Show only <b className="font-semibold">{name}</b>
      </span>
      <span className="text-muted-foreground ml-auto shrink-0 pl-4">{column.label}</span>
    </ContextMenuItem>
  );
};

const OneValueItems: FC<{ column: Column; value: string }> = ({ column, value }) => {
  const name = useName(column, value);
  return (
    <>
      <ContextMenuSeparator />
      {(column.kind === 'link' || column.kind === 'links') && (
        <ContextMenuItem className="text-xs" onSelect={() => openRecord(column.to, value)}>
          <span className="truncate">Open {name}</span>
        </ContextMenuItem>
      )}
      <ContextMenuItem className="text-xs" onSelect={() => void navigator.clipboard.writeText(name).catch(() => {})}>
        Copy
      </ContextMenuItem>
    </>
  );
};
