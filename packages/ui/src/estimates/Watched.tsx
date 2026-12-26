import { useState, type FC } from 'react';

import { Loading } from '../components/Loading';
import { RecordBadge } from '../records/Badge';
import { useQuery } from '../records/sql';
import { AFTER, BEFORE, Timeline } from './Timeline';

/** Listings whose recent nights show the most kinds of state, in an order that is the same on every visit. */
const LISTINGS_SQL = `
  SELECT n.listing_id::VARCHAR AS id
  FROM est_nights n JOIN est_listings l USING (listing_id)
  WHERE l.is_active AND l.listing_kind = 'Entire home'
    AND n.night_date BETWEEN (SELECT latest_run_date - ${BEFORE} FROM est_run_dates) AND (SELECT latest_run_date + ${AFTER} FROM est_run_dates)
    AND EXISTS (FROM est_reviewed_stays s WHERE s.listing_id = n.listing_id AND s.checkout BETWEEN (SELECT latest_run_date - ${BEFORE} FROM est_run_dates) AND (SELECT latest_run_date FROM est_run_dates))
  GROUP BY n.listing_id
  HAVING count(*) FILTER (WHERE n.state = 'booked_observed') BETWEEN 8 AND 35
  ORDER BY count(DISTINCT n.state) DESC, hash(n.listing_id)
  LIMIT 40`;

/** The timeline of one real listing at a time. */
export const Watched: FC = () => {
  const [at, setAt] = useState(0);
  const { rows: ids, error } = useQuery(LISTINGS_SQL, 'database');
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
