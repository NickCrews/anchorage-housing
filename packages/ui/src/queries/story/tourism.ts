import { bookedNightCol, type Model } from '@anchorage-housing/booking-model/assumptions';

import type { Query } from '../database';
import { selectedListingsSql, type Selection } from './listings';

export interface VisitorSummary {
  /** Nights booked, over every listing. */
  listingNights: number;
  /** The guests those listings sleep, over the same nights. */
  guestCapacityNights: number;
  peakNight: number;
  peakListings: number;
}

export const visitorSummarySql = (month: string): Query<VisitorSummary> => `
  WITH n AS (
    SELECT n.night_date, l.guest_capacity, n.booked
    FROM est_nights n JOIN est_listings l USING (listing_id)
    WHERE n.month = DATE '${month}' AND n.booked > 0
  ),
  per_night AS (SELECT night_date, sum(booked) AS listings FROM n GROUP BY night_date)
  SELECT (SELECT sum(booked) FROM n)::INT AS "listingNights",
    (SELECT sum(guest_capacity * booked) FROM n)::INT AS "guestCapacityNights",
    arg_max(night_date, listings) AS "peakNight", max(listings)::INT AS "peakListings"
  FROM per_night`;

/** The selected listings booked each night, and the guests they sleep. */
export const guestsByNightSql = (model: Model, selection: Selection): Query<{ night: number; listings: number; capacity: number }> => {
  const booked = `n.${bookedNightCol(model)}`;
  return `
  SELECT n.night_date AS night, sum(${booked})::INT AS listings, sum(l.guest_capacity * ${booked})::INT AS capacity
  FROM est_nights n JOIN est_listings l USING (listing_id)
  WHERE ${booked} > 0 AND ${selectedListingsSql(selection, 'n')}
    AND n.night_date < (SELECT latest_run_date + INTERVAL 90 DAY FROM est_run_dates)
  GROUP BY ALL ORDER BY night`;
};
