/**
 * The Muni's Dwelling Units Dashboard, a published Power BI report linked
 * from Development Services' Permit Activity Reports page. Its model holds
 * one table, `CDR Building Permit Number Of D`: one row per permit for a new
 * residential building since 2011, with its status, dates and the number of
 * dwelling units it permits. The Muni's annual counts of permitted dwelling
 * units are sums of this table by processed year.
 *
 * The report is public, and the Power BI viewer's own API answers with only
 * the report's resource key: `modelsAndExploration` gives the model id and
 * when the Muni last refreshed it, and `querydata` runs a query against the
 * model. This is not a published API; Power BI can change it.
 *
 * `querydata` answers in Power BI's data-shape format: rows as value arrays
 * where a bit in `R` repeats the previous row's value, a bit in `Ø` marks a
 * null, and text columns hold indexes into per-column dictionaries.
 */

import { HttpStatusError } from '@anchorage-housing/utils/http';
import { Pacer } from '@anchorage-housing/utils/pace';
import { withRetries } from '@anchorage-housing/utils/retry';

import type { IsoDate } from '@anchorage-housing/utils/dates';

/** The `k` of the report's public link, `app.powerbigov.us/view?r=…`. */
export const DASHBOARD_RESOURCE_KEY = '7f3241fa-a727-4d10-8c1c-b7419d9e38df';

/** The US Government cloud's API cluster the report is served from. */
const CLUSTER = 'https://wabi-us-gov-iowa-api.analysis.usgovcloudapi.net';

const ENTITY = 'CDR Building Permit Number Of D';

/** The table's columns read, in query order. Bins and measures are left out. */
const COLUMNS = [
  'AP NO',
  'AP NAME',
  'AP TYPE',
  'WORK TYPE',
  'SUB WORK TYPE',
  'AP STATUS',
  'PROCESSED DT',
  'ISSUE DT',
  'DWELLING UNITS',
  'Proposed Use',
  'Existing Use',
  'Town House',
] as const;
type Column = (typeof COLUMNS)[number];

/** Rows one query may return. The table has about 4,200; more fails the read rather than paging. */
const WINDOW = 30_000;

const TIMEOUT_MS = 60_000;
const ATTEMPTS = 4;
const RETRY_BACKOFF_MS = 2_000;

/** One row of the dashboard's table. Text is as the model holds it. */
export interface NewHousingPermit {
  /** `AP NO`: `R26-3089`, the permit id the monthly permit reports print. */
  permitId: string;
  /** `AP NAME`: usually null. */
  permitName: string | null;
  /** `AP TYPE`: `RESBLDG` or `COMMBLDG`. */
  applicationType: string | null;
  /** `WORK TYPE`: `BldgNew`. */
  workType: string | null;
  /** `SUB WORK TYPE`: `None`. */
  subWorkType: string | null;
  /** `AP STATUS`: `Open`, `Issued`, `Closed`. */
  status: string | null;
  processedDate: IsoDate | null;
  issueDate: IsoDate | null;
  /** `DWELLING UNITS`: dwellings the building will hold, 0 to 120 so far. */
  dwellingUnits: number | null;
  /** Building-code occupancy: `R-3` (houses, duplexes), `R-2` (apartments), `S-1`. */
  proposedUse: string | null;
  existingUse: string | null;
  /** `Town House`: `Y` or `N`. */
  townHouse: string | null;
}

export interface Dashboard {
  /** The Power BI model's id. */
  modelId: number;
  /** When the Muni last refreshed the model, naive UTC `YYYY-MM-DD HH:MM:SS`. */
  refreshedAt: string | null;
  permits: NewHousingPermit[];
}

export class DashboardFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DashboardFormatError';
  }
}

export type FetchDashboard = () => Promise<Dashboard>;

function dashboardPacer(): Pacer {
  return new Pacer({ rate: 1, service: "the Muni's Power BI dashboard" });
}

/** The live dashboard: two requests, paced and retried. A malformed answer is not retried. */
export function liveDashboardFetcher(pacer: Pacer = dashboardPacer()): FetchDashboard {
  const retried = <T>(label: string, attempt: () => Promise<T>) =>
    withRetries(attempt, { label, attempts: ATTEMPTS, backoffMs: RETRY_BACKOFF_MS, pacer });
  return async () => {
    const exploration = await retried('the dashboard model', () =>
      requestJson(`${CLUSTER}/public/reports/${DASHBOARD_RESOURCE_KEY}/modelsAndExploration?preferReadOnlySession=true`),
    );
    const model = parseModel(exploration);
    const answer = await retried('the dashboard query', () =>
      requestJson(`${CLUSTER}/public/reports/querydata?synchronous=true`, queryBody(model.modelId)),
    );
    return { ...model, permits: parseQueryAnswer(answer) };
  };
}

async function requestJson(url: string, body?: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'X-PowerBI-ResourceKey': DASHBOARD_RESOURCE_KEY, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await response.text();
  if (!response.ok) throw new HttpStatusError(response.status, url);
  return JSON.parse(text);
}

/** The model id and refresh time from a `modelsAndExploration` answer. */
export function parseModel(answer: unknown): Pick<Dashboard, 'modelId' | 'refreshedAt'> {
  const models = (answer as { models?: { id?: unknown; lastRefreshTime?: unknown }[] }).models;
  if (!Array.isArray(models) || models.length !== 1 || typeof models[0]?.id !== 'number') {
    throw new DashboardFormatError(`expected one model, got ${JSON.stringify(models)?.slice(0, 200)}`);
  }
  // '/Date(1797260931160)/': milliseconds since the epoch. The model refreshes daily at about 15:08 UTC.
  const ms = /^\/Date\((\d+)\)\/$/.exec(String(models[0].lastRefreshTime))?.[1];
  const refreshedAt = ms ? new Date(Number(ms)).toISOString().slice(0, 19).replace('T', ' ') : null;
  return { modelId: models[0].id, refreshedAt };
}

/** A semantic query for every column of every row. */
export function queryBody(modelId: number): unknown {
  return {
    version: '1.0.0',
    modelId,
    queries: [
      {
        Query: {
          Commands: [
            {
              SemanticQueryDataShapeCommand: {
                Query: {
                  Version: 2,
                  From: [{ Name: 'd', Entity: ENTITY, Type: 0 }],
                  Select: COLUMNS.map((column) => ({
                    Column: { Expression: { SourceRef: { Source: 'd' } }, Property: column },
                    Name: column,
                  })),
                },
                Binding: {
                  Primary: { Groupings: [{ Projections: COLUMNS.map((_, index) => index) }] },
                  DataReduction: { DataVolume: 3, Primary: { Window: { Count: WINDOW } } },
                  Version: 1,
                },
              },
            },
          ],
        },
      },
    ],
  };
}

interface DataShape {
  PH?: { DM0?: DataShapeRow[] }[];
  ValueDicts?: Record<string, unknown[]>;
  RT?: unknown;
  IC?: boolean;
}
interface DataShapeRow {
  S?: { N: string; DN?: string }[];
  C?: unknown[];
  R?: number;
  'Ø'?: number;
}

/** Every row of a `querydata` answer to `queryBody`. */
export function parseQueryAnswer(answer: unknown): NewHousingPermit[] {
  const result = (answer as { results?: { result?: { data?: { dsr?: { DS?: DataShape[] } } } }[] }).results?.[0]?.result;
  const error = (result as { error?: unknown } | undefined)?.error;
  if (error) throw new DashboardFormatError(`the query failed: ${JSON.stringify(error).slice(0, 300)}`);
  const shape = result?.data?.dsr?.DS?.[0];
  const rows = shape?.PH?.[0]?.DM0;
  if (!shape || !Array.isArray(rows)) throw new DashboardFormatError('the answer has no rows');
  // A restart token means the window cut the table short.
  if (shape.RT !== undefined) throw new DashboardFormatError(`the answer holds only the first ${rows.length} rows`);
  const dictionaries = shape.ValueDicts ?? {};

  let columns: { N: string; DN?: string }[] | null = null;
  let previous: unknown[] = [];
  return rows.map((row) => {
    if (row.S) {
      if (row.S.length !== COLUMNS.length) {
        throw new DashboardFormatError(`expected ${COLUMNS.length} columns, got ${row.S.length}`);
      }
      columns = row.S;
    }
    if (!columns) throw new DashboardFormatError('a row before the column list');
    const repeated = row.R ?? 0;
    const nulls = row['Ø'] ?? 0;
    const values: unknown[] = [];
    let next = 0;
    columns.forEach((column, index) => {
      const bit = 1 << index;
      if (repeated & bit) values.push(previous[index]);
      else if (nulls & bit) values.push(null);
      else {
        const value = row.C?.[next++];
        if (value === undefined) throw new DashboardFormatError(`a row with too few values: ${JSON.stringify(row)}`);
        values.push(column.DN && typeof value === 'number' ? dictionaries[column.DN]?.[value] : value);
      }
    });
    previous = values;
    return toPermit(new Map(COLUMNS.map((name, index) => [name, values[index]])));
  });
}

function toPermit(values: ReadonlyMap<Column, unknown>): NewHousingPermit {
  const text = (column: Column): string | null => {
    const value = values.get(column);
    if (value === null || value === undefined) return null;
    if (typeof value !== 'string') throw new DashboardFormatError(`${column} is not text: ${JSON.stringify(value)}`);
    return value.trim() || null;
  };
  const date = (column: Column): IsoDate | null => {
    const value = values.get(column);
    if (value === null || value === undefined) return null;
    // Milliseconds since the epoch, at midnight UTC.
    if (typeof value !== 'number') throw new DashboardFormatError(`${column} is not a date: ${JSON.stringify(value)}`);
    return new Date(value).toISOString().slice(0, 10);
  };
  const permitId = text('AP NO');
  if (!permitId) throw new DashboardFormatError('a row with no AP NO');
  const units = values.get('DWELLING UNITS');
  if (units !== null && units !== undefined && !Number.isInteger(units)) {
    throw new DashboardFormatError(`${permitId}: DWELLING UNITS is not a whole number: ${JSON.stringify(units)}`);
  }
  return {
    permitId,
    permitName: text('AP NAME'),
    applicationType: text('AP TYPE'),
    workType: text('WORK TYPE'),
    subWorkType: text('SUB WORK TYPE'),
    status: text('AP STATUS'),
    processedDate: date('PROCESSED DT'),
    issueDate: date('ISSUE DT'),
    dwellingUnits: (units as number | null | undefined) ?? null,
    proposedUse: text('Proposed Use'),
    existingUse: text('Existing Use'),
    townHouse: text('Town House'),
  };
}
