/** Which months the report can show, and the one it quotes. */
import type { Query } from '../database';

export interface RunDates {
  firstRunDate: number;
  latestRunDate: number;
  /** The latest month whose every night is before the latest run: the month the story quotes. */
  focusMonth: number;
}

export const RUN_DATES_SQL: Query<RunDates> = `
  SELECT
    first_run_date AS "firstRunDate",
    latest_run_date AS "latestRunDate",
    -- The month before the latest run's month is the latest one complete,
    -- unless collection started inside it.
    greatest(
      CAST(date_trunc('month', latest_run_date) - INTERVAL 1 MONTH AS DATE),
      CAST(date_trunc('month', first_run_date) AS DATE)
    ) AS "focusMonth"
  FROM est_run_dates
`;

export interface Month {
  month: number;
  /** `month` as `YYYY-MM-DD`, for SQL. */
  monthSql: string;
}

/** The months with calendar data, oldest first. */
export const MONTHS_SQL: Query<Month> = `
  SELECT month AS "month", strftime(month, '%Y-%m-%d') AS "monthSql"
  FROM est_listing_months
  GROUP BY month
  ORDER BY month
`;

/** How much of a month the runs saw. */
export interface Coverage {
  /** A run before its first night and a run after its last: every night is settled. */
  complete: boolean;
  /** Its first night is before the latest run. Later months hold only what is on the books. */
  started: boolean;
}

export function coverage(month: number, { firstRunDate, latestRunDate }: Pick<RunDates, 'firstRunDate' | 'latestRunDate'>): Coverage {
  const next = new Date(month);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return { started: month < latestRunDate, complete: firstRunDate < month && next.getTime() <= latestRunDate };
}
