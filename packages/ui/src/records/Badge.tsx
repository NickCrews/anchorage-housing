import type { FC, ReactNode } from 'react';

import { int, isoDate, money } from '../format';
import { useLabel } from './labels';
import { openRecord } from './route';
import type { Column, RecordType } from './types';

/** One color per record type, dark text on a light fill with a darker border. */
export const TYPE_STYLE: Record<RecordType, { badge: string; letter: string }> = {
  dwelling: { badge: 'bg-indigo-50 text-indigo-900 border-indigo-300 hover:bg-indigo-100', letter: 'D' },
  listing: { badge: 'bg-rose-50 text-rose-900 border-rose-300 hover:bg-rose-100', letter: 'L' },
  registration: { badge: 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100', letter: 'R' },
  parcel: { badge: 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100', letter: 'P' },
  host: { badge: 'bg-sky-50 text-sky-900 border-sky-300 hover:bg-sky-100', letter: 'H' },
  entity: { badge: 'bg-violet-50 text-violet-900 border-violet-300 hover:bg-violet-100', letter: 'E' },
};

/** A linked record: its type letter and label. Opens its dialog. */
export const RecordBadge: FC<{ type: RecordType; id: string; label?: string }> = ({ type, id, label }) => {
  const looked = useLabel(type, label === undefined ? id : null);
  const text = label ?? (looked === undefined ? id : (looked ?? id));
  const style = TYPE_STYLE[type];
  return (
    <button
      type="button"
      title={`${type} ${id}${looked === null && label === undefined ? ' (not in the database)' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        openRecord(type, id);
      }}
      className={`inline-flex max-w-[16rem] shrink-0 items-center gap-1 rounded border px-1.5 py-px text-xs leading-5 ${style.badge} ${looked === null && label === undefined ? 'opacity-60 line-through' : ''}`}
    >
      <span className="font-semibold opacity-70">{style.letter}</span>
      <span className="truncate">{text}</span>
    </button>
  );
};

const TAG_COLORS = [
  'bg-blue-100 text-blue-900',
  'bg-green-100 text-green-900',
  'bg-orange-100 text-orange-900',
  'bg-purple-100 text-purple-900',
  'bg-teal-100 text-teal-900',
  'bg-pink-100 text-pink-900',
  'bg-yellow-100 text-yellow-900',
  'bg-slate-200 text-slate-900',
];

/** Fixed colors for the values that recur; any other value hashes to one. */
const KNOWN_TAGS: Record<string, string> = {
  listed_whole: 'bg-red-100 text-red-900',
  listed_rooms: 'bg-orange-100 text-orange-900',
  registered: 'bg-yellow-100 text-yellow-900',
  none: 'bg-slate-100 text-slate-700',
};

function tagColor(value: string): string {
  if (KNOWN_TAGS[value]) return KNOWN_TAGS[value]!;
  let h = 0;
  for (const ch of value) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return TAG_COLORS[Math.abs(h) % TAG_COLORS.length]!;
}

export const Tag: FC<{ value: string }> = ({ value }) => (
  <span className={`inline-block shrink-0 rounded px-1.5 py-px text-xs leading-5 ${tagColor(value)}`}>{value}</span>
);

const asList = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : value == null ? [] : [String(value)]);

/** A cell's value as the column's kind shows it. */
export function renderValue(column: Column, value: unknown): ReactNode {
  if (value === null || value === undefined || (Array.isArray(value) && value.length === 0)) {
    return <span className="text-muted-foreground/50">—</span>;
  }
  switch (column.kind) {
    case 'link':
      return <RecordBadge type={column.to} id={String(value)} />;
    case 'links':
      return asList(value).map((id, i) => <RecordBadge key={`${i}:${id}`} type={column.to} id={id} />);
    case 'tag':
      return <Tag value={String(value)} />;
    case 'tags':
      return asList(value).map((v, i) => <Tag key={`${i}:${v}`} value={v} />);
    case 'bool':
      return value ? <span className="font-medium">Yes</span> : <span className="text-muted-foreground">No</span>;
    case 'int':
      return <span className="tabular-nums">{int(Number(value))}</span>;
    case 'money':
      return <span className="tabular-nums">{money(Number(value))}</span>;
    case 'date':
      return <span className="tabular-nums">{typeof value === 'number' ? isoDate(value) : String(value)}</span>;
    case 'url':
      return (
        <a href={String(value)} target="_blank" rel="noreferrer" className="text-primary underline" onClick={(e) => e.stopPropagation()}>
          open
        </a>
      );
    default:
      return Array.isArray(value) ? value.join(', ') : String(value);
  }
}
