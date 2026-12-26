import {DuckDBInstance, type DuckDBConnection} from '@duckdb/node-api';

import {LATE_STATEMENTS, NIGHT_STATEMENTS, NIGHTS_VIEW, STATES_VIEW} from '../src/nights.ts';

const DAY = 86_400_000;
const START = Date.UTC(2026, 0, 1);
export const date = (day: number) => new Date(START + day * DAY).toISOString().slice(0, 10);

/** An empty database with the source tables the statements read. */
export async function emptyCalendars(): Promise<DuckDBConnection> {
  const con = await (await DuckDBInstance.create(':memory:')).connect();
  await con.run(`
    CREATE TABLE airbnb_scrape_runs (scrape_date DATE);
    CREATE TABLE airbnb_calendar_status (listing_id BIGINT, night_date DATE, available BOOLEAN, min_nights INTEGER, valid_from DATE, valid_to DATE);
    CREATE TABLE airbnb_reviews (review_id BIGINT, listing_id BIGINT, created_at TIMESTAMP, stay_length VARCHAR);
    CREATE TABLE airbnb_review_reads (listing_id BIGINT, scrape_date DATE, review_count INTEGER);
    CREATE VIEW calendar_current AS SELECT DISTINCT listing_id, night_date FROM airbnb_calendar_status;`);
  return con;
}

/** Runs on `days`, counted from an arbitrary first. */
export async function addRuns(con: DuckDBConnection, days: number[]) {
  await con.run(`INSERT INTO airbnb_scrape_runs VALUES ${days.map(d => `(DATE '${date(d)}')`).join(', ')}`);
  await con.run(`CREATE TABLE est_run_dates AS SELECT min(scrape_date) AS first_run_date, max(scrape_date) AS latest_run_date FROM airbnb_scrape_runs`);
}

/** A listing's nights 1 to `nights`, open from the run on `first` but for those `closed` says closed from a run's day on. */
export async function addListing(con: DuckDBConnection, id: number, nights: number, minNights: number, closed: Record<number, number>, first = 0) {
  const rows: string[] = [];
  const row = (night: number, available: boolean, from: number, to: number | null) =>
    rows.push(`(${id}, DATE '${date(night)}', ${available}, ${minNights}, DATE '${date(from)}', ${to === null ? 'NULL' : `DATE '${date(to)}'`})`);
  for (let night = 1; night <= nights; night++) {
    const on = closed[night];
    if (on === undefined) row(night, true, first, null);
    else {
      if (on > first) row(night, true, first, on);
      row(night, false, on, null);
    }
  }
  await con.run(`INSERT INTO airbnb_calendar_status VALUES ${rows.join(', ')}`);
}

/** A listing's reviews, by the day each was posted. */
export async function addReviews(con: DuckDBConnection, id: number, posted: [day: number, length: string | null][]) {
  // 20:00 UTC is still the same day in Anchorage.
  for (const [day, length] of posted) await con.run(`INSERT INTO airbnb_reviews VALUES (${id * 1000 + day}, ${id}, TIMESTAMP '${date(day)} 20:00', ${length === null ? 'NULL' : `'${length}'`})`);
}

/** What the statements make of each night of a listing, by its number. */
export async function estimate(con: DuckDBConnection, id: number) {
  for (const [, sql] of NIGHT_STATEMENTS) await con.run(sql);
  await con.run(STATES_VIEW);
  for (const [, sql] of LATE_STATEMENTS) await con.run(sql);
  await con.run(NIGHTS_VIEW);
  const rows = (await con.runAndReadAll(`SELECT (night_date - DATE '${date(0)}')::INTEGER AS night, state, booked, booked_low, booked_high, offered, price_share FROM est_nights WHERE listing_id = ${id} ORDER BY night`)).getRowObjects();
  return Object.fromEntries(rows.map(r => [Number(r.night), {state: String(r.state), booked: Number(r.booked), low: Number(r.booked_low), high: Number(r.booked_high), offered: Number(r.offered), priceShare: Number(r.price_share)}]));
}
