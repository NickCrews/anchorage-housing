/**
 * CHARACTERIZATION TESTS: what the estimates do today where the evidence cannot
 * say what happened. None of these numbers is a goal. Each test names what is
 * unsettled. If a better idea changes one, check that `backtest/evaluate.py`
 * agrees and then change the test.
 *
 * Behavior we do want is in `nights.test.ts`.
 */
import type {DuckDBConnection} from '@duckdb/node-api';
import {afterEach, beforeEach, describe, expect, test} from 'vitest';

import {STAY_CHANCE} from '../src/nights.ts';
import {addListing, addReviews, addRuns, date, emptyCalendars, estimate} from './calendar.ts';

let con: DuckDBConnection;
beforeEach(async () => {
  con = await emptyCalendars();
});
afterEach(() => con.closeSync());

const days = (from: number, to: number) => Array.from({length: to - from + 1}, (_, i) => from + i);
const span = (from: number, to: number, on: number) => Object.fromEntries(days(from, to).map(n => [n, on]));

describe('unsettled, so this only records what happens today:', () => {
  test('one long closing is part guest and part host on every night, which is wrong either way', async () => {
    // Unsettled: a 12-night guest and a 12-night trip by the host look the same.
    await addRuns(con, days(0, 40));
    await addListing(con, 1, 40, 2, span(10, 21, 2));
    const night = await estimate(con, 1);
    for (const n of days(10, 21)) expect(night[n]).toMatchObject({booked: STAY_CHANCE.long, low: 0, high: 1});
  });

  test('a listing whose only closing is a long one reads as fully occupied for those nights', async () => {
    // Unsettled: a night the host took was not on offer, so booked and offered fall together.
    await addRuns(con, days(0, 40));
    await addListing(con, 1, 40, 1, span(10, 39, 2));
    const night = await estimate(con, 1);
    expect(night[20]!.booked / night[20]!.offered).toBe(1);
  });

  test('three nights the host closed, or a guest of another site took, count as an Airbnb guest', async () => {
    // Unsettled: nothing we record tells these from a booking.
    await addRuns(con, days(0, 30));
    await addListing(con, 1, 30, 2, span(12, 14, 4));
    const night = await estimate(con, 1);
    expect(night[13]!.booked).toBe(1);
  });

  test('one night the host closes counts as a guest where the minimum stay is one night', async () => {
    // Unsettled: the minimum stay can only rule out closings shorter than it.
    await addRuns(con, days(0, 30));
    await addListing(con, 1, 30, 1, {12: 4});
    expect((await estimate(con, 1))[12]!.booked).toBe(1);
  });

  test('a guest who adds a night to a stay is taken for a gap', async () => {
    // Unsettled: the night closes alone and under the minimum, as an unbookable one does.
    await addRuns(con, days(0, 30));
    await addListing(con, 1, 30, 3, {...span(10, 13, 2), 14: 8});
    expect((await estimate(con, 1))[14]).toMatchObject({state: 'unsold', booked: STAY_CHANCE.gap});
  });

  test('two short stays booked while no runs happened are taken for one long closing', async () => {
    // Unsettled: we never saw them close apart. As two stays each night would count as 1.
    await addRuns(con, days(0, 40).filter(d => d < 2 || d > 9));
    await addListing(con, 1, 40, 2, {...span(14, 17, 10), ...span(18, 22, 10)});
    expect((await estimate(con, 1))[15]!.booked).toBe(STAY_CHANCE.long);
  });

  test('five stretches that close in one day count as five stays', async () => {
    // Unsettled: reviews hint that this many at once is a host editing the calendar, but there are too few to say how often.
    await addRuns(con, days(0, 40));
    await addListing(con, 1, 40, 1, Object.assign({}, ...[10, 15, 20, 25, 30].map(n => span(n, n + 2, 5))));
    const night = await estimate(con, 1);
    for (const n of [10, 15, 20, 25, 30]) expect(night[n]!.booked).toBe(1);
  });

  test('a night that closed and opened again is only an open night', async () => {
    // Unsettled: a cancelled booking and a host changing their mind look the same. Neither leaves a guest there.
    await addRuns(con, days(0, 30));
    await addListing(con, 1, 30, 1, {});
    await con.run(`DELETE FROM airbnb_calendar_status WHERE night_date = DATE '${date(12)}'`);
    await con.run(`INSERT INTO airbnb_calendar_status VALUES
      (1, DATE '${date(12)}', true, 1, DATE '${date(0)}', DATE '${date(3)}'),
      (1, DATE '${date(12)}', false, 1, DATE '${date(3)}', DATE '${date(6)}'),
      (1, DATE '${date(12)}', true, 1, DATE '${date(6)}', NULL)`);
    expect((await estimate(con, 1))[12]).toMatchObject({state: 'available', booked: 0});
  });

  test('what a review leaves of a closing is as likely another guest as not', async () => {
    // Unsettled: it may be the host's, or the same guest's under a wrong stay length.
    await addRuns(con, days(0, 60));
    await addListing(con, 1, 60, 1, span(10, 21, 2));
    await addReviews(con, 1, [[22, 'few-nights']]);
    const night = await estimate(con, 1);
    expect(night[12]!.booked).toBe(STAY_CHANCE.rest);
    expect(night[17]!.booked).toBe(1);
  });

  test('a missing review lowers the chance of a late booking, but not on open nights before a review', async () => {
    // Unsettled: no review came after either night. Counting that for both would be simpler, but it predicts reviews worse.
    await addRuns(con, days(0, 60).filter(d => d < 20 || d > 26));
    await addListing(con, 1, 60, 1, {...Object.fromEntries([3, 6, 9, 12, 15, 18].map(n => [n, n - 2])), 23: 19});
    await addReviews(con, 1, [[4, 'one-night'], [7, 'one-night'], [26, 'one-night']]);
    await con.run(`INSERT INTO airbnb_review_reads VALUES (1, DATE '${date(60)}', 3)`);
    const night = await estimate(con, 1);
    expect(night[24]!.state).toBe('available');
    expect(night[24]!.booked).toBeGreaterThan(night[27]!.booked);
  });

  test('a review books nights that a stay of its length needs, though they were open the day before', async () => {
    // Unsettled: the label may be wrong, or the guest booked on the day.
    await addRuns(con, days(0, 40));
    await addListing(con, 1, 40, 1, {});
    await addReviews(con, 1, [[20, 'about-a-week']]);
    const night = await estimate(con, 1);
    expect(night[13]).toMatchObject({state: 'booked_inferred', booked: 1});
    expect(night[12]!.state).toBe('available');
  });
});
