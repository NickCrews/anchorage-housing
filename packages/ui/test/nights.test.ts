import {DuckDBInstance, type DuckDBConnection} from '@duckdb/node-api';
import {afterEach, beforeEach, expect, test} from 'vitest';

import {DEFAULT_ASSUMPTIONS, type Assumptions} from '../src/model/assumptions.ts';
import {LATE_STATEMENTS, NIGHT_STATEMENTS, nightsView, statesView} from '../src/model/nights.ts';

const DAY = 86_400_000;
const START = Date.UTC(2026, 0, 1);
const date = (day: number) => new Date(START + day * DAY).toISOString().slice(0, 10);

let con: DuckDBConnection;
beforeEach(async () => {
  con = await (await DuckDBInstance.create(':memory:')).connect();
  await con.run(`
    CREATE TABLE airbnb_scrape_runs (scrape_date DATE);
    CREATE TABLE airbnb_calendar_status (listing_id BIGINT, night_date DATE, available BOOLEAN, min_nights INTEGER, valid_from DATE, valid_to DATE);
    CREATE VIEW calendar_current AS SELECT DISTINCT listing_id, night_date FROM airbnb_calendar_status;`);
});
afterEach(() => con.closeSync());

/** Runs on `days`, counted from the first. */
async function runs(days: number[]) {
  for (const d of days) await con.run(`INSERT INTO airbnb_scrape_runs VALUES (DATE '${date(d)}')`);
  await con.run(`CREATE TABLE est_run_dates AS SELECT min(scrape_date) AS first_run_date, max(scrape_date) AS latest_run_date FROM airbnb_scrape_runs`);
}

/** A listing's nights 1 to `nights`, open but for those `closed` says closed from a run's day on. */
async function listing(id: number, nights: number, minNights: number, closed: Record<number, number>) {
  for (let night = 1; night <= nights; night++) {
    const on = closed[night];
    const row = (available: boolean, from: number, to: number | null) =>
      con.run(`INSERT INTO airbnb_calendar_status VALUES (${id}, DATE '${date(night)}', ${available}, ${minNights}, DATE '${date(from)}', ${to === null ? 'NULL' : `DATE '${date(to)}'`})`);
    if (on === undefined) await row(true, 0, null);
    else {
      if (on > 0) await row(true, 0, on);
      await row(false, on, null);
    }
  }
}

const span = (from: number, to: number, on: number) => Object.fromEntries(Array.from({length: to - from + 1}, (_, i) => [from + i, on]));

async function states(id: number, assumptions: Assumptions = DEFAULT_ASSUMPTIONS) {
  for (const [, sql] of NIGHT_STATEMENTS) await con.run(sql);
  await con.run(statesView(assumptions.stayNights));
  for (const [, sql] of LATE_STATEMENTS) await con.run(sql);
  await con.run(nightsView());
  const rows = (await con.runAndReadAll(`SELECT (night_date - DATE '${date(0)}')::INTEGER AS night, state, booked FROM est_nights WHERE listing_id = ${id} ORDER BY night`)).getRowObjects();
  return Object.fromEntries(rows.map(r => [Number(r.night), {state: String(r.state), booked: Number(r.booked)}]));
}
const daily = (n: number) => Array.from({length: n + 1}, (_, i) => i);

test('back-to-back stays are bookings however long the calendar stays closed', async () => {
  await runs(daily(40));
  await listing(1, 40, 2, {...span(10, 15, 1), ...span(16, 21, 3), ...span(22, 28, 5)});
  const night = await states(1);
  for (let n = 10; n <= 28; n++) expect(night[n]!.state).toBe('booked_observed');
  expect(night[9]!.state).toBe('available');
});

test('a closing longer than a stay is the host’s, unless the high estimate allows it', async () => {
  await runs(daily(60));
  await listing(1, 60, 1, {...span(10, 17, 2), ...span(30, 45, 3)});
  const night = await states(1);
  expect(night[12]!.state).toBe('long_closing');
  expect(night[35]!.state).toBe('blocked');
  expect((await states(1, {...DEFAULT_ASSUMPTIONS, stayNights: 8}))[12]!.state).toBe('booked_observed');
});

test('a closing under the minimum stay is unsold, not booked', async () => {
  await runs(daily(20));
  await listing(1, 20, 3, {...span(5, 6, 2), ...span(10, 12, 2)});
  const night = await states(1);
  expect(night[5]!.state).toBe('unsold');
  expect(night[10]!.state).toBe('booked_observed');
});

test('nights already closed when first read are booked only in a short stretch', async () => {
  await runs(daily(60));
  await listing(1, 60, 1, {...span(3, 14, 0), ...span(20, 55, 0)});
  const night = await states(1);
  expect(night[3]!.state).toBe('booked_inferred');
  expect(night[30]!.state).toBe('blocked');
});

test('a listing that shuts every night the day before is not booked on them', async () => {
  await runs(daily(20));
  await listing(1, 20, 1, {...Object.fromEntries(daily(19).slice(2).map(n => [n, n - 1])), ...span(10, 12, 3)});
  const night = await states(1);
  expect(night[5]!.state).toBe('unsold');
  expect(night[11]!.state).toBe('booked_observed');
});

test('a past night not read for days counts its chance of a late booking, and none for a listing never booked', async () => {
  const gap = daily(40).filter(d => d < 30 || d > 36);
  await runs(gap);
  // Listing 1 is often booked three days before; listing 2 never is.
  await listing(1, 45, 1, Object.fromEntries([4, 8, 12, 16, 20, 24].map(n => [n, n - 3])));
  await listing(2, 45, 1, {});
  const [one, two] = [await states(1), await states(2)];
  expect(one[35]!.state).toBe('available');
  expect(one[35]!.booked).toBeGreaterThan(0);
  expect(one[35]!.booked).toBeLessThan(1);
  expect(one[28]!.booked).toBe(0);
  expect(two[35]!.booked).toBe(0);
  // Nights to come show only the bookings made so far.
  expect(one[44]!.booked).toBe(0);
});
