import {DuckDBInstance, type DuckDBConnection} from '@duckdb/node-api';
import {afterEach, beforeEach, expect, test} from 'vitest';

import {LATE_STATEMENTS, LONG_NIGHTS, LONGEST_NIGHTS, NIGHT_STATEMENTS, NIGHTS_VIEW, SHORT_NIGHTS, STATES_VIEW, STAY_CHANCE} from '../src/nights.ts';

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

async function states(id: number) {
  for (const [, sql] of NIGHT_STATEMENTS) await con.run(sql);
  await con.run(STATES_VIEW);
  for (const [, sql] of LATE_STATEMENTS) await con.run(sql);
  await con.run(NIGHTS_VIEW);
  const rows = (await con.runAndReadAll(`SELECT (night_date - DATE '${date(0)}')::INTEGER AS night, state, booked, booked_low, booked_high, offered, price_share FROM est_nights WHERE listing_id = ${id} ORDER BY night`)).getRowObjects();
  return Object.fromEntries(rows.map(r => [Number(r.night), {state: String(r.state), booked: Number(r.booked), low: Number(r.booked_low), high: Number(r.booked_high), offered: Number(r.offered), priceShare: Number(r.price_share)}]));
}
const daily = (n: number) => Array.from({length: n + 1}, (_, i) => i);

test('back-to-back stays are bookings however long the calendar stays closed', async () => {
  await runs(daily(40));
  await listing(1, 40, 2, {...span(10, 15, 1), ...span(16, 21, 3), ...span(22, 28, 5)});
  const night = await states(1);
  for (let n = 10; n <= 28; n++) expect(night[n]!.state).toBe('booked_observed');
  expect(night[9]!.state).toBe('available');
});

test('a long closing counts as its chance of being a stay, and one too long for a stay is the host’s', async () => {
  await runs(daily(110));
  await listing(1, 110, 1, {...span(5, 4 + SHORT_NIGHTS, 2), ...span(20, 19 + LONG_NIGHTS, 3), ...span(40, 40 + LONGEST_NIGHTS, 4)});
  await listing(2, 110, 1, span(20, 19 + LONGEST_NIGHTS, 3));
  const [one, two] = [await states(1), await states(2)];
  expect(one[5]).toMatchObject({state: 'booked_observed', booked: STAY_CHANCE.short, low: STAY_CHANCE.short, offered: 1});
  expect(one[20]).toMatchObject({state: 'long_closing', booked: STAY_CHANCE.long, low: 0, high: 1, offered: STAY_CHANCE.long});
  expect(one[40]).toMatchObject({state: 'blocked', booked: 0, high: 0, offered: 0});
  expect(two[20]).toMatchObject({state: 'long_closing', booked: STAY_CHANCE.longest});
});

test('a closing on the day before it begins may be the host giving up on the night', async () => {
  await runs(daily(20));
  await listing(1, 20, 1, {...span(5, 6, 4), ...span(12, 13, 10)});
  const night = await states(1);
  expect(night[6]).toMatchObject({state: 'booked_observed', booked: STAY_CHANCE.dayBefore});
  expect(night[13]).toMatchObject({state: 'booked_observed', booked: STAY_CHANCE.short});
});

test('a long stay earns less a night, unless the listing takes only long stays', async () => {
  await runs(daily(60));
  await listing(1, 60, 2, {...span(3, 5, 1), ...span(10, 19, 1), ...span(25, 54, 1)});
  await listing(2, 60, 28, span(25, 54, 1));
  const [one, two] = [await states(1), await states(2)];
  expect(one[3]!.priceShare).toBe(1);
  expect(one[10]!.priceShare).toBeLessThan(1);
  expect(one[25]!.priceShare).toBeLessThan(one[10]!.priceShare);
  expect(two[25]!.priceShare).toBe(1);
});

test('a closing under the minimum stay is unsold, not booked', async () => {
  await runs(daily(20));
  await listing(1, 20, 3, {...span(5, 6, 2), ...span(10, 12, 2)});
  const night = await states(1);
  expect(night[5]).toMatchObject({state: 'unsold', booked: STAY_CHANCE.gap, offered: 1});
  expect(night[10]!.state).toBe('booked_observed');
});

test('nights already closed when first read count as those seen to close, except in the low estimate', async () => {
  await runs(daily(60));
  await listing(1, 60, 1, {...span(3, 8, 0), ...span(20, 55, 0)});
  const night = await states(1);
  expect(night[3]).toMatchObject({state: 'booked_inferred', booked: STAY_CHANCE.short, low: 0});
  expect(night[30]).toMatchObject({state: 'long_closing', booked: STAY_CHANCE.longest});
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
