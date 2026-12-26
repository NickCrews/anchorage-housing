import { Popover, PopoverContent, PopoverTrigger } from '@sqlrooms/ui';
import { SearchCheck } from 'lucide-react';
import { useEffect, useRef, useState, type FC, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { mediumDate } from '../format';
import { RecordBadge } from './Badge';
import { EvidenceText } from './Evidence';
import type { OpenRecord } from './route';
import { sqlString, useQuery, type Row } from './sql';
import { isPersonOrOrg, type LinkTarget } from './types';

/**
 * The types of record between two that no source links directly, nearest route
 * first. `[]` is a direct link. Each pair is listed once, and read backwards
 * for the other direction.
 */
const ROUTES: Partial<Record<`${LinkTarget}-${LinkTarget}`, LinkTarget[][]>> = {
  'listing-registration': [[], ['dwelling'], ['dwelling', 'parcel', 'dwelling'], ['dwelling', 'parcel']],
  'listing-dwelling': [[], ['dwelling', 'parcel']],
  'listing-parcel': [['dwelling'], ['registration']],
  'listing-listing': [['dwelling'], ['dwelling', 'parcel', 'dwelling']],
  'listing-host': [[]],
  'listing-person_or_org': [[], ['dwelling', 'parcel'], ['host']],
  'registration-dwelling': [[], ['dwelling', 'parcel'], ['parcel']],
  'registration-parcel': [[], ['dwelling']],
  'registration-registration': [['dwelling'], ['dwelling', 'parcel', 'dwelling'], ['dwelling', 'parcel'], ['parcel', 'dwelling'], ['parcel']],
  'registration-person_or_org': [[]],
  'dwelling-dwelling': [['parcel']],
  'dwelling-parcel': [[]],
  'dwelling-host': [['listing']],
  'dwelling-person_or_org': [['parcel'], ['listing'], ['listing', 'host']],
  'parcel-person_or_org': [[]],
  'parcel-filing': [[]],
  'host-person_or_org': [[]],
  'person_or_org-person_or_org': [[]],
  'person_or_org-filing': [[]],
  'person_or_org-voter': [[]],
};
const routesBetween = (from: LinkTarget, to: LinkTarget): LinkTarget[][] =>
  ROUTES[`${from}-${to}`] ?? ROUTES[`${to}-${from}`]?.map((route) => [...route].reverse()) ?? [];

const linkedAs = (type: LinkTarget): LinkTarget => (isPersonOrOrg(type) ? 'person_or_org' : type);

/** Two people or companies can be linked more than once, as a member and a manager. */
const DIRECT_LINKS = 3;
const COLUMNS = ['a_type', 'a_id', 'b_type', 'b_id', 'basis', 'detail', 'note', 'decided_by', 'decided_on'] as const;
type Link = Record<(typeof COLUMNS)[number], unknown>;

/** One row per way the two records are linked, with the columns of each link in turn. */
function linksSql(from: OpenRecord, to: OpenRecord): string {
  // The links hold people and companies as one type.
  const [start, end] = [linkedAs(from.type), linkedAs(to.type)];
  const routes = routesBetween(start, end);
  const longest = Math.max(...routes.map((r) => r.length)) + 1;
  const ways = routes.map((between, route) => {
    const types = [start, ...between, end];
    const steps = types.slice(1).map((_, i) => i);
    const columns = Array.from({ length: longest }, (_, i) => COLUMNS.map((c) => `${steps.includes(i) ? `s${i}.${c}` : 'NULL'} AS ${c}_${i}`).join(', '));
    const joins = steps.map((i) => (i === 0 ? 'ends s0' : `JOIN ends s${i} ON s${i}.near_id = s${i - 1}.far_id`)).join(' ');
    const typed = steps.map((i) => `s${i}.near_type = '${types[i]}' AND s${i}.far_type = '${types[i + 1]}'`);
    const last = steps.length - 1;
    return `(SELECT ${route} AS route, ${steps.length} AS steps, ${columns.join(', ')} FROM ${joins}
      WHERE ${typed.join(' AND ')} AND s0.near_id = ${sqlString(from.id)} AND s${last}.far_id = ${sqlString(to.id)} LIMIT ${between.length === 0 ? DIRECT_LINKS : 1})`;
  });
  return `WITH ends AS (
      SELECT a_type AS near_type, a_id AS near_id, b_type AS far_type, b_id AS far_id, * FROM records_links
      UNION ALL SELECT b_type, b_id, a_type, a_id, * FROM records_links)
    ${ways.join(' UNION ALL ')} ORDER BY route`;
}

const linksOf = (row: Row): Link[] => Array.from({ length: Number(row.steps) }, (_, i) => Object.fromEntries(COLUMNS.map((c) => [c, row[`${c}_${i}`]])) as Link);

/** What the first person or company of a link is to the second. */
const RELATION: Record<string, string> = {
  member_of: 'is an owner of',
  trustee_of: 'is a trustee of',
  manages_for: 'is a manager of',
  agent_for: 'is a manager of',
  associated_with: 'may be connected to',
};

/** How many registrations a reason names before it counts the rest. */
const NAMED = 3;

const sentence = (note: string) => note && `${note[0]!.toUpperCase()}${note.slice(1)}${note.endsWith('.') ? '' : '.'}`;

/** What one link rests on, naming both of its records. `brief` leaves out why a name was taken for someone, which the card of that record says. */
const Because: FC<{ link: Link; brief: boolean }> = ({ link, brief }) => {
  const badge = (type: unknown, id: unknown) => <RecordBadge type={type as LinkTarget} id={String(id)} closed />;
  const [a, b] = [badge(link.a_type, link.a_id), badge(link.b_type, link.b_id)];
  const note = link.note == null ? '' : String(link.note);
  const detail = link.basis === 'name' ? {} : (JSON.parse(String(link.detail ?? '{}')) as Record<string, unknown>);
  /** 'Member' in 'Member in state entity 10035176'. */
  const title = /^(.*?) in state entity/.exec(note)?.[1];
  const says = (): ReactNode => {
    switch (link.basis) {
      case 'shows_number':
        return <>{a} shows the id of {b} on Airbnb.</>;
      case 'matched_registration':
        return <>{a} does not show the id of {b}, but seems to be the place it registers. {sentence(note)}</>;
      case 'names_host':
        return <>Airbnb names {b} as the host of {a}.</>;
      case 'names_cohost':
        return <>Airbnb names {b} as a co-host of {a}.</>;
      case 'cohost_name':
        if (brief) return <>{b} is a co-host of {a}.</>;
        return (
          <>
            Airbnb names &ldquo;{String(detail.name)}&rdquo; as a co-host of {a}, taken to be {b}. <EvidenceText note={note || 'The name is the same.'} />
          </>
        );
      case 'shown':
        return <>{a} shows the id of {badge('registration', detail.registration_id)}, which is for {b}.</>;
      case 'matched':
        return <>{a} was matched to {badge('registration', detail.registration_id)}, which it does not show and which is for {b}.</>;
      case 'alone':
        return <>{a} leads to no registration or address, so {b} stands for whatever it rents out.</>;
      case 'same_dwelling':
        return (
          <>
            {a} seems to rent more of {b} than {(detail.component_listing_ids as string[]).map((id) => <span key={id}>{badge('listing', id)} </span>)}does. They have the same host, and its calendar, registration or name fits.
          </>
        );
      case 'combo':
        return (
          <>
            {a} seems to rent {b} together with other dwellings. It has the same host as {(detail.component_listing_ids as string[]).map((id) => <span key={id}>{badge('listing', id)} </span>)}and more bedrooms, and its calendar, registration or name fits.
          </>
        );
      case 'address':
        if (detail.via === 'parcel') return <>The license of {a} names a parcel with one living unit, which is {b}.</>;
        if (detail.street) return <>{a} is registered at the address of {b}.</>;
        return <>{a} gives no address, so {b} stands for whatever it covers.</>;
      case 'one_unit':
        return <>The Muni records one living unit on the parcel {b}, which is the dwelling {a}.</>;
      case 'licensed_parcel': {
        const ids = (detail.registration_ids ?? []) as string[];
        const others = ids.length - NAMED;
        return (
          <>
            {ids.length === 1 ? 'The license of ' : 'The licenses of '}
            {ids.slice(0, NAMED).map((id) => <span key={id}>{badge('registration', id)} </span>)}
            {others > 0 && `and ${others} more `}
            {ids.length === 1 ? 'names ' : 'name '}
            {b}, and {ids.length === 1 ? 'it is' : 'they are'} for {a}.
          </>
        );
      }
      case 'addressed_parcel':
        return <>{badge('registration', (detail.registration_ids as string[])[0])} is registered at the address of {b}, and is for {a}.</>;
      case 'reviewed_parcel':
        return <>A reviewer recorded {a} as one of the dwellings on {b}. {sentence(note)}</>;
      case 'license':
        return <>The Muni&rsquo;s license for {a} names {b}.</>;
      case 'named_on':
        if (title) return <>{b} names {a} as {title}.</>;
        return <>{a} is a name on {b}. <EvidenceText note={note} /></>;
      case 'filing_name':
        return <>{a} has the same name as the company in {b}. Alaska does not let two companies file under one name.</>;
      case 'owner_name':
        return <>The owner name on {b} is the name of the company in {a}.</>;
      case 'name':
        if (brief) return link.b_type === 'host' ? <>{a} runs the host {b}.</> : <>{a} is an owner named on {b}.</>;
        return (
          <>
            {b} gives the name &ldquo;{String(link.detail)}&rdquo;, taken to be {a}. <EvidenceText note={note || 'The name is the same.'} />
          </>
        );
      case 'reviewed':
        return <>{a} was matched to {b}. {sentence(note)}</>;
      default:
        return (
          <>
            {a} {RELATION[String(link.basis)] ?? 'is linked to'} {b}. <EvidenceText note={note || 'No reason is recorded.'} />
          </>
        );
    }
  };
  return (
    <>
      {says()}
      {link.decided_by != null && !(brief && (link.basis === 'name' || link.basis === 'cohost_name')) && (
        <span className="text-muted-foreground">
          {' '}
          Matched by {link.decided_by === 'claude' ? 'Claude, an AI' : String(link.decided_by)}
          {typeof link.decided_on === 'number' && `, ${mediumDate(link.decided_on)}`}.
        </span>
      )}
    </>
  );
};

const Reasons: FC<{ from: OpenRecord; to: OpenRecord }> = ({ from, to }) => {
  const { rows, loading, error } = useQuery(linksSql(from, to));
  if (error) return <p className="text-destructive">{error}</p>;
  if (rows.length === 0) return <p className="text-muted-foreground">{loading ? 'Looking it up…' : 'The data does not say why these are linked.'}</p>;
  // Someone can both own and host a place. Any other two records need only the nearest route.
  const everyRoute = isPersonOrOrg(from.type) || isPersonOrOrg(to.type);
  const ways = everyRoute ? rows : rows.filter((row) => row.route === rows[0]!.route);
  return ways.map((row, i) => (
    <ol key={i} className={`space-y-1.5 leading-6 ${i > 0 ? 'mt-2 border-t pt-2' : 'mt-1'} ${Number(row.steps) > 1 ? 'list-decimal pl-5' : ''}`}>
      {linksOf(row).map((link, step) => (
        <li key={step}>
          <Because link={link} brief={Number(row.steps) > 1} />
        </li>
      ))}
    </ol>
  ));
};

/** How long a pointer rests on the icon before it opens, and may be off it before it closes. */
const HOVER_MS = 150;

/**
 * A magnifying glass that says how a profile's record is known to be linked
 * to the one on a card, link by link. It opens under a pointer, and stays
 * open once pressed, so that a reader can get to the records it names.
 */
export const Proof: FC<{ from: OpenRecord; to: OpenRecord; /** What the card calls its record. */ name: string }> = ({ from, to, name }) => {
  const [open, setOpen] = useState<'no' | 'hovered' | 'pressed'>('no');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const hover = (over: boolean) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen((now) => (now === 'pressed' ? now : over ? 'hovered' : 'no')), HOVER_MS);
  };
  const hovering = {
    onPointerEnter: (e: PointerEvent) => e.pointerType === 'mouse' && hover(true),
    onPointerLeave: (e: PointerEvent) => e.pointerType === 'mouse' && hover(false),
  };
  const close = () => {
    clearTimeout(timer.current);
    setOpen('no');
  };
  return (
    // The card opens its record when pressed, and what is in here is on the card.
    <span onClick={(e) => e.stopPropagation()} className="flex">
      <Popover open={open !== 'no'} onOpenChange={(next) => !next && close()}>
        <PopoverTrigger
          type="button"
          aria-label={`How we know ${name} is linked`}
          onClick={(e) => {
            e.preventDefault();
            clearTimeout(timer.current);
            setOpen(open === 'pressed' ? 'no' : 'pressed');
          }}
          {...hovering}
          className="text-muted-foreground/70 hover:bg-muted hover:text-foreground -my-1 -mr-1.5 flex h-7 w-7 items-center justify-center rounded-full"
        >
          <SearchCheck className="h-4 w-4" aria-hidden />
        </PopoverTrigger>
        {/* The press that closes it opens nothing under it. */}
        {open === 'pressed' && createPortal(<div className="fixed inset-0 z-[65]" onClick={close} />, document.body)}
        <PopoverContent
          align="end"
          sideOffset={4}
          collisionPadding={8}
          aria-label="How we know"
          onOpenAutoFocus={(e) => open === 'hovered' && e.preventDefault()}
          onCloseAutoFocus={(e) => open === 'hovered' && e.preventDefault()}
          onClick={(e) => (e.target as Element).closest('button') && close()}
          {...hovering}
          className="z-[70] max-h-[min(24rem,var(--radix-popover-content-available-height))] w-[26rem] max-w-[calc(100vw-1rem)] overflow-y-auto p-3 text-xs"
        >
          <b className="block font-semibold">How we know</b>
          <Reasons from={from} to={to} />
        </PopoverContent>
      </Popover>
    </span>
  );
};
