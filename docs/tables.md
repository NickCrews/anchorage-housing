# Tables and views

Each table name starts with its source: `airbnb_`, `muni_str_` (the
Municipal Clerk's STR registration layer), `muni_license_` (the Muni's
CityView license pages), `muni_address_` (the Muni's geocoder), or
`property_` (anchorage-property's parcels), `state_` (the State of
Alaska), `curated_` (files a reviewer maintains in `parties/`) or
`derived_` (caches computed from the others). Views have no prefix.

For how the sources fit together, see [methodology.md](methodology.md).

## Join keys

Other projects can join these tables against their own sources, such as a
voter file, on these columns:

- `listing_id`: the id in the listing's Airbnb URL, stable for the life of
  the listing.
- `host_id`: the primary host's Airbnb user id, stable for the life of the
  host account. It is on `listings`; a listing changing hands opens a new
  version. Co-hosts are not recorded. `hosts` keeps each host's name and
  bio, for matching a host to a person elsewhere.
- `registration_id`: the Muni's STR registration id, on `registrations` and
  on every listing that shows one.
- `parcel_id`: the Muni's 11-digit Parcel_ID, on `registrations`,
  `licenses` and `property_parcels`, and on a listing through its
  registration.
- A coordinate: a listing's `location_lat`/`location_lng`, with
  `location_is_exact` saying whether it is exact or jittered; a
  registration's geocoded coordinate.

## From Airbnb

- `airbnb_listing_observations`: one row per listing per scrape date, including
  whether its page was read (`page_fetch_ok`) and a price quote: Airbnb's
  price (`quote_total`) for a stay of `quote_nights` nights from
  `quote_check_in`, the listing's earliest bookable stay that day, and
  `quote_breakdown` its price-detail lines, which show discounts and fees.
  `quote_total` is the sum of the breakdown's items; the oldest rows hold the
  displayed total, rounded to the dollar. A stay Airbnb would not quote has
  its check-in and nights with a NULL total. `price_hint_per_night` and
  `price_nights` are search's price: the nightly rate of a stay of
  `price_nights` nights that Airbnb picks. `registration_text` is the
  listing page's "Registration Details" text as written, which
  `registration_id` is parsed from; it is `''` when the page shows none, and
  NULL when the page was not read or the row is from before it was stored.
- `airbnb_calendar_status`: nightly availability and minimum stay, stored
  change-only with `valid_from`/`valid_to`. The calendar has no prices.
- `airbnb_listing_first_reviews`: one row per listing whose reviews have been read,
  with the date of its oldest review (NULL if it had none). A listing with
  no row has not been read yet.
- `airbnb_listing_photos`: each listing's photo URLs, cover photo first, one row
  each time the photos or the cover photo change. Reordering the other photos
  writes no row. `listing_photos_current` *(view)* has each listing's latest
  set. Photos never open a listing version.
- `airbnb_scrape_runs`: one row per Airbnb scrape, with counts and errors
- `listings` *(view)*: one row per listing version, derived from the
  observations. `listings_active` filters to `is_active`. `host_id` is the
  primary host's Airbnb user id (`airbnb.com/users/show/<host_id>`), stable
  for the life of the host account; a change of host opens a new version.
  Co-hosts are not recorded. `first_available_date_est` is the earlier of
  `first_review_date` and `first_seen_date`: the listing existed on or before
  it. It is an estimate that can only be late: a listing with no reviews from
  before `first_seen_date` looks as new as the day it was first scraped.
  - `listing_type`: how much of a dwelling the listing covers: `entire_home`,
    `private_room`, `shared_room`, `hotel_room` (Airbnb's `Entire home/apt`,
    `Private room`, `Shared room`, `Hotel room`). `building_type`
    (`HOUSE`, `CABIN`, `APARTMENT`, …) describes the place instead; it is
    NULL on observations from before it was read.
  - `guest_capacity` and `beds`: Airbnb's integers. A bunk bed counts as 2.
  - `bedrooms` and `bathrooms`: the listing page's text, as written:
    `2 bedrooms`, `Studio`; `1.5 baths`, `Shared bathroom`, `Half-bath`.
    Private and shared rooms usually have no bedroom line.
  - `claims_exempt`: the listing shows `Exempt` in place of a registration
    id. NULL on a version whose observations are all from before
    `registration_text` was stored.
  - These, like `host_id`, come from the listing page: a change opens a new
    version, and a failed page fetch carries the previous value forward.
- `airbnb_host_observations`: one row per host per scrape date for every host with
  a listing observed that day: the public profile card from the listing page
  (display name, bio, `timeAsHost`), and whether it was read
  (`profile_read_ok`)
- `hosts` *(view)*: one row per host version, derived from
  `airbnb_host_observations` the way `listings` is derived from
  `airbnb_listing_observations`. A name or bio change opens a version; a failed read
  carries the last one forward. `hosting_started_on` is derived from
  `timeAsHost`, which Airbnb reports in whole months, so it can be up to a
  month late.
- `host_listing_portfolios` *(view)*: per host per scrape date, `listings_active` and
  `listings_ever_seen`: each host's Anchorage listing portfolio. Counts only
  listings inside the Municipality, so a host with 2 here and 40 elsewhere
  reads as 2 — their true portfolio is not in this database
  ([#34](https://github.com/NickCrews/anchorage-housing/issues/34)). No threshold marking
  where a casual host ends and a commercial one begins is stored.
- `listings_active_with_host` *(view)*: `listings_active` plus the host's
  name, years hosting, and portfolio counts as of the latest run
- `calendar_current` *(view)*: the current version of each night. Use this
  instead of `airbnb_calendar_status` for "how many listings had calendar
  data that night, and how many of those were available"; it drops the frozen
  future nights of inactive listings

## From the Muni

The Muni's CityView license portal, the Muni's geocoder, and the archived
registration layer the Municipal Clerk published in the
[Short Term Rental Registration Viewer](https://experience.arcgis.com/experience/22b40a78a9fc459e9950a16249b37ed2),
stored as published:

- `muni_license_page_reads`: each visible CityView license page read
  ([example](https://www.muni.org/CityViewPortal/License/Status?licenseId=13923&category=B)),
  of every license type, Short-Term Rentals re-read weekly and others
  monthly: the licensee's own
  `description` of the business ("Provides short term rentals, logistics,
  meeting space and overnight lodging."), `locations`, and every
  certificate `issuances` records, and the `submittals` the licensee filed.
  A location with a `link` comes from the Muni's property records (a parcel
  id, or that record's address); one without is text the registrant typed.
  Keyed by `cityview_license_id`, CityView's internal row id, which fetches
  the page and means nothing outside the portal.
- `muni_license_hidden_reads`: one row per read of a hidden license id, whose
  page says "Invalid License"
- `muni_license_scrape_runs`: one row per license scrape
- `muni_address_geocodes`: one row per license address sent to the Muni's
  geocoder: its `matched_address`, coordinate and `community_council`, all
  NULL when the geocoder could not place it, plus its best candidate's
  `score` and `match_type`
- `muni_str_registration_observations`: one row per registration per registry
  run, an archive: the layer answers only with a token, so nothing writes it.
  The Muni published only active registrations, so a registration missing
  from a run had lapsed or been withdrawn. `registered_address` is the address
  on the license: a Muni property record's address, or the registrant's typed
  text. `geocoded_address`, the coordinate, `community_council` and
  `parcel_type` are the Muni's derivations from it. `BusinessName` was the
  string `'None'` when none was given, and an address the geocoder could not
  match has `geocoded_address` `'Incomplete address provided. No Match.'`
  and a placeholder coordinate; both are stored as published and cleaned in
  `registrations`.
- `muni_str_registry_runs`: one row per registry run, an archive
- `licenses` *(view)*: one row per license with a visible page, of every
  type: its latest page read, `first_read_date`, `last_read_date`, and
  `is_active` (its most recent issuance is Active or Issued). `address` is
  the page's Address location (a property record's address), else the first
  location that is not a parcel id, usually the licensee's typed text.
  `parcel_id` is set when the page names exactly one parcel, and
  `parcel_type` and `parcel_living_units` are that parcel's `parcel_type`
  and `total_living_units` in `property_parcels`. The geocoded coordinate and
  `community_council` are the geocoder's match for `address`, NULL when it
  has none or has not been asked yet. An id whose latest read is hidden is
  left out.
- `registrations` *(view)*: one row per STR Certificate number on a
  Short-Term Rentals license in `licenses`, plus the registrations only the
  archived layer holds.
  - `status`, `issued_date`, `expires_date` and `is_active` come from the
    STR Certificate issuance; `is_active` means its status is `Active`
    or `Issued`.
    `registrations_active` filters to it.
  - `business_name` (NULL for the layer's `'None'`), `registered_address`
    (the license's `address`), `parcel_id` and the `license_*` columns come
    from the license's latest page read. `first_seen_date` and
    `last_seen_date` are the first and latest page reads showing the number.
  - The geocoded coordinate and `community_council` are the license's own
    when the geocoder matched its address, else the archived layer's; one
    row never mixes the two. They are NULL where the layer's geocoder found
    no match.
  - `parcel_type` is the license's parcel's in `property_parcels`
    (`RESIDENTIAL`, `CONDO`, `APARTMENT`, ...), NULL when the parcel is not
    there. `layer_parcel_type` is the archived layer's `ParcelType`
    (`Residential`, `Commercial`).
  - `submitted_date` comes from the archived layer alone.
  - `airbnb_listings_active` counts the active Airbnb listings showing the
    id.
  - A registration only the archive holds keeps its layer row, with
    `is_active` false and NULL `license_*` columns. A registration whose
    license page goes hidden drops out unless the archive holds it.

## From anchorage-property

- `property_parcels`: one row per parcel, copied whole from
  [anchorage-property](https://github.com/NickCrews/anchorage-property)'s
  current parcels by each parcel scrape: `parcel_address`, `parcel_type`
  (`RESIDENTIAL`, `CONDO`, ...), `total_living_units`, `land_use`,
  `zoning_district`, the parcel's centroid, `valid_from`, when
  anchorage-property last saw it change, the owner of record and mailing
  address (`owner_name`, `owner_address`, `owner_city`, `owner_state`,
  `owner_zip`), `exemption_types_all` (`OWNERS PRIMARY RESIDENCE`, ...) and
  `appraised_total_value`. No history; that stays in anchorage-property.
  Join on `parcel_id` from `licenses`, `registrations` or
  `listings_active_with_registration.registration_parcel_id`.
- `property_parcel_scrape_runs`: one row per parcel scrape, with the
  anchorage-property ingest run it copied

## From the State of Alaska

- `state_business_licenses`: every active Alaska business license, from the
  Division of Corporations' public business license map layer, replaced
  whole by each scrape: `license_number`, `owners` (the licensee),
  `business_name` (the trade name), `status`, issue, renew and expiry dates,
  the physical and mailing address, `community_name` and the location. The
  layer does not name an LLC's members. No history.
- `state_business_license_scrape_runs`: one row per scrape.

## Curated

Loaded from `parties/` by `pnpm parties load`, replaced whole each time.
The files are the record; see [CONTRIBUTING.md](../CONTRIBUTING.md#parties).

- `curated_parties`: `party_id`, `kind` (`person`, `people`, `company`,
  `trust`, `government`, `nonprofit`, `none`), `name`, `note`.
- `curated_party_decisions`: the decision log. `seq` is the line order,
  `name_key` and `address_key` the evidence key (an empty `address_key`:
  the name at any address), `verdict` `is` or `is_not`, `party_id`,
  `decided_on`, `decided_by`, an example of the raw name and address, `note`.
- `curated_party_relations`: `party_id` `relation` `other_party_id`, with
  `verdict`, `decided_on`, `decided_by`, `note`.
- `curated_mail_drops`: address keys that do not tie names together.
- `curated_load_runs`: one row per load, with the git commit of `parties/`.
- `derived_name_keys`, `derived_address_keys`: the keys of every name and
  address in the sources, refreshed on each connection. The views compute
  any key missing from them, so a stale cache is slower, not wrong.

## Parties

- `party_mentions` *(view)*: one row per name in a source: `source`,
  `record_key` (the parcel, registration, license or host id), `role`
  (`owner`, `registrant`, `licensee`, `trade_name`, `host`), the raw `name`
  and `address`, `name_key`, `address_key`, `str_active` (the record has an
  active STR), `community_council`, `parcel_id`.
- `party_mentions_resolved` *(view)*: `party_mentions` with `status`
  (`linked`, `conflict`, `not_a_party`, `unlinked`), `party_id`,
  `conflict_party_ids` and `linked_by` (`name_and_address` or `name`).
- `party_decisions` *(view)*: the decision in force for each evidence key
  and party.
- `party_decisions_unmatched` *(view)*: decisions no mention has the key of.
- `party_relations` *(view)*: the relations in force.
- `party_groups` *(view)*: each party's `group_id`, the lowest party id it
  reaches through `member_of` and `trustee_of`.
- `parties` *(view)*: one row per party: kind, name, group, mention counts,
  roles, example names, mailing places, whether any mail goes outside
  Alaska, parcels and living units owned, STR parcels, homeowner-exemption
  addresses, listings on owned parcels, listings hosted, owner parties
  hosted for, active registrations, state business licenses.
- `party_group_holdings` *(view)*: the same totals by party group.
- `listings_active_with_parties` *(view)*: each active listing with its
  host's, registrant's and parcel owner's party.
- `party_unlinked_keys` *(view)*: evidence keys no decision covers, with
  `priority` (STR mentions first).
- `party_link_proposals` *(view)*: for each unlinked key, the parties it
  may be, by `rule`: `same_name`, `same_address` (with `shares_word`),
  `owner_of_hosted`, or `new` with `related_keys`.
- `party_mail_drop_proposals` *(view)*: addresses used by many surnames.
- `party_linkage_stats` *(view)*: linked, conflicting and unlinked
  mentions by source and role.

## Across sources

- `listings_active_with_registration` *(view)*: `listings_active` plus
  the registration matching `registration_id`, as `registration_*`
  columns: active or not, business name, address, parcel id and type,
  community council, issue and expiry dates, the license description, and
  how many active listings cite it. `registration_found` is false when the
  listing shows no id, claims an exemption, or shows an id not in the
  registry, which includes ids issued since the last license scrape. See
  [methodology.md](methodology.md#how-a-listing-gets-an-address-a-parcel-and-an-owner).
- `source_freshness` *(view)*: one row per upstream source (`airbnb`,
  `muni_licenses`, `property_parcels`, `state_business_licenses`) with the
  date and finish time of its latest successful run. Each source runs on its own schedule, so the dates
  differ.
