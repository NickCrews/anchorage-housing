import { useState, type FC } from 'react';

import { Loading } from '../components/Loading';
import { RecordBadge } from '../records/Badge';
import { useQuery } from '../records/sql';
import { TIMELINE_EXAMPLES_SQL } from '../queries/estimates';
import { Timeline } from './Timeline';

/** The timeline of one real listing at a time. */
export const Watched: FC = () => {
  const [at, setAt] = useState(0);
  const { rows: ids, error } = useQuery(TIMELINE_EXAMPLES_SQL, 'database');
  if (error) return <p className="text-destructive text-sm">{error}</p>;
  if (ids.length === 0) return <div className="relative h-80"><Loading /></div>;
  const id = String(ids[at % ids.length]!.id);
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
        <span className="min-w-0"><RecordBadge type="listing" id={id} /></span>
        <button type="button" onClick={() => setAt(at + 1)} className="hover:bg-muted rounded-md border px-2.5 py-1 text-xs font-medium">
          Show another listing
        </button>
      </div>
      <Timeline id={id} />
    </div>
  );
};
