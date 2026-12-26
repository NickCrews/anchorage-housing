import { Link } from '@tanstack/react-router';
import { useEffect, useState, type FC, type ReactNode } from 'react';
import { Loading } from '../components/Loading';
import { useRoomStore } from '../store';
import { ensureLinkage } from './prepare';
import { int, isoDate, pct1 } from '../format';
import { useRows } from '../lib/query';
import { Select } from '../story/ui';

/**
 * The admin page for who the names in the sources are, at `/linkage` and in no menu. It reads
 * the name views of the attached database (schema `str`) to show how much
 * of each source is linked to a person or organization, what the review
 * backlog holds, and the links most likely to be wrong. Links are made with
 * `pnpm names`; the page prints the command for each proposal.
 */
export const Linkage: FC = () => (
  <PreparedGate>
    <Dashboard />
  </PreparedGate>
);

const PreparedGate: FC<{ children: ReactNode }> = ({ children }) => {
  const load = useRoomStore((s) => s.dataInit.load);
  const getConnector = useRoomStore((s) => s.db.getConnector);
  const [state, setState] = useState<{ ready: boolean; error: string | null }>({
    ready: false,
    error: null,
  });
  useEffect(() => {
    load().then(getConnector).then(ensureLinkage).then(
      () => setState({ ready: true, error: null }),
      (err: unknown) =>
        setState({
          ready: false,
          error: err instanceof Error ? err.message : String(err),
        }),
    );
  }, [load, getConnector]);
  if (state.error) return <pre className="text-destructive p-6 text-xs whitespace-pre-wrap">{state.error}</pre>;
  if (!state.ready) return <Loading message="Linking the names" />;
  return <>{children}</>;
};

const Dashboard: FC = () => {
  const [council, setCouncil] = useState('Girdwood');
  const [linkedId, setLinkedId] = useState<string | null>(null);
  return (
    <main className="bg-background h-full overflow-y-auto">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 p-6 text-sm">
        <header className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">Linkage</h1>
            <p className="text-muted-foreground">
              Mentions of owners, registrants, licensees and hosts, and the people and organizations they are linked to. Decide with{' '}
              <code>pnpm names</code>; see <code>docs/tables.md</code> for the views. Every person, dwelling and source
              record is browsable in <Link className="text-primary underline" to="/explore/{-$type}" params={{ type: 'people' }}>the explorer</Link>.
            </p>
          </div>
          <CouncilSelect value={council} onChange={setCouncil} />
        </header>
        <LoadRuns />
        <SourceStats />
        <CouncilCoverage />
        <Lookup linkedId={linkedId} setLinkedId={setLinkedId} />
        <Proposals council={council} />
        <Conflicts setLinkedId={setLinkedId} />
        <WidestLinked council={council} setLinkedId={setLinkedId} />
        <SharedKeys setLinkedId={setLinkedId} />
        <UnmatchedFacts />
        <MailDropProposals />
        <ByReviewer />
      </div>
    </main>
  );
};

/** An id of a person or organization. */
const ID = /^(psn|org)(voter|state|manual)\S+$/;

const lit = (s: string) => `'${s.replaceAll("'", "''")}'`;
const shell = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

const ALL = '(all)';

const CouncilSelect: FC<{ value: string; onChange: (v: string) => void }> = ({ value, onChange }) => {
  const { rows } = useRows<{ council: string }>(`
    SELECT DISTINCT community_council AS council FROM name_mentions
    WHERE str_active AND community_council IS NOT NULL ORDER BY 1`);
  return (
    <Select
      label="Community council"
      value={value}
      options={[{ value: ALL, label: ALL }, ...rows.map((r) => ({ value: r.council, label: r.council }))]}
      onChange={onChange}
    />
  );
};

const councilWhere = (council: string, column = 'community_council') =>
  council === ALL ? 'true' : `${column} = ${lit(council)}`;

const Section: FC<{ title: string; note?: ReactNode; children: ReactNode }> = ({ title, note, children }) => (
  <section className="flex flex-col gap-2">
    <h2 className="text-base font-semibold">{title}</h2>
    {note && <p className="text-muted-foreground max-w-4xl">{note}</p>}
    {children}
  </section>
);

type Column<Row> = {
  key: string;
  label: string;
  render?: (row: Row) => ReactNode;
  numeric?: boolean;
};

function show(value: unknown): ReactNode {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return asArray(value).join(' · ');
  if (typeof value === 'boolean') return value ? 'yes' : '';
  if (typeof value === 'number') return int(value);
  return String(value);
}

function Table<Row extends Record<string, unknown>>({
  query,
  columns,
  empty = 'None.',
}: {
  query: string;
  columns: Column<Row>[];
  empty?: string;
}) {
  const { rows, isLoading, error } = useRows<Row>(query);
  if (error) return <pre className="text-destructive text-xs whitespace-pre-wrap">{error.message}</pre>;
  if (isLoading) return <Loading />;
  if (rows.length === 0) return <p className="text-muted-foreground">{empty}</p>;
  return (
    <div className="max-h-[32rem] overflow-auto rounded-md border">
      <table className="w-full border-collapse text-xs">
        <thead className="bg-muted sticky top-0">
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={'px-2 py-1 font-medium ' + (c.numeric ? 'text-right' : 'text-left')}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-t align-top">
              {columns.map((c) => (
                <td key={c.key} className={'px-2 py-1 ' + (c.numeric ? 'text-right tabular-nums' : '')}>
                  {c.render ? c.render(row) : show(row[c.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function asArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object' && 'toArray' in value)
    return [...(value as { toArray: () => unknown[] }).toArray()];
  return [];
}

function firstFew(value: unknown, n = 3): string {
  const items = asArray(value);
  return items.slice(0, n).join(' · ') + (items.length > n ? ` · +${items.length - n}` : '');
}

const IdLink: FC<{ id: unknown; setLinkedId: (id: string) => void }> = ({ id, setLinkedId }) =>
  typeof id === 'string' ? (
    <button className="text-primary font-mono hover:underline" onClick={() => setLinkedId(id)}>
      {id}
    </button>
  ) : null;

const IdLinks: FC<{ ids: unknown; setLinkedId: (id: string) => void }> = ({ ids, setLinkedId }) => (
  <span className="flex flex-wrap gap-2">
    {asArray(ids).map((id) => (
      <IdLink key={String(id)} id={id} setLinkedId={setLinkedId} />
    ))}
  </span>
);

const Command: FC<{ text: string }> = ({ text }) => (
  <button
    title="Copy"
    className="hover:bg-muted max-w-md truncate rounded px-1 text-left font-mono text-[11px]"
    onClick={() => void navigator.clipboard.writeText(text)}
  >
    {text}
  </button>
);

const LoadRuns: FC = () => (
  <Section title="Curated files" note="The last load of curated/names/ into the database.">
    <Table
      query={`SELECT loaded_at::VARCHAR AS loaded_at, git_commit, facts
              FROM curated_name_load_runs ORDER BY loaded_at DESC LIMIT 1`}
      columns={[
        { key: 'loaded_at', label: 'Loaded' },
        { key: 'git_commit', label: 'Commit' },
        { key: 'facts', label: 'Facts', numeric: true },
      ]}
      empty="curated/names/ has not been loaded into this database."
    />
  </Section>
);

type StatRow = {
  source: string;
  role: string;
  mentions: number;
  linked: number;
  conflict: number;
  ignored: number;
  unlinked: number;
  str_mentions: number;
  str_linked: number;
  str_unlinked: number;
};

const share = (part: number, whole: number) => (whole ? pct1(part / whole) : '');

const SourceStats: FC = () => (
  <Section
    title="By source"
    note="A mention is one appearance of a name in a source. STR mentions are those on a parcel, registration or host with an active STR."
  >
    <Table<StatRow>
      query={`SELECT * FROM name_link_stats ORDER BY source, role`}
      columns={[
        { key: 'source', label: 'Source' },
        { key: 'role', label: 'Role' },
        { key: 'mentions', label: 'Mentions', numeric: true },
        { key: 'linked', label: 'Linked', numeric: true },
        {
          key: 'linked_share',
          label: '%',
          numeric: true,
          render: (r) => share(r.linked, r.mentions),
        },
        { key: 'conflict', label: 'Conflict', numeric: true },
        { key: 'ignored', label: 'Ignored', numeric: true },
        { key: 'str_mentions', label: 'STR mentions', numeric: true },
        { key: 'str_linked', label: 'STR linked', numeric: true },
        {
          key: 'str_share',
          label: '%',
          numeric: true,
          render: (r) => share(r.str_linked, r.str_mentions),
        },
      ]}
    />
  </Section>
);

const CouncilCoverage: FC = () => (
  <Section
    title="STR mentions by community council"
    note="Share of each role's active-STR mentions that are linked or ignored."
  >
    <Table<Record<string, number | string>>
      query={`
        SELECT community_council,
          count(*) FILTER (role = 'owner') AS owners,
          count(*) FILTER (role = 'owner' AND status IN ('linked', 'ignored')) AS owners_done,
          count(*) FILTER (role = 'registrant') AS registrants,
          count(*) FILTER (role = 'registrant' AND status IN ('linked', 'ignored')) AS registrants_done,
          count(*) FILTER (role = 'host') AS hosts,
          count(*) FILTER (role = 'host' AND status IN ('linked', 'ignored')) AS hosts_done,
          count(*) FILTER (status = 'conflict') AS conflicts
        FROM name_mentions_resolved
        WHERE str_active
        GROUP BY ALL
        ORDER BY owners + registrants + hosts DESC`}
      columns={[
        { key: 'community_council', label: 'Council' },
        { key: 'owners', label: 'Owners', numeric: true },
        {
          key: 'o',
          label: 'linked',
          numeric: true,
          render: (r) => share(Number(r.owners_done), Number(r.owners)),
        },
        { key: 'registrants', label: 'Registrants', numeric: true },
        {
          key: 'r',
          label: 'linked',
          numeric: true,
          render: (r) => share(Number(r.registrants_done), Number(r.registrants)),
        },
        { key: 'hosts', label: 'Hosts', numeric: true },
        {
          key: 'h',
          label: 'linked',
          numeric: true,
          render: (r) => share(Number(r.hosts_done), Number(r.hosts)),
        },
        { key: 'conflicts', label: 'Conflicts', numeric: true },
      ]}
    />
  </Section>
);

type ProposalRow = {
  name_key: string;
  address_key: string;
  example_name: string;
  example_address: string;
  roles: string[];
  str_mentions: number;
  mentions: number;
  rule: string;
  linked_id: string | null;
  linked_name: string | null;
  shares_word: boolean | null;
  related_keys: string[] | null;
};

function decideCommand(r: ProposalRow): string {
  const address = r.address_key ? `--address-key ${shell(r.address_key)}` : '--any-address';
  const who = r.linked_id
    ? `--id ${r.linked_id}`
    : `--new-kind KIND --new-name ${shell(r.example_name ?? r.name_key)}`;
  return `pnpm names decide --name-key ${shell(r.name_key)} ${address} ${who} --by YOU`;
}

const Proposals: FC<{ council: string }> = ({ council }) => (
  <Section
    title="Review backlog"
    note={
      <>
        Unlinked evidence keys and who they might be, STR mentions first. <code>same_name</code> and{' '}
        <code>same_address</code> point at someone already linked to the same name or address;{' '}
        <code>owner_of_hosted</code> at the owner of a host&apos;s listings; <code>new</code> means nobody known fits. Click
        a command to copy it.
      </>
    }
  >
    <Table<ProposalRow>
      query={`
        SELECT * FROM name_link_proposals
        WHERE ${council === ALL ? 'true' : `list_contains(str_community_councils, ${lit(council)})`}
        ORDER BY priority DESC, name_key, address_key, rule
        LIMIT 200`}
      columns={[
        { key: 'example_name', label: 'Name' },
        { key: 'example_address', label: 'Address' },
        { key: 'roles', label: 'Roles' },
        { key: 'str_mentions', label: 'STR', numeric: true },
        { key: 'rule', label: 'Rule' },
        {
          key: 'linked_name',
          label: 'Might be',
          render: (r) => (r.linked_id ? `${r.linked_id} ${r.linked_name}` : ''),
        },
        { key: 'shares_word', label: 'Shares word' },
        { key: 'related_keys', label: 'Related keys', render: (r) => firstFew(r.related_keys) },
        {
          key: 'command',
          label: 'Command',
          render: (r) => <Command text={decideCommand(r)} />,
        },
      ]}
      empty="No unlinked keys with proposals here."
    />
  </Section>
);

const Conflicts: FC<{ setLinkedId: (id: string) => void }> = ({ setLinkedId }) => (
  <Section
    title="Conflicts"
    note="Evidence keys whose links at the same specificity disagree: is for more than one, or is beside includes. Settle each with an is_not for the wrong one, or with includes for each a name lists."
  >
    <Table<Record<string, unknown>>
      query={`
        SELECT name_key, address_key, any_value(name) AS example_name, any_value(address) AS example_address,
          count(*) AS mentions, any_value(conflict_ids) AS linked_ids
        FROM name_mentions_resolved WHERE status = 'conflict'
        GROUP BY name_key, address_key ORDER BY mentions DESC`}
      columns={[
        { key: 'example_name', label: 'Name' },
        { key: 'example_address', label: 'Address' },
        { key: 'mentions', label: 'Mentions', numeric: true },
        {
          key: 'linked_ids',
          label: 'Linked to',
          render: (r) => <IdLinks ids={r.linked_ids} setLinkedId={setLinkedId} />,
        },
      ]}
    />
  </Section>
);

const WidestLinked: FC<{
  council: string;
  setLinkedId: (id: string) => void;
}> = ({ council, setLinkedId }) => (
  <Section
    title="Widest"
    note="The people and organizations linked to the most distinct names and addresses. One that is really several shows unrelated example names or mailing places here."
  >
    <Table<Record<string, unknown>>
      query={`
        SELECT p.* FROM people_and_orgs p
        WHERE ${
          council === ALL
            ? 'true'
            : `p.linked_id IN (
          SELECT linked_id FROM name_links WHERE str_active AND ${councilWhere(council)})`
        }
        ORDER BY p.name_keys + p.address_keys DESC, p.mentions DESC
        LIMIT 50`}
      columns={[
        {
          key: 'linked_id',
          label: 'Id',
          render: (r) => <IdLink id={r.linked_id} setLinkedId={setLinkedId} />,
        },
        { key: 'kind', label: 'Kind' },
        { key: 'name', label: 'Name' },
        { key: 'name_keys', label: 'Names', numeric: true },
        { key: 'address_keys', label: 'Addresses', numeric: true },
        { key: 'mentions', label: 'Mentions', numeric: true },
        { key: 'example_names', label: 'Example names' },
        { key: 'mailing_places', label: 'Mailing places' },
      ]}
    />
  </Section>
);

const SharedKeys: FC<{ setLinkedId: (id: string) => void }> = ({ setLinkedId }) => (
  <Section
    title="Addresses shared by several"
    note="Non-mail-drop address keys whose mentions link to more than one owner group. Often a couple, or a person and their LLC, without a relation, or a mail drop not yet recorded."
  >
    <Table<Record<string, unknown>>
      query={`
        SELECT r.address_key, count(DISTINCT g.group_id) AS groups, list(DISTINCT r.linked_id ORDER BY r.linked_id) AS linked_ids,
          list(DISTINCT r.name ORDER BY r.name)[:6] AS example_names
        FROM name_links r
        JOIN owner_groups g USING (linked_id)
        WHERE r.address_key <> ''
          AND r.address_key NOT IN (SELECT address_key FROM curated_mail_drops)
        GROUP BY r.address_key HAVING count(DISTINCT g.group_id) > 1
        ORDER BY groups DESC, r.address_key LIMIT 100`}
      columns={[
        { key: 'address_key', label: 'Address key' },
        { key: 'groups', label: 'Groups', numeric: true },
        {
          key: 'linked_ids',
          label: 'Linked to',
          render: (r) => <IdLinks ids={r.linked_ids} setLinkedId={setLinkedId} />,
        },
        { key: 'example_names', label: 'Names' },
      ]}
    />
  </Section>
);

const UnmatchedFacts: FC = () => (
  <Section
    title="Links matching no mention"
    note="A source changed its spelling, or the key functions changed. These links do nothing until a mention has their evidence key again."
  >
    <Table<Record<string, unknown>>
      query={`SELECT * FROM name_facts_unmatched ORDER BY decided_on DESC, name_key LIMIT 200`}
      columns={[
        { key: 'decided_by', label: 'By' },
        { key: 'name_key', label: 'Name key' },
        { key: 'address_key', label: 'Address key' },
        { key: 'verdict', label: 'Verdict' },
        { key: 'linked_id', label: 'Id' },
        { key: 'example_name', label: 'Example' },
      ]}
    />
  </Section>
);

const MailDropProposals: FC = () => (
  <Section
    title="Possible mail drops"
    note="Addresses shared by many unrelated surnames: mailbox stores, offices, apartment buildings without unit numbers. Record one with pnpm names mail-drop so it stops joining names."
  >
    <Table<Record<string, unknown>>
      query={`SELECT * FROM mail_drop_proposals ORDER BY surnames DESC LIMIT 50`}
      columns={[
        { key: 'address_key', label: 'Address key' },
        { key: 'surnames', label: 'Surnames', numeric: true },
        { key: 'mentions', label: 'Mentions', numeric: true },
        { key: 'example_names', label: 'Example names' },
        {
          key: 'command',
          label: 'Command',
          render: (r) => (
            <Command text={`pnpm names mail-drop ${shell(String(r.address_key))} --by YOU --note ''`} />
          ),
        },
      ]}
    />
  </Section>
);

const ByReviewer: FC = () => (
  <Section title="Links by reviewer" note="Links in the files, by who made them and their verdict.">
    <Table<Record<string, unknown>>
      query={`
        SELECT decided_by, verdict, address_key = '' AS any_address, count(*) AS links,
          max(decided_on) AS last_decided
        FROM name_facts GROUP BY ALL ORDER BY links DESC`}
      columns={[
        { key: 'decided_by', label: 'By' },
        { key: 'verdict', label: 'Verdict' },
        { key: 'any_address', label: 'Any address' },
        { key: 'links', label: 'Links', numeric: true },
        {
          key: 'last_decided',
          label: 'Last',
          render: (r) => (r.last_decided ? isoDate(Number(r.last_decided)) : ''),
        },
      ]}
    />
  </Section>
);

const Lookup: FC<{
  linkedId: string | null;
  setLinkedId: (id: string | null) => void;
}> = ({ linkedId, setLinkedId }) => {
  const [search, setSearch] = useState('');
  const term = search.trim();
  return (
    <Section title="Look up" note="Search mentions by name or address, or open one by id.">
      <div className="flex gap-2">
        <input
          className="bg-background w-96 rounded-md border px-2 py-1"
          placeholder="Name, address, psnvoter123 or orgstate123"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && ID.test(term)) setLinkedId(term);
          }}
        />
        {linkedId && (
          <button className="text-muted-foreground hover:text-foreground" onClick={() => setLinkedId(null)}>
            close {linkedId}
          </button>
        )}
      </div>
      {term.length >= 3 && !ID.test(term) && (
        <Table<Record<string, unknown>>
          query={`
            SELECT source, role, name, address, name_key, address_key, status, linked_ids, str_active
            FROM name_mentions_resolved
            WHERE name ILIKE ${lit(`%${term}%`)} OR address ILIKE ${lit(`%${term}%`)}
            ORDER BY str_active DESC, name LIMIT 100`}
          columns={[
            { key: 'source', label: 'Source' },
            { key: 'role', label: 'Role' },
            { key: 'name', label: 'Name' },
            { key: 'address', label: 'Address' },
            { key: 'str_active', label: 'STR' },
            { key: 'status', label: 'Status' },
            {
              key: 'linked_ids',
              label: 'Linked to',
              render: (r) => <IdLinks ids={r.linked_ids} setLinkedId={setLinkedId} />,
            },
          ]}
        />
      )}
      {linkedId && <Detail linkedId={linkedId} setLinkedId={setLinkedId} />}
    </Section>
  );
};

const Detail: FC<{
  linkedId: string;
  setLinkedId: (id: string) => void;
}> = ({ linkedId, setLinkedId }) => (
  <div className="flex flex-col gap-3 rounded-md border p-3">
    <Table<Record<string, unknown>>
      query={`SELECT * EXCLUDE (note, example_names, roles) FROM people_and_orgs WHERE linked_id = ${lit(linkedId)}`}
      columns={[
        { key: 'linked_id', label: 'Id' },
        {
          key: 'group_id',
          label: 'Group',
          render: (r) => <IdLink id={r.group_id} setLinkedId={setLinkedId} />,
        },
        { key: 'kind', label: 'Kind' },
        { key: 'name', label: 'Name' },
        { key: 'parcels', label: 'Parcels', numeric: true },
        { key: 'str_parcels', label: 'STR parcels', numeric: true },
        { key: 'listings_hosted', label: 'Listings hosted', numeric: true },
        { key: 'registrations_active', label: 'Registrations', numeric: true },
        { key: 'mailing_places', label: 'Mailing places' },
        {
          key: 'homeowner_exemption_addresses',
          label: 'Homeowner exemption at',
        },
      ]}
      empty={`${linkedId} is not in the files under curated/names/.`}
    />
    <Table<Record<string, unknown>>
      query={`
        SELECT linked_id, relation, org_id, decided_by, note FROM org_relations
        WHERE linked_id = ${lit(linkedId)} OR org_id = ${lit(linkedId)}`}
      columns={[
        {
          key: 'linked_id',
          label: 'Id',
          render: (r) => <IdLink id={r.linked_id} setLinkedId={setLinkedId} />,
        },
        { key: 'relation', label: 'Relation' },
        {
          key: 'org_id',
          label: 'Of',
          render: (r) => <IdLink id={r.org_id} setLinkedId={setLinkedId} />,
        },
        { key: 'decided_by', label: 'By' },
        { key: 'note', label: 'Note' },
      ]}
      empty="No relations."
    />
    <Table<Record<string, unknown>>
      query={`
        SELECT source, role, record_key, name, address, community_council, str_active, linked_by, ids_named
        FROM name_links WHERE linked_id = ${lit(linkedId)}
        ORDER BY str_active DESC, role, name LIMIT 500`}
      columns={[
        { key: 'source', label: 'Source' },
        { key: 'role', label: 'Role' },
        { key: 'record_key', label: 'Record' },
        { key: 'name', label: 'Name' },
        { key: 'address', label: 'Address' },
        { key: 'community_council', label: 'Council' },
        { key: 'str_active', label: 'STR' },
        { key: 'linked_by', label: 'Linked by' },
        { key: 'ids_named', label: 'Named', numeric: true },
      ]}
      empty="No mentions."
    />
  </div>
);
