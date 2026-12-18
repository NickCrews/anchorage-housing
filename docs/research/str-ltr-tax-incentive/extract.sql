-- Writes the CSVs in public/ that notebook.py reads.
--
-- Run from this directory against the published database:
--   gh release download latest-data --repo NickCrews/anchorage-housing -O /tmp/anchorage_housing.duckdb
--   duckdb -readonly /tmp/anchorage_housing.duckdb < extract.sql
--
-- Girdwood is every parcel in a Girdwood zoning district (Title 21 chapter 9,
-- districts starting with G). That matches the Girdwood Valley Service Area
-- closely; parcels outside the valley's zoning (Crow Creek mining claims,
-- Seward Highway land) are left out.
--
-- No owner names or street addresses are written. Parcel ids are kept so a
-- row can be checked against the Muni's property records.

-- Girdwood parcels -----------------------------------------------------------

CREATE TEMP TABLE g_parcels AS
SELECT
  parcel_id,
  parcel_type,
  land_use,
  coalesce(total_living_units, 0) AS living_units,
  coalesce(appraised_total_value, 0) AS appraised_value,
  coalesce(exemption_types_all, '') AS exemptions,
  CASE
    WHEN owner_name IS NULL THEN 'Unknown'
    WHEN upper(trim(owner_state)) = 'AK' AND upper(trim(owner_city)) = 'GIRDWOOD' THEN 'Girdwood'
    WHEN upper(trim(owner_state)) = 'AK' AND upper(trim(owner_city)) IN
      ('ANCHORAGE', 'EAGLE RIVER', 'CHUGIAK', 'INDIAN', 'JBER', 'ELMENDORF AFB',
       'FORT RICHARDSON', 'PETERS CREEK') THEN 'Rest of the Muni'
    WHEN upper(trim(owner_state)) = 'AK' THEN 'Elsewhere in Alaska'
    ELSE 'Outside Alaska'
  END AS owner_mailing,
  CASE
    WHEN owner_name IS NULL THEN 'Unknown'
    WHEN regexp_matches(owner_name, '\b(LLC|L L C|INC|CORP|CORPORATION|CO|COMPANY|LP|LLP|LTD|PARTNERS|PARTNERSHIP|HOLDINGS|PROPERTIES|ENTERPRISES|INVESTMENTS|ASSN|ASSOCIATION|GROUP)\b') THEN 'Company'
    WHEN regexp_matches(owner_name, '\b(TRUST|TRST|TR|TRUSTEE|TRUSTEES|REVOCABLE|LIVING TR)\b') THEN 'Trust'
    ELSE 'Individual'
  END AS owner_kind
FROM property_parcels
WHERE zoning_district LIKE 'G%';

COPY (
  SELECT
    parcel_id,
    parcel_type,
    land_use,
    living_units,
    appraised_value,
    exemptions ILIKE '%OWNERS PRIMARY RESIDENCE%' AS owner_occupied,
    -- Owned by a government, nonprofit, church or HOA: wholly exempt.
    regexp_matches(exemptions, 'MOA OWNED|STATE OWNED|FEDERALLY OWNED|NON-PROFIT|CHARITABLE|RELIGIOUS|COMMON AREA|SUBDIVISION|CONDO DEVL') AS fully_exempt,
    exemptions ILIKE '%SENIOR%' AS senior_exemption,
    exemptions ILIKE '%VET%' AS veteran_exemption,
    owner_mailing,
    owner_kind
  FROM g_parcels
  ORDER BY parcel_id
) TO 'public/parcels.csv' (HEADER);

-- Registrations ----------------------------------------------------------------

COPY (
  SELECT
    r.registration_id,
    r.parcel_id,
    r.issued_date,
    r.airbnb_listings_active
  FROM registrations_active r
  SEMI JOIN g_parcels p USING (parcel_id)
  ORDER BY r.registration_id
) TO 'public/registrations.csv' (HEADER);

-- Listings ------------------------------------------------------------------------
-- Active listings whose registration is on a Girdwood parcel, plus listings
-- with no matching registration whose pin is in the Girdwood valley.

CREATE TEMP TABLE g_listings AS
SELECT
  l.listing_id,
  nullif(l.registration_id, '') AS registration_id,
  r.parcel_id,
  l.listing_type,
  CASE
    WHEN l.bedrooms ILIKE 'studio%' THEN 0
    ELSE try_cast(regexp_extract(l.bedrooms, '^(\d+)', 1) AS INTEGER)
  END AS bedrooms,
  l.guest_capacity,
  l.host_id,
  l.first_available_date_est
FROM listings_active l
LEFT JOIN registrations r USING (registration_id)
LEFT JOIN g_parcels p ON p.parcel_id = r.parcel_id
WHERE p.parcel_id IS NOT NULL
   OR (r.parcel_id IS NULL
       AND l.location_lat BETWEEN 60.90 AND 61.05
       AND l.location_lng BETWEEN -149.25 AND -149.00);

COPY (SELECT * FROM g_listings ORDER BY listing_id) TO 'public/listings.csv' (HEADER);

-- Listing-months ----------------------------------------------------------------
-- The calendar estimate the story site uses (packages/ui/src/model/estimates.ts):
-- a night's state is the last one read before the night; a not-available run
-- longer than 14 nights is blocked (owner, season, tenant), shorter runs are
-- booked; a booked night is "observed" when an earlier read saw it open.
-- Each listing-month is priced at the median quote whose check-in falls in
-- the month, else the listing's median quote. Quotes are the nightly rate
-- before cleaning fees and taxes.

CREATE TEMP TABLE g_nights AS
WITH before_night AS (
  SELECT c.listing_id, c.night_date, c.available, c.valid_from
  FROM airbnb_calendar_status c
  SEMI JOIN g_listings USING (listing_id)
  WHERE c.valid_from < c.night_date
),
last_state AS (
  SELECT listing_id, night_date, available,
    bool_or(available) OVER (PARTITION BY listing_id, night_date) AS ever_available
  FROM before_night
  QUALIFY row_number() OVER (PARTITION BY listing_id, night_date ORDER BY valid_from DESC) = 1
),
kept AS (
  SELECT s.* FROM last_state s SEMI JOIN calendar_current c USING (listing_id, night_date)
),
grouped AS (
  SELECT *,
    night_date - CAST(row_number() OVER (PARTITION BY listing_id, available ORDER BY night_date) AS INTEGER) AS run_key
  FROM kept
),
sized AS (
  SELECT *, count(*) OVER (PARTITION BY listing_id, available, run_key) AS run_nights
  FROM grouped
)
SELECT
  listing_id,
  night_date,
  CAST(date_trunc('month', night_date) AS DATE) AS month,
  night_date < (SELECT max(scrape_date) FROM airbnb_scrape_runs) AS is_past,
  CASE
    WHEN available THEN 'available'
    WHEN run_nights > 14 THEN 'blocked'
    WHEN ever_available THEN 'booked_observed'
    ELSE 'booked_inferred'
  END AS state
FROM sized;

CREATE TEMP TABLE g_quotes AS
SELECT
  listing_id,
  CAST(date_trunc('month', quote_check_in) AS DATE) AS month,
  quote_total / quote_nights AS nightly
FROM airbnb_listing_observations
SEMI JOIN g_listings USING (listing_id)
WHERE quote_total IS NOT NULL AND quote_nights > 0;

COPY (
  WITH counts AS (
    SELECT
      listing_id,
      month,
      count(*) FILTER (WHERE is_past) AS past_nights,
      count(*) AS nights,
      count(*) FILTER (WHERE state = 'available') AS available,
      count(*) FILTER (WHERE state = 'blocked') AS blocked,
      count(*) FILTER (WHERE state = 'booked_observed') AS booked_observed,
      count(*) FILTER (WHERE state = 'booked_inferred') AS booked_inferred
    FROM g_nights
    GROUP BY ALL
  ),
  month_rate AS (
    SELECT listing_id, month, median(nightly) AS nightly_rate, count(*) AS quotes
    FROM g_quotes GROUP BY ALL
  ),
  listing_rate AS (
    SELECT listing_id, median(nightly) AS nightly_rate FROM g_quotes GROUP BY ALL
  )
  SELECT
    c.*,
    round(coalesce(m.nightly_rate, l.nightly_rate), 2) AS nightly_rate,
    m.nightly_rate IS NOT NULL AS rate_from_month
  FROM counts c
  LEFT JOIN month_rate m USING (listing_id, month)
  LEFT JOIN listing_rate l USING (listing_id)
  ORDER BY listing_id, month
) TO 'public/listing_months.csv' (HEADER);

-- When the data was read -----------------------------------------------------------

COPY (
  SELECT
    (SELECT min(scrape_date) FROM airbnb_scrape_runs) AS first_scrape_date,
    (SELECT max(scrape_date) FROM airbnb_scrape_runs) AS latest_scrape_date,
    (SELECT max(scrape_date) FROM property_parcels) AS parcels_scrape_date
) TO 'public/meta.csv' (HEADER);
