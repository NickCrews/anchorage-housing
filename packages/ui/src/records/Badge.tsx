import { BadgeCheck, BedDouble, Building2, House, KeyRound, Landmark, LandPlot, UserRound, type LucideIcon } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import { int, mediumDate, money } from '../format';
import { css, softColor, TYPE_COLOR, valueColor } from '../workspace/palette';
import { titleCaseAddress } from './address';
import { useLabel } from './labels';
import { openRecord } from './route';
import { RECORDS, type Column, type RecordType } from './types';
import { Why } from './Why';

const TYPE_ICON: Record<RecordType, LucideIcon> = {
  dwelling: House,
  listing: BedDouble,
  registration: BadgeCheck,
  parcel: LandPlot,
  host: KeyRound,
  entity: UserRound,
};
/** An entity's icon says what kind it is. */
const KIND_ICON: Record<string, LucideIcon> = { company: Building2, trust: Landmark };

/** A record type's icon in its color. */
export const TypeIcon: FC<{ type: RecordType; kind?: string | null; className?: string }> = ({ type, kind, className = 'h-3.5 w-3.5' }) => {
  const Icon = (kind && KIND_ICON[kind]) || TYPE_ICON[type];
  return <Icon className={`shrink-0 ${className}`} style={{ color: css(TYPE_COLOR[type]) }} aria-hidden />;
};

/** The types labeled by their address, which the sources write in capitals. */
const ADDRESSED: ReadonlySet<RecordType> = new Set(['dwelling', 'parcel', 'registration']);
export const recordName = (type: RecordType, label: string) => (ADDRESSED.has(type) ? titleCaseAddress(label) : label);

/**
 * A linked record: its type's icon, its name and a short fact about it.
 * Opens its dialog. An inactive record is dimmed.
 */
export const RecordBadge: FC<{ type: RecordType; id: string; /** Its text, when the row already has it. */ label?: string }> = ({ type, id, label }) => {
  const found = useLabel(type, id);
  const [r, g, b] = TYPE_COLOR[type];
  const missing = found === null;
  const text = recordName(type, label ?? found?.badge ?? id);
  const inactive = found ? !found.active : false;
  const title = [RECORDS[type].singular, found && recordName(type, found.label), inactive && 'Not active now', missing && 'Not in the database'].filter(Boolean).join('\n');
  return (
    <button
      type="button"
      data-value={id}
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        openRecord(type, id);
      }}
      style={{ background: `rgb(${r} ${g} ${b} / 0.07)`, borderColor: `rgb(${r} ${g} ${b} / 0.4)` }}
      className={`inline-flex max-w-[min(18rem,100%)] shrink-0 items-center gap-1 rounded border px-1.5 py-px text-xs leading-5 hover:brightness-95 ${missing ? 'line-through opacity-60' : inactive ? 'opacity-60' : ''}`}
    >
      <TypeIcon type={type} kind={found?.kind} />
      <span className="truncate">{text}</span>
      {found?.detail && <span className="text-muted-foreground shrink-0">{found.detail}</span>}
    </button>
  );
};

/** One of a category's values, in the color charts and maps give it. */
export const Tag: FC<{ column: Column; value: string }> = ({ column, value }) => (
  <span data-value={value} className="inline-block max-w-full shrink-0 truncate rounded-full px-2 py-px text-xs leading-5 text-slate-900" style={{ background: css(softColor(valueColor(column, value))) }}>
    {column.kind === 'bool' ? (value === 'true' ? 'Yes' : 'No') : (column.names?.[value] ?? value)}
  </span>
);

const asList = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : value == null ? [] : [String(value)]);

/**
 * A value as the column's kind shows it. With its `row`, a value that is
 * missing or zero says why; in a profile, where few are shown, the keyboard
 * reaches that too.
 */
export function renderValue(column: Column, value: unknown, row?: Record<string, unknown>, inProfile = false): ReactNode {
  if (value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) {
    const dash = <span className="text-muted-foreground/60">—</span>;
    return row ? (
      <Why column={column} reason={column.empty ?? 'The source gives no value.'} row={row} focusable={inProfile}>
        {dash}
      </Why>
    ) : (
      dash
    );
  }
  if (column.zero && row && Number(value) === 0) {
    return (
      <Why column={column} reason={column.zero} row={row} focusable={inProfile}>
        <span className="tabular-nums">{column.kind === 'money' ? money(0) : '0'}</span>
      </Why>
    );
  }
  switch (column.kind) {
    case 'link':
      return <RecordBadge type={column.to} id={String(value)} label={column.labelKey ? String(row?.[column.labelKey] ?? value) : undefined} />;
    case 'links':
      return asList(value).map((id, i) => <RecordBadge key={`${i}:${id}`} type={column.to} id={id} />);
    case 'tag':
    case 'bool':
      return <Tag column={column} value={String(value)} />;
    case 'tags':
      return asList(value).map((v, i) => <Tag key={`${i}:${v}`} column={column} value={v} />);
    case 'int':
      return <span className="tabular-nums">{int(Number(value))}</span>;
    case 'year':
      return <span className="tabular-nums">{String(value)}</span>;
    case 'money':
      return <span className="tabular-nums">{money(Number(value))}</span>;
    case 'date':
      return <span className="tabular-nums">{typeof value === 'number' ? mediumDate(value) : String(value)}</span>;
    case 'url':
      return (
        <a href={String(value)} target="_blank" rel="noreferrer" className="text-primary underline" onClick={(e) => e.stopPropagation()}>
          Open
        </a>
      );
    case 'text': {
      const text = Array.isArray(value) ? value.join(', ') : String(value);
      return <span className="min-w-0 truncate [dd_&]:whitespace-normal">{column.address ? titleCaseAddress(text) : text}</span>;
    }
  }
}
