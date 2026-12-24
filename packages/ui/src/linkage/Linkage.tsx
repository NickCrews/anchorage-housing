import { Link } from '@tanstack/react-router';
import { useEffect, useState, type FC, type ReactNode } from 'react';
import { Loading } from '../components/Loading';
import { useRoomStore } from '../store';
import { ensureLinkage } from './prepare';
import { int, isoDate, pct1 } from '../format';
import { useRows } from '../lib/query';
import { Select } from '../story/ui';

/**
 * The admin page for entity linkage, at `/linkage` and in no menu. It reads
 * the entity views of the attached database (schema `str`) to show how much
 * of each source is linked to an entity, what the review backlog holds, and
 * the links most likely to be wrong. Decisions are made with
 * `pnpm entities`; the page prints the command for each proposal.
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
  if (!state.ready) return <Loading message="Linking the entities" />;
  return <>{children}</>;
};

const Dashboard: FC = () => {
  const [council, setCouncil] = useState('Girdwood');
  const [entityId, setEntityId] = useState<string | null>(null);
  return (
    <main className="bg-background h-full overflow-y-auto">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 p-6 text-sm">
        <header className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">Entity linkage</h1>
            <p className="text-muted-foreground">
              Mentions of owners, registrants, licensees and hosts, and the entities they are linked to. Decide with{' '}
              <code>pnpm entities</code>; see <code>docs/tables.md</code> for the views. Every entity, dwelling and source
              record is browsable in <Link className="text-primary underline" to="/explore/{-$type}" params={{ type: 'entities' }}>the explorer</Link>.
            </p>
          </div>
          <CouncilSelect value={council} onChange={setCouncil} />
        </header>
        <LoadRuns />
        <SourceStats />
        <CouncilCoverage />
        <EntityLookup entityId={entityId} setEntityId={setEntityId} />
        <Proposals council={council} />
        <Conflicts setEntityId={setEntityId} />
        <WidestEntities council={council} setEntityId={setEntityId} />
        <SharedKeys setEntityId={setEntityId} />
        <UnmatchedDecisions />
        <MailDropProposals />
        <DecisionLog />
      </div>
    </main>
  );
};

const lit = (s: string) => `'${s.replaceAll("'", "''")}'`;
const shell = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

const ALL = '(all)';

const CouncilSelect: FC<{ value: string; onChange: (v: string) => void }> = ({ value, onChange }) => {
  const { rows } = useRows<{ council: string }>(`
    SELECT DISTINCT community_council AS council FROM entity_mentions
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

const EntityLink: FC<{ id: unknown; setEntityId: (id: string) => void }> = ({ id, setEntityId }) =>
  typeof id === 'string' ? (
    <button className="text-primary font-mono hover:underline" onClick={() => setEntityId(id)}>
      {id}
    </button>
  ) : null;

const EntityLinks: FC<{ ids: unknown; setEntityId: (id: string) => void }> = ({ ids, setEntityId }) => (
  <span className="flex flex-wrap gap-2">
    {asArray(ids).map((id) => (
      <EntityLink key={String(id)} id={id} setEntityId={setEntityId} />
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
  <Section title="Curated files" note="The last load of curated/entities/ into the database.">
    <Table
      query={`SELECT loaded_at::VARCHAR AS loaded_at, git_commit, entities, decisions, relations, mail_drops
              FROM curated_load_runs ORDER BY loaded_at DESC LIMIT 1`}
      columns={[
        { key: 'loaded_at', label: 'Loaded' },
        { key: 'git_commit', label: 'Commit' },
        { key: 'entities', label: 'Entities', numeric: true },
        { key: 'decisions', label: 'Decisions', numeric: true },
        { key: 'relations', label: 'Relations', numeric: true },
        { key: 'mail_drops', label: 'Mail drops', numeric: true },
      ]}
      empty="curated/entities/ has not been loaded into this database."
    />
  </Section>
);

type StatRow = {
  source: string;
  role: string;
  mentions: number;
  linked: number;
  conflict: number;
  not_an_entity: number;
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
      query={`SELECT * FROM entity_linkage_stats ORDER BY source, role`}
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
        { key: 'not_an_entity', label: 'Not an entity', numeric: true },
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
    note="Share of each role's active-STR mentions that are linked or marked not an entity."
  >
    <Table<Record<string, number | string>>
      query={`
        SELECT community_council,
          count(*) FILTER (role = 'owner') AS owners,
          count(*) FILTER (role = 'owner' AND status IN ('linked', 'not_an_entity')) AS owners_done,
          count(*) FILTER (role = 'registrant') AS registrants,
          count(*) FILTER (role = 'registrant' AND status IN ('linked', 'not_an_entity')) AS registrants_done,
          count(*) FILTER (role = 'host') AS hosts,
          count(*) FILTER (role = 'host' AND status IN ('linked', 'not_an_entity')) AS hosts_done,
          count(*) FILTER (status = 'conflict') AS conflicts
        FROM entity_mentions_resolved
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
  entity_id: string | null;
  entity_name: string | null;
  shares_word: boolean | null;
  related_keys: string[] | null;
};

function decideCommand(r: ProposalRow): string {
  const address = r.address_key ? `--address-key ${shell(r.address_key)}` : '--any-address';
  const entity = r.entity_id
    ? `--entity ${r.entity_id}`
    : `--new-kind KIND --new-name ${shell(r.example_name ?? r.name_key)}`;
  return `pnpm entities decide --name-key ${shell(r.name_key)} ${address} ${entity} --by YOU`;
}

const Proposals: FC<{ council: string }> = ({ council }) => (
  <Section
    title="Review backlog"
    note={
      <>
        Unlinked evidence keys with a proposed entity, STR mentions first. <code>same_name</code> and{' '}
        <code>same_address</code> point at an entity already linked to the same name or address;{' '}
        <code>owner_of_hosted</code> at the owner of a host&apos;s listings; <code>new</code> means no entity yet. Click
        a command to copy it.
      </>
    }
  >
    <Table<ProposalRow>
      query={`
        SELECT * FROM entity_link_proposals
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
          key: 'entity_name',
          label: 'Proposed entity',
          render: (r) => (r.entity_id ? `${r.entity_id} ${r.entity_name}` : ''),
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

const Conflicts: FC<{ setEntityId: (id: string) => void }> = ({ setEntityId }) => (
  <Section
    title="Conflicts"
    note="Evidence keys whose decisions at the same specificity disagree: is for more than one entity, or is beside includes. Settle each with an is_not for the wrong entity, or with includes for each entity a name lists."
  >
    <Table<Record<string, unknown>>
      query={`
        SELECT name_key, address_key, any_value(name) AS example_name, any_value(address) AS example_address,
          count(*) AS mentions, any_value(conflict_entity_ids) AS entity_ids
        FROM entity_mentions_resolved WHERE status = 'conflict'
        GROUP BY name_key, address_key ORDER BY mentions DESC`}
      columns={[
        { key: 'example_name', label: 'Name' },
        { key: 'example_address', label: 'Address' },
        { key: 'mentions', label: 'Mentions', numeric: true },
        {
          key: 'entity_ids',
          label: 'Entities',
          render: (r) => <EntityLinks ids={r.entity_ids} setEntityId={setEntityId} />,
        },
      ]}
    />
  </Section>
);

const WidestEntities: FC<{
  council: string;
  setEntityId: (id: string) => void;
}> = ({ council, setEntityId }) => (
  <Section
    title="Widest entities"
    note="Entities linked to the most distinct names and addresses. An over-merged entity shows unrelated example names or mailing places here."
  >
    <Table<Record<string, unknown>>
      query={`
        SELECT p.* FROM entities p
        WHERE p.entity_id <> 'E000000' AND (${
          council === ALL
            ? 'true'
            : `p.entity_id IN (
          SELECT entity_id FROM entity_mention_links WHERE str_active AND ${councilWhere(council)})`
        })
        ORDER BY p.name_keys + p.address_keys DESC, p.mentions DESC
        LIMIT 50`}
      columns={[
        {
          key: 'entity_id',
          label: 'Entity',
          render: (r) => <EntityLink id={r.entity_id} setEntityId={setEntityId} />,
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

const SharedKeys: FC<{ setEntityId: (id: string) => void }> = ({ setEntityId }) => (
  <Section
    title="Addresses shared by several entities"
    note="Non-mail-drop address keys whose mentions link to more than one entity group. Often a couple, or a person and their LLC, without a relation, or a mail drop not yet recorded."
  >
    <Table<Record<string, unknown>>
      query={`
        SELECT r.address_key, count(DISTINCT g.group_id) AS groups, list(DISTINCT r.entity_id ORDER BY r.entity_id) AS entity_ids,
          list(DISTINCT r.name ORDER BY r.name)[:6] AS example_names
        FROM entity_mention_links r
        JOIN entity_groups g USING (entity_id)
        WHERE r.address_key <> '' AND r.entity_id <> 'E000000'
          AND r.address_key NOT IN (SELECT address_key FROM curated_mail_drops)
        GROUP BY r.address_key HAVING count(DISTINCT g.group_id) > 1
        ORDER BY groups DESC, r.address_key LIMIT 100`}
      columns={[
        { key: 'address_key', label: 'Address key' },
        { key: 'groups', label: 'Groups', numeric: true },
        {
          key: 'entity_ids',
          label: 'Entities',
          render: (r) => <EntityLinks ids={r.entity_ids} setEntityId={setEntityId} />,
        },
        { key: 'example_names', label: 'Names' },
      ]}
    />
  </Section>
);

const UnmatchedDecisions: FC = () => (
  <Section
    title="Decisions matching no mention"
    note="A source changed its spelling, or the key functions changed. These decisions do nothing until a mention has their evidence key again."
  >
    <Table<Record<string, unknown>>
      query={`SELECT * FROM entity_decisions_unmatched ORDER BY seq DESC LIMIT 200`}
      columns={[
        { key: 'seq', label: 'Seq', numeric: true },
        { key: 'decided_by', label: 'By' },
        { key: 'name_key', label: 'Name key' },
        { key: 'address_key', label: 'Address key' },
        { key: 'verdict', label: 'Verdict' },
        { key: 'entity_id', label: 'Entity' },
        { key: 'example_name', label: 'Example' },
      ]}
    />
  </Section>
);

const MailDropProposals: FC = () => (
  <Section
    title="Possible mail drops"
    note="Addresses shared by many unrelated surnames: mailbox stores, offices, apartment buildings without unit numbers. Record one with pnpm entities mail-drop so it stops joining names."
  >
    <Table<Record<string, unknown>>
      query={`SELECT * FROM entity_mail_drop_proposals ORDER BY surnames DESC LIMIT 50`}
      columns={[
        { key: 'address_key', label: 'Address key' },
        { key: 'surnames', label: 'Surnames', numeric: true },
        { key: 'mentions', label: 'Mentions', numeric: true },
        { key: 'example_names', label: 'Example names' },
        {
          key: 'command',
          label: 'Command',
          render: (r) => (
            <Command text={`pnpm entities mail-drop ${shell(String(r.address_key))} --by YOU --note ''`} />
          ),
        },
      ]}
    />
  </Section>
);

const DecisionLog: FC = () => (
  <Section title="Decision log" note="Decisions in force, by who made them and their verdict.">
    <Table<Record<string, unknown>>
      query={`
        SELECT decided_by, verdict, address_key = '' AS any_address, count(*) AS decisions,
          max(decided_on) AS last_decided
        FROM entity_decisions GROUP BY ALL ORDER BY decisions DESC`}
      columns={[
        { key: 'decided_by', label: 'By' },
        { key: 'verdict', label: 'Verdict' },
        { key: 'any_address', label: 'Any address' },
        { key: 'decisions', label: 'Decisions', numeric: true },
        {
          key: 'last_decided',
          label: 'Last',
          render: (r) => (r.last_decided ? isoDate(Number(r.last_decided)) : ''),
        },
      ]}
    />
  </Section>
);

const EntityLookup: FC<{
  entityId: string | null;
  setEntityId: (id: string | null) => void;
}> = ({ entityId, setEntityId }) => {
  const [search, setSearch] = useState('');
  const term = search.trim();
  return (
    <Section title="Look up" note="Search mentions by name or address, or open an entity by id.">
      <div className="flex gap-2">
        <input
          className="bg-background w-96 rounded-md border px-2 py-1"
          placeholder="Name, address, or E000123"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && /^E\d{6}$/.test(term)) setEntityId(term);
          }}
        />
        {entityId && (
          <button className="text-muted-foreground hover:text-foreground" onClick={() => setEntityId(null)}>
            close {entityId}
          </button>
        )}
      </div>
      {term.length >= 3 && !/^E\d{6}$/.test(term) && (
        <Table<Record<string, unknown>>
          query={`
            SELECT source, role, name, address, name_key, address_key, status, entity_ids, str_active
            FROM entity_mentions_resolved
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
              key: 'entity_ids',
              label: 'Entities',
              render: (r) => <EntityLinks ids={r.entity_ids} setEntityId={setEntityId} />,
            },
          ]}
        />
      )}
      {entityId && <EntityDetail entityId={entityId} setEntityId={setEntityId} />}
    </Section>
  );
};

const EntityDetail: FC<{
  entityId: string;
  setEntityId: (id: string) => void;
}> = ({ entityId, setEntityId }) => (
  <div className="flex flex-col gap-3 rounded-md border p-3">
    <Table<Record<string, unknown>>
      query={`SELECT * EXCLUDE (note, example_names, roles) FROM entities WHERE entity_id = ${lit(entityId)}`}
      columns={[
        { key: 'entity_id', label: 'Entity' },
        {
          key: 'group_id',
          label: 'Group',
          render: (r) => <EntityLink id={r.group_id} setEntityId={setEntityId} />,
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
      empty={`${entityId} is not in entities.csv.`}
    />
    <Table<Record<string, unknown>>
      query={`
        SELECT entity_id, relation, other_entity_id, decided_by, note FROM entity_relations
        WHERE entity_id = ${lit(entityId)} OR other_entity_id = ${lit(entityId)}`}
      columns={[
        {
          key: 'entity_id',
          label: 'Entity',
          render: (r) => <EntityLink id={r.entity_id} setEntityId={setEntityId} />,
        },
        { key: 'relation', label: 'Relation' },
        {
          key: 'other_entity_id',
          label: 'Of',
          render: (r) => <EntityLink id={r.other_entity_id} setEntityId={setEntityId} />,
        },
        { key: 'decided_by', label: 'By' },
        { key: 'note', label: 'Note' },
      ]}
      empty="No relations."
    />
    <Table<Record<string, unknown>>
      query={`
        SELECT source, role, record_key, name, address, community_council, str_active, linked_by, entities_named
        FROM entity_mention_links WHERE entity_id = ${lit(entityId)}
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
        { key: 'entities_named', label: 'Entities named', numeric: true },
      ]}
      empty="No mentions."
    />
  </div>
);
