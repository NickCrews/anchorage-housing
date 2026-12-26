import { useEffect, useState, type FC } from 'react';
import { int } from '../format';
import { recordName } from '../records/Badge';
import { useLabel } from '../records/labels';
import { openRecord, type LinkedFrom } from '../records/route';
import { useQuery } from '../records/sql';
import { RECORDS, type Column, type LinkTarget } from '../records/types';
import { countSql } from '../queries/charts';
import { describeFilter, type Filter } from '../queries/filters';
import { columnOf, type View } from './view';

/** How many rows the view keeps, null until counted. */
export function useCount(view: View): number | null {
  const { previous } = useQuery(countSql({ table: view.source.table, predicate: view.predicate }), view.source.needs);
  return previous[0] ? Number(previous[0].n) : null;
}

/** Above a grid: search, the filters in force wherever they were set, and how many rows are left. */
export const ViewBar: FC<{ view: View }> = ({ view }) => {
  const { source, search, setSearch } = view;
  const [text, setText] = useState(search);
  useEffect(() => setText(search), [search]);
  useEffect(() => {
    if (text === search) return;
    const t = setTimeout(() => setSearch(text), 250);
    return () => clearTimeout(t);
  }, [text, search, setSearch]);
  const count = useCount(view);
  const filters = Object.entries(view.filters);
  const narrowed = filters.length > 0 || view.linked !== null || search !== '' || view.followMap;
  return (
    <div className="flex flex-wrap items-center gap-2 border-b px-3 py-1.5 text-xs">
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={`Search ${source.noun}`}
        aria-label={`Search ${source.noun}`}
        className="border-input bg-background h-7 w-44 rounded border px-2"
      />
      {source.mapped && (
        <label className="flex cursor-pointer items-center gap-1.5" title="Keep only rows on the part of the map you can see">
          <input type="checkbox" checked={view.followMap} onChange={(e) => view.setFollowMap(e.target.checked)} />
          Only what's on the map
        </label>
      )}
      {view.linked && <LinkedChip linked={view.linked} onRemove={() => view.setLinked(null)} />}
      {filters.map(([key, filter]) => {
        const column = columnOf(source, key);
        return column && (
        <span key={key} className="border-primary/40 bg-primary/5 inline-flex max-w-72 items-center gap-1 rounded-full border py-0.5 pr-1 pl-2.5">
          <span className="truncate">
            <b className="font-medium">{column.label}</b> <FilterText column={column} filter={filter} />
          </span>
          <button type="button" onClick={() => view.setFilter(key, null)} aria-label="Remove this filter" className="hover:bg-primary/15 rounded-full px-1 leading-none">
            ×
          </button>
        </span>
        );
      })}
      {narrowed && (
        <button type="button" onClick={view.clear} className="text-primary underline">
          Clear all
        </button>
      )}
      <span className="text-muted-foreground ml-auto tabular-nums">{count === null ? '…' : `${int(count)} ${source.noun}`}</span>
    </div>
  );
};

/** A filter in words. One set to linked records names them. */
const FilterText: FC<{ column: Column; filter: Filter }> = ({ column, filter }) =>
  (column.kind === 'link' || column.kind === 'links') && filter.op === 'in' ? (
    <>
      is{' '}
      {filter.values.map((id, i) => (
        <span key={id}>
          {i > 0 && ' or '}
          {id === null ? '(empty)' : <LinkedName type={column.to} id={id} />}
        </span>
      ))}
    </>
  ) : (
    describeFilter(column, filter)
  );

const LinkedName: FC<{ type: LinkTarget; id: string }> = ({ type, id }) => recordName(type, useLabel(type, id)?.badge ?? id);

/** Says whose linked records the table is narrowed to, and opens that record. */
const LinkedChip: FC<{ linked: LinkedFrom; onRemove: () => void }> = ({ linked, onRemove }) => {
  const label = useLabel(linked.type, linked.id);
  const field = RECORDS[linked.type].columns.find((c) => c.key === linked.via)?.label ?? '';
  return (
    <span className="border-primary/40 bg-primary/5 inline-flex max-w-96 items-center gap-1 rounded-full border py-0.5 pr-1 pl-2.5">
      <button type="button" onClick={() => openRecord(linked.type, linked.id)} className="truncate hover:underline">
        <b className="font-medium">{field}</b> of {recordName(linked.type, label?.label ?? linked.id)}
      </button>
      <button type="button" onClick={onRemove} aria-label="Remove this filter" className="hover:bg-primary/15 rounded-full px-1 leading-none">
        ×
      </button>
    </span>
  );
};
