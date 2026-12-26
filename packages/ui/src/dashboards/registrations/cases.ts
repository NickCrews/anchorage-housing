import type { DuckDbConnector } from '@sqlrooms/duckdb';
import { classify, sortCases, type Case } from '@anchorage-housing/registration-problems/problems';
import {
  CASES_SQL,
  LEFT_OUT_SQL,
  LODGINGS_SQL,
  SETUP_SQL,
  SUMMARY_SQL,
  type CaseRow,
  type LeftOutRow,
  type LodgingRow,
  type SummaryRow,
} from '@anchorage-housing/registration-problems/sql';
import { useEffect, useState } from 'react';
import { queryRows } from '../../records/sql';
import { roomStore } from '../../store';

/** Every case, what was left out, and the counts the text quotes. */
export interface Checked {
  cases: Case[];
  summary: SummaryRow;
  leftOut: LeftOutRow[];
  lodgings: LodgingRow[];
}

async function setUp(connector: DuckDbConnector): Promise<void> {
  for (const statement of SETUP_SQL) await connector.execute(statement).result;
}

async function check(): Promise<Checked> {
  const { dataInit, db } = roomStore.getState();
  await dataInit.load();
  await setUp(await db.getConnector());
  const rows = async <T>(sql: string) => (await queryRows(sql, 'database')) as T[];
  const cases = await rows<CaseRow>(CASES_SQL);
  const [summary] = await rows<SummaryRow>(SUMMARY_SQL);
  return {
    cases: sortCases(cases.map(classify)),
    summary: summary!,
    leftOut: await rows<LeftOutRow>(LEFT_OUT_SQL),
    lodgings: await rows<LodgingRow>(LODGINGS_SQL),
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
      (err: unknown) => live && setState({ checked: null, error: err instanceof Error ? err.message : String(err) }),
    );
    return () => {
      live = false;
    };
  }, []);
  return state;
}
