/** Which nights the estimates cover. */
import type { Query } from './database';

export interface RunDates {
  firstRunDate: number;
  latestRunDate: number;
}

export const RUN_DATES_SQL: Query<RunDates> = `
  SELECT first_run_date AS "firstRunDate", latest_run_date AS "latestRunDate" FROM est_run_dates`;
