import { SearchCheck } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import { InfoTip } from '../components/InfoTip';
import { mediumDate } from '../format';
import { RecordBadge } from './Badge';
import { EvidenceText } from './Evidence';
import type { OpenRecord } from './route';
import { sqlString, useQuery, type Row } from './sql';
import type { RecordType } from './types';

/**
 * The types of record between two that no source links directly, nearest route
 * first. `[]` is a direct link. Each pair is listed once, and read backwards
 * for the other direction.
 */
const ROUTES: Partial<Record<`${RecordType}-${RecordType}`, RecordType[][]>> = {
  'listing-registration': [[], ['dwelling'], ['dwelling', 'parcel', 'dwelling'], ['dwelling', 'parcel']],
  'listing-dwelling': [[], ['dwelling', 'parcel']],
  'listing-parcel': [['dwelling'], ['registration']],
  'listing-listing': [['dwelling'], ['dwelling', 'parcel', 'dwelling']],
  'listing-host': [[]],
  'listing-entity': [['dwelling', 'parcel'], ['host']],
  'registration-dwelling': [[], ['dwelling', 'parcel'], ['parcel']],
  'registration-parcel': [[], ['dwelling']],
  'registration-registration': [['dwelling'], ['dwelling', 'parcel', 'dwelling'], ['dwelling', 'parcel'], ['parcel', 'dwelling'], ['parcel']],
  'registration-entity': [[]],
  'dwelling-dwelling': [['parcel']],
  'dwelling-parcel': [[]],
  'dwelling-host': [['listing']],
  'dwelling-entity': [['parcel'], ['listing', 'host']],
  'parcel-entity': [[]],
  'parcel-filing': [[]],
  'host-entity': [[]],
  'entity-entity': [[]],
  'entity-filing': [[]],
};
const routesBetween = (from: RecordType, to: RecordType): RecordType[][] =>
  ROUTES[`${from}-${to}`] ?? ROUTES[`${to}-${from}`]?.map((route) => [...route].reverse()) ?? [];

/** Two people or companies can be linked more than once, as a member and a manager. */
const DIRECT_LINKS = 3;
const COLUMNS = ['a_type', 'a_id', 'b_type', 'b_id', 'basis', 'detail', 'note', 'decided_by', 'decided_on'] as const;
type Link = Record<(typeof COLUMNS)[number], unknown>;

/** One row per way the two records are linked, with the columns of each link in turn. */
function linksSql(from: OpenRecord, to: OpenRecord): string {
  const routes = routesBetween(from.type, to.type);
  const longest = Math.max(...routes.map((r) => r.length)) + 1;
  const ways = routes.map((between, route) => {
    const types = [from.type, ...between, to.type];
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

const sentence = (note: string) => note && `${note[0]!.toUpperCase()}${note.slice(1)}${note.endsWith('.') ? '' : '.'}`;

/** What one link rests on, naming both of its records. */
const Because: FC<{ link: Link }> = ({ link }) => {
  const badge = (type: unknown, id: unknown) => <RecordBadge type={type as RecordType} id={String(id)} closed />;
  const [a, b] = [badge(link.a_type, link.a_id), badge(link.b_type, link.b_id)];
  const note = link.note == null ? '' : String(link.note);
  const detail = link.basis === 'name' ? {} : (JSON.parse(String(link.detail ?? '{}')) as Record<string, unknown>);
  const says = (): ReactNode => {
    switch (link.basis) {
      case 'shows_number':
        return <>{a} shows the number of {b} on Airbnb.</>;
      case 'names_host':
        return <>Airbnb names {b} as the host of {a}.</>;
      case 'printed_id@1':
        return <>{a} shows the number of {badge('registration', detail.registration_id)}, which is for {b}.</>;
      case 'unlinked@1':
        return <>{a} leads to no registration or address, so {b} stands for whatever it rents out.</>;
      case 'combo@1':
        return (
          <>
            {a} seems to rent {b} together with other dwellings. It has the same host as {(detail.component_listing_ids as string[]).map((id) => <span key={id}>{badge('listing', id)} </span>)}and more bedrooms, and its calendar, registration or name fits.
          </>
        );
      case 'address@1':
        if (detail.via === 'parcel') return <>The license of {a} names a parcel with one living unit, which is {b}.</>;
        if (detail.street) return <>{a} is registered at the address of {b}.</>;
        return <>{a} gives no address, so {b} stands for whatever it covers.</>;
      case 'one_unit':
        return <>The Muni records one living unit on the parcel {b}, which is the dwelling {a}.</>;
      case 'licensed_parcel':
        return <>The license of a registration at {a} names {b}.</>;
      case 'corrected_parcel':
        return <>A reviewer corrected the parcel of {a} to {b}.</>;
      case 'reviewed_parcel':
        return <>A reviewer recorded {a} as one of the dwellings on {b}. {sentence(note)}</>;
      case 'license':
        return <>The Muni&rsquo;s license for {a} names {b}.</>;
      case 'named_on':
        return <>{a} is a name on {b}. <EvidenceText note={note} /></>;
      case 'filing_name':
        return <>{a} has the same name as the company in {b}. Alaska does not let two companies file under one name.</>;
      case 'owner_name':
        return <>The owner name on {b} is the name of the company in {a}.</>;
      case 'name':
        return (
          <>
            {b} gives the name &ldquo;{String(link.detail)}&rdquo;, taken to be {a}. <EvidenceText note={note || 'The name is the same.'} />
          </>
        );
      case 'decision':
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
      {link.decided_by != null && (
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
  const everyRoute = from.type === 'entity' || to.type === 'entity';
  const ways = everyRoute ? rows : rows.filter((row) => row.route === rows[0]!.route);
  return ways.map((row, i) => (
    <ol key={i} className={`space-y-1.5 leading-6 ${i > 0 ? 'mt-2 border-t pt-2' : 'mt-1'}`}>
      {linksOf(row).map((link, step) => (
        <li key={step}>
          <Because link={link} />
        </li>
      ))}
    </ol>
  ));
};

/** A magnifying glass that says how a profile's record is known to be linked to the one on a card, link by link. */
export const Proof: FC<{ from: OpenRecord; to: OpenRecord }> = ({ from, to }) => (
  <InfoTip label="How we know" name="How we know this is linked" icon={SearchCheck}>
    <Reasons from={from} to={to} />
  </InfoTip>
);
