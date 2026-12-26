import {expect, test} from 'vitest';

import {CASE_FIRST_LOOK, CASE_NIGHTS, CASES, lateChance} from '../src/cases.ts';
import {addListing, addReviews, addRuns, emptyCalendars, estimate} from './calendar.ts';

// A settled case is counted as we want. The others record what the estimates do today, right or wrong.
test.each(CASES.map(c => ({...c, claim: c.settled ? 'as we want' : 'today, unsettled'})))('$title counts as shown ($claim)', async c => {
  const con = await emptyCalendars();
  try {
    const missed = (day: number) => c.missed !== undefined && day >= c.missed.from && day < c.missed.from + c.missed.nights;
    const looks = Array.from({length: CASE_NIGHTS + 2 - CASE_FIRST_LOOK}, (_, i) => CASE_FIRST_LOOK + i).filter(day => !missed(day));
    await addRuns(con, looks);
    const closed = Object.fromEntries(c.closings.flatMap(({from, nights, seenOn}) => Array.from({length: nights}, (_, i) => [from + i, seenOn ?? CASE_FIRST_LOOK])));
    for (const {seenOn} of c.closings) expect(seenOn === null || looks.includes(seenOn)).toBe(true);
    await addListing(con, 1, CASE_NIGHTS, c.minNights, closed, CASE_FIRST_LOOK);
    await addReviews(con, 1, c.reviews.map(r => [r.checkout, r.length]));

    const night = await estimate(con, 1);
    const counted = new Map(c.counted.flatMap(({from, nights, chance}) => Array.from({length: nights}, (_, i) => [from + i, chance] as const)));
    for (let n = 1; n <= CASE_NIGHTS; n++) {
      const chance = counted.get(n);
      if (chance === undefined) {
        expect(night[n]!.state).toBe('available');
        expect(night[n]!.booked, `night ${n}`).toBeCloseTo(lateChance(c), 3);
      } else expect(night[n]!.booked, `night ${n}`).toBeCloseTo(chance);
    }
  } finally {
    con.closeSync();
  }
});

test.each(CASES)('every story of $title fits what was seen', c => {
  const closed = new Set(c.closings.flatMap(({from, nights}) => Array.from({length: nights}, (_, i) => from + i)));
  for (const {spans} of c.stories) {
    const told = new Map(spans.flatMap(({from, nights, who}) => Array.from({length: nights}, (_, i) => [from + i, who] as const)));
    // Something happened on every closed night, and on an open one only a guest we could not have seen.
    for (const n of closed) expect(told.has(n), `night ${n}`).toBe(true);
    for (const [n, who] of told) if (!closed.has(n)) expect(who).toBe('guest');
    // Each review ends a guest's stay.
    for (const {checkout} of c.reviews) expect(spans.some(s => s.who === 'guest' && s.from + s.nights === checkout)).toBe(true);
  }
});
