import { classifyAll, type Case } from '@anchorage-housing/registration-problems/problems';
import {
  CASES_SQL,
  LEFT_OUT_SQL,
  SUMMARY_SQL,
  type CaseRow,
  type LeftOutRow,
  type SummaryRow,
} from '@anchorage-housing/registration-problems/sql';
import { useEffect, useState } from 'react';
import type { Query } from '../../queries/database';
import { queryRows } from '../../records/sql';

/** Every case, what was left out, and the dates of the data. */
export interface Checked {
  cases: Case[];
  summary: SummaryRow;
  leftOut: LeftOutRow[];
  /** The community council of each listing with a case. */
  councils: Map<string, string | null>;
}

const COUNCILS_SQL: Query<{ id: string; council: string | null }> = `SELECT id, community_council AS council FROM listing_records WHERE is_active`;

async function check(): Promise<Checked> {
  const rows = async <T>(sql: string) => (await queryRows(sql)) as T[];
  const cases = await rows<CaseRow>(CASES_SQL);
  const [summary] = await rows<SummaryRow>(SUMMARY_SQL);
  return {
    cases: classifyAll(cases),
    summary: summary!,
    councils: new Map((await rows<{ id: string; council: string | null }>(COUNCILS_SQL)).map((r) => [r.id, r.council])),
    leftOut: await rows<LeftOutRow>(LEFT_OUT_SQL),
  };
}

let checked: Promise<Checked> | null = null;

/** The listings to check, worked out once per page load; null until then. */
export function useChecked(): { checked: Checked | null; error: string | null } {
  const [state, setState] = useState<{ checked: Checked | null; error: string | null }>({ checked: null, error: null });
  useEffect(() => {
    let live = true;
    (checked ??= check()).then(
      (found) => live && setState({ checked: found, error: null }),
      (err: unknown) => {
        // The next visit to the page tries again.
        checked = null;
        if (live) setState({ checked: null, error: err instanceof Error ? err.message : String(err) });
      },
    );
    return () => {
      live = false;
    };
  }, []);
  return state;
}
