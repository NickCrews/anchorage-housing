import {DuckDBInstance, type DuckDBConnection} from '@duckdb/node-api';
import {afterEach, beforeEach, expect, test} from 'vitest';

import {exampleChances, LATE_STATEMENTS, LONG_NIGHTS, LONGEST_NIGHTS, NIGHT_STATEMENTS, NIGHTS_VIEW, SHORT_NIGHTS, STATES_VIEW, STAY_CHANCE} from '../src/nights.ts';

const DAY = 86_400_000;
const START = Date.UTC(2026, 0, 1);
const date = (day: number) => new Date(START + day * DAY).toISOString().slice(0, 10);

let con: DuckDBConnection;
beforeEach(async () => {
  con = await (await DuckDBInstance.create(':memory:')).connect();
  await con.run(`
    CREATE TABLE airbnb_scrape_runs (scrape_date DATE);
    CREATE TABLE airbnb_calendar_status (listing_id BIGINT, night_date DATE, available BOOLEAN, min_nights INTEGER, valid_from DATE, valid_to DATE);
    CREATE TABLE airbnb_reviews (review_id BIGINT, listing_id BIGINT, created_at TIMESTAMP, stay_length VARCHAR);
    CREATE TABLE airbnb_review_reads (listing_id BIGINT, scrape_date DATE, review_count INTEGER);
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

/** A listing's reviews, by the day each was posted, all read on day `readOn`. */
async function reviews(id: number, readOn: number, posted: Record<number, string | null>) {
  const days = Object.entries(posted);
  // 20:00 UTC is still the same day in Anchorage.
  for (const [day, length] of days) await con.run(`INSERT INTO airbnb_reviews VALUES (${id * 1000 + Number(day)}, ${id}, TIMESTAMP '${date(Number(day))} 20:00', ${length === null ? 'NULL' : `'${length}'`})`);
  await con.run(`INSERT INTO airbnb_review_reads VALUES (${id}, DATE '${date(readOn)}', ${days.length})`);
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
  // Read the day before, it can only have been booked later still.
  expect(one[28]!.booked).toBeGreaterThan(0);
  expect(one[28]!.booked).toBeLessThan(one[35]!.booked);
  expect(two[35]!.booked).toBe(0);
  // Nights to come show only the bookings made so far.
  expect(one[44]!.booked).toBe(0);
});

test('a review shows which nights before it were booked, whatever the calendar said', async () => {
  await runs(daily(60));
  await listing(1, 60, 1, span(20, 49, 1));
  // The end of the closing, a checkout inside it, and a night still open the day before.
  await reviews(1, 60, {50: 'few-nights', 30: null, 11: 'one-night'});
  const night = await states(1);
  expect(night[10]).toMatchObject({state: 'booked_inferred', booked: 1, low: 1});
  expect(night[9]!.state).toBe('available');
  for (const n of [20, 29, 44, 49]) expect(night[n]).toMatchObject({state: 'booked_observed', booked: 1, low: 1, offered: 1});
  // Between them, the fourteen nights no review speaks for.
  for (const n of [30, 43]) expect(night[n]).toMatchObject({state: 'long_closing', booked: STAY_CHANCE.long});
});

test('no review lowers the chance of a closing, once one would show and if the listing’s guests leave them', async () => {
  await runs(daily(90));
  const stays = [3, 8, 13, 18, 23, 28].map(n => span(n, n + 1, 1));
  const closed = Object.assign({}, ...stays, span(40, 49, 1), span(78, 87, 1));
  for (const id of [1, 2, 3]) await listing(id, 90, 1, closed);
  await reviews(1, 90, Object.fromEntries([5, 10, 15, 20, 25, 30].map(d => [d, 'few-nights'])));
  await reviews(2, 90, {});
  const [often, never, unread] = [await states(1), await states(2), await states(3)];
  expect(often[40]!.booked).toBeLessThan(never[40]!.booked);
  expect(never[40]!.booked).toBeLessThan(STAY_CHANCE.long);
  expect(often[78]!.booked).toBe(STAY_CHANCE.long);
  expect(unread[40]!.booked).toBe(STAY_CHANCE.long);
  // However sure we are that short closings are stays, a missing review says nothing against it.
  expect(never[8]!.booked).toBe(1);
});

test.each([
  {nights: 20, minNights: 1, closedDayBefore: false, review: 'few-nights'},
  {nights: 9, minNights: 1, closedDayBefore: false, review: 'one-night'},
  {nights: 30, minNights: 1, closedDayBefore: false, review: 'over-a-week'},
  {nights: 12, minNights: 1, closedDayBefore: false, review: 'reviewed'},
  {nights: 3, minNights: 1, closedDayBefore: true, review: 'one-night'},
  {nights: 3, minNights: 1, closedDayBefore: true, review: 'none'},
  {nights: 10, minNights: 1, closedDayBefore: false, review: 'none'},
  {nights: 2, minNights: 3, closedDayBefore: false, review: 'none'},
  {nights: 2, minNights: 3, closedDayBefore: false, review: 'unknown'},
  {nights: 61, minNights: 1, closedDayBefore: false, review: 'unknown'},
] as const)('the example gives $nights nights, reviewed "$review", the chances the statements do', async closing => {
  await runs(daily(110));
  const end = 20 + closing.nights;
  await listing(1, 110, closing.minNights, span(20, end - 1, closing.closedDayBefore ? 19 : 2));
  if (closing.review !== 'unknown') await reviews(1, 110, closing.review === 'none' ? {} : {[end]: closing.review === 'reviewed' ? null : closing.review});
  const night = await states(1);
  const share = (await con.runAndReadAll('SELECT max(review_share) FROM est_review_habit')).getRows()[0]![0];
  const chances = exampleChances({...closing, reviewShare: Number(share ?? 0)});
  expect(chances).toHaveLength(closing.nights);
  chances.forEach((chance, i) => expect(night[20 + i]!.booked).toBeCloseTo(chance));
});
