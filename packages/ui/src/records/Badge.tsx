import { BadgeCheck, BedDouble, Building2, FileText, House, KeyRound, Landmark, LandPlot, UserRound, Vote, type LucideIcon } from 'lucide-react';
import { Fragment, type FC, type ReactNode } from 'react';

import { int, mediumDate, money } from '../format';
import { nameKind } from '@anchorage-housing/booking-model/nameKind';
import { css, softColor, TYPE_COLOR, valueColor } from '../workspace/palette';
import { titleCaseAddress } from './address';
import { evidenceText } from './notes';
import { useLabel } from './labels';
import { openRecord } from './route';
import { isPersonOrOrg, singularOf, type Column, type LinkTarget } from './types';
import { Why } from './Why';

const TYPE_ICON: Record<LinkTarget, LucideIcon> = {
  dwelling: House,
  listing: BedDouble,
  registration: BadgeCheck,
  parcel: LandPlot,
  host: KeyRound,
  person_or_org: UserRound,
  person: UserRound,
  company: Building2,
  voter: Vote,
  filing: FileText,
};
/** A person or organization's icon says what kind it is. */
const KIND_ICON: Record<string, LucideIcon> = { company: Building2, trust: Landmark };

/** A record type's icon in its color. */
export const TypeIcon: FC<{ type: LinkTarget; kind?: string | null; className?: string }> = ({ type, kind, className = 'h-3.5 w-3.5' }) => {
  const Icon = (kind && KIND_ICON[kind]) || TYPE_ICON[type];
  return <Icon className={`shrink-0 ${className}`} style={{ color: css(TYPE_COLOR[type]) }} aria-hidden />;
};

/** The types labeled by their address, which the sources write in capitals. */
const ADDRESSED: ReadonlySet<LinkTarget> = new Set(['dwelling', 'parcel', 'registration']);
export const recordName = (type: LinkTarget, label: string) => (ADDRESSED.has(type) ? titleCaseAddress(label) : label);

/** How many levels of people and companies a badge opens up: in a profile, and in a table's cell of one line. A host, filing or voter record around them is not a level. */
const DEPTH = { profile: 3, cell: 2 };
/** How many of those behind a company a badge names before it counts the rest. */
const NAMED = 4;

const FRAME = 'inline-flex min-w-0 items-center gap-1 rounded border px-1.5 text-xs leading-5';
/** Darker than the site's muted text, which is too faint on a badge's tint. */
const FAINT = 'shrink-0 text-slate-600';
/** A badge that holds others: on one line in a cell, wrapped in a profile. */
const holder = (inCell: boolean) => (inCell ? 'shrink-0 py-px' : 'max-w-full flex-wrap py-0.5');
/** The name of a badge that holds others. A cell cuts it short, so that who is behind it stays in sight. */
const holderName = (inCell: boolean) => `truncate ${inCell ? 'max-w-32' : 'max-w-64'}`;
const outline = ([r, g, b]: readonly number[]) => `rgb(${r} ${g} ${b} / 0.4)`;
const tint = ([r, g, b]: readonly number[]) => `rgb(${r} ${g} ${b} / 0.07)`;
const capitalized = (word: string) => word.slice(0, 1).toUpperCase() + word.slice(1);

/** Who the State's filing names behind a company, for a badge to hold. */
interface Official {
  name: string;
  /** 'Member, Manager of Primal Luna, LLC' */
  role: string;
  kind: string | null;
}

/** The officials of a row's owner, from its `owner_officials` lists. */
export const officialsOf = (row: Record<string, unknown>): Official[] => {
  const [roles, kinds] = [asList(row.owner_official_roles), asList(row.owner_official_kinds)];
  return asList(row.owner_officials).map((name, i) => ({ name, role: roles[i] ?? '', kind: kinds[i] || nameKind(name) }));
};

/**
 * A linked record: its type's icon, its name and a short fact about it.
 * Opens its dialog. An inactive record is dimmed. A company or trust holds
 * the badges of the people behind it, and a host, State filing or voter
 * record holds the person or company it stands for.
 */
export const RecordBadge: FC<{
  type: LinkTarget;
  id: string;
  /** Its text, when the row already has it. */
  label?: string;
  /** What its link rests on. */
  note?: string;
  /** The records whose badges hold this one, outermost first. */
  within?: readonly string[];
  /** How many of `within` are people or companies. */
  level?: number;
  /** Whom the State's filing names, shown inside when no reviewer has recorded who is behind the company. */
  officials?: readonly Official[];
  /** Leaves out who is behind it. */
  closed?: boolean;
  inCell?: boolean;
}> = ({ type, id, label, note, within = [], level = 0, officials = [], closed = false, inCell = false }) => {
  const found = useLabel(type, id);
  const missing = found === null;
  // A registration is known by its number, and the rest by a name, which is on its way until `found`.
  const text = recordName(type, label ?? found?.badge ?? (type === 'registration' ? id : missing ? `${singularOf(type)} ${id}` : '…'));
  const inactive = found ? !found.active : false;
  const title = [
    capitalized(found?.kind ?? singularOf(type)),
    found && recordName(type, found.label),
    note && `How we know: ${evidenceText(note)}`,
    inactive && 'Not active now',
    missing && 'Not in the database',
  ].filter(Boolean).join('\n');
  // Two companies can each be a member of the other.
  const behind = closed ? [] : (found?.members ?? []).flatMap((m, i) => (m === id || within.includes(m) ? [] : [{ id: m, role: found?.member_roles[i], note: found?.member_notes[i] }]));
  const nextLevel = isPersonOrOrg(type) ? level + 1 : level;
  const members = nextLevel < DEPTH[inCell ? 'cell' : 'profile'] ? behind : [];
  const holds = members.length > 0 || officials.length > 0;
  const colors = { background: within.length > 0 ? 'white' : tint(TYPE_COLOR[type]), borderColor: outline(TYPE_COLOR[type]) };
  const button = (
    <button
      type="button"
      // The table's column holds the outermost record, so that is what its cell menu filters by.
      data-value={within[0] ?? id}
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        openRecord(type, id);
      }}
      style={holds ? undefined : colors}
      className={`${holds ? 'inline-flex min-w-0 items-center gap-1 py-0.5' : `${FRAME} max-w-full shrink-0 py-px`} hover:brightness-95 ${missing ? 'line-through opacity-60' : inactive ? 'opacity-60' : ''}`}
    >
      <TypeIcon type={type} kind={found?.kind} />
      <span className={holds ? holderName(inCell) : 'max-w-64 truncate'}>{text}</span>
      {found?.detail && <span className={FAINT}>{found.detail}</span>}
      {!holds && behind.length > 0 && <span className={FAINT}>+{int(behind.length)} behind it</span>}
    </button>
  );
  if (!holds) return button;
  return (
    <span style={colors} className={`${FRAME} ${holder(inCell)}`}>
      {button}
      {members.length > 0 ? (
        <Behind count={members.length} inCell={inCell}>
          {members.slice(0, NAMED).map((m, i) => (
            <Fragment key={m.id}>
              <RoleWord role={m.role} after={members[i - 1]?.role} />
              <RecordBadge type="person_or_org" id={m.id} note={m.note} within={[...within, id]} level={nextLevel} inCell={inCell} />
            </Fragment>
          ))}
        </Behind>
      ) : (
        <Officials of={officials} inCell={inCell} />
      )}
    </span>
  );
};

const ROLE_WORD: Record<string, string> = { owner: 'owned by', trustee: 'trustee', manager: 'manager', officer: 'officer' };

/** What the badges after it are to the company, said once for a run of the same role. */
const RoleWord: FC<{ role: string | undefined; after: string | undefined }> = ({ role, after }) =>
  role && role !== after ? <span className={FAINT}>{ROLE_WORD[role]}</span> : null;

/** The badges of who is behind a company, and how many are left out: said first in a cell, whose end is cut off. */
const Behind: FC<{ count: number; inCell: boolean; children: ReactNode }> = ({ count, inCell, children }) => {
  const more = count > NAMED;
  return (
    <>
      {more && inCell && <span className={FAINT}>{int(count)}:</span>}
      {children}
      {more && !inCell && <span className={FAINT}>+{int(count - NAMED)} more</span>}
    </>
  );
};

/** Whom a company's filing names, who are not records to open. */
const Officials: FC<{ of: readonly Official[]; inCell: boolean }> = ({ of, inCell }) => (
  <Behind count={of.length} inCell={inCell}>
    {of.slice(0, NAMED).map(({ name, role, kind }, i) => (
      <Fragment key={name}>
      <RoleWord role={roleOf(role)} after={i > 0 ? roleOf(of[i - 1]!.role) : undefined} />
      <span title={`${name}\n${role}, in the company's filing with the State`} className="inline-flex min-w-0 shrink-0 items-center gap-1 rounded border border-dashed border-slate-400 bg-white px-1.5 text-slate-600">
        <NameIcon kind={kind} />
        <span className="max-w-64 truncate">{name}</span>
      </span>
      </Fragment>
    ))}
  </Behind>
);

/** The titles of those who own part of a company. */
const HAS_SHARE = /\b(Member|Shareholder|Partner|Owner)\b/;
/** What titles such as 'Manager, Member of Primal Luna, LLC' make someone. */
const roleOf = (titles: string) => (HAS_SHARE.test(titles.split(' of ')[0]!) ? 'owner' : titles.startsWith('Manager') ? 'manager' : 'officer');

const NAME_ICON: Record<string, LucideIcon> = { ...KIND_ICON, person: UserRound };
/** The icon of a name that is not matched; none when the name does not say what it is. */
const NameIcon: FC<{ kind: string | null }> = ({ kind }) => {
  const Icon = kind && NAME_ICON[kind];
  return Icon ? <Icon className="h-3 w-3 shrink-0 text-slate-500" aria-hidden /> : null;
};

/** An owner or registrant not matched to a record: the name as the source spells it, holding whom its filing names. */
export const UnlinkedBadge: FC<{ name: string; officials: readonly Official[]; inCell?: boolean }> = ({ name, officials, inCell = false }) => (
  <span className={`${FRAME} ${holder(inCell)} border-dashed border-slate-400`}>
    <NameIcon kind={officials.length > 0 ? 'company' : nameKind(name)} />
    <span title={`${name}\nNot matched to a person, company or trust yet`} className={officials.length > 0 ? holderName(inCell) : 'max-w-64 truncate'}>
      {name}
    </span>
    {officials.length > 0 && <Officials of={officials} inCell={inCell} />}
  </span>
);

/** One of a category's values, in the color charts and maps give it. */
export const Tag: FC<{ column: Column; value: string }> = ({ column, value }) => (
  <span data-value={value} className="inline-block max-w-full shrink-0 truncate rounded-full px-2 py-px text-xs leading-5 text-slate-900" style={{ background: css(softColor(valueColor(column, value))) }}>
    {column.kind === 'bool' ? (value === 'true' ? 'Yes' : 'No') : (column.names?.[value] ?? value)}
  </span>
);

/** Whom the source's name for a field includes besides the records linked to it. */
export const othersOf = (column: Column, row: Record<string, unknown> | undefined): string[] => asList(row?.[column.unlinked?.others ?? '']);

const asList = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : value == null ? [] : [String(value)]);

/**
 * A value as the column's kind shows it. With its `row`, a value that is
 * missing or zero says why, unless the source gives a name to show instead; in a profile, where few are shown, the keyboard
 * reaches that too.
 */
export function renderValue(column: Column, value: unknown, row?: Record<string, unknown>, inProfile = false): ReactNode {
  if (value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) {
    const name = column.unlinked && row?.[column.unlinked.name];
    if (row && name) return <UnlinkedBadge name={String(name)} officials={column.unlinked?.officials ? officialsOf(row) : []} inCell={!inProfile} />;
    const dash = <span className={column.none ? undefined : 'text-muted-foreground/60'}>{column.none ?? '—'}</span>;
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
        <span className="tabular-nums">{column.kind === 'money' ? money(0) : `0${column.suffix ?? ''}`}</span>
      </Why>
    );
  }
  switch (column.kind) {
    case 'link':
      return <RecordBadge type={column.to} id={String(value)} label={column.labelKey ? String(row?.[column.labelKey] ?? value) : undefined} closed={column.closed} inCell={!inProfile} />;
    case 'links': {
      const ids = asList(value);
      // With several owners, the filing does not say whose company it is.
      const others = othersOf(column, row);
      const officials = row && ids.length + others.length === 1 && column.unlinked?.officials ? officialsOf(row) : [];
      const notes = asList(row?.[column.notes ?? '']);
      return [
        ...ids.map((id, i) => (
          <RecordBadge key={`${i}:${id}`} type={column.to} id={id} note={notes[i]} officials={officials} closed={column.closed} inCell={!inProfile} />
        )),
        ...others.map((name, i) => <UnlinkedBadge key={`other${i}:${name}`} name={name} officials={[]} inCell={!inProfile} />),
      ];
    }
    case 'tag':
    case 'bool':
      return <Tag column={column} value={String(value)} />;
    case 'tags':
      return asList(value).map((v, i) => <Tag key={`${i}:${v}`} column={column} value={v} />);
    case 'int':
      return <span className="tabular-nums">
          {int(Number(value))}
          {column.suffix}
        </span>;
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
