# Tables and views

Each table name starts with its source: `airbnb_`, `muni_str_` (the
Municipal Clerk's STR registration layer), `muni_license_` (the Muni's
CityView license pages), `muni_address_` (the Muni's geocoder),
`muni_permit_` (Development Services' monthly permit reports),
`property_` (anchorage-property's parcels), `facebook_` (Facebook housing
posts), `hud_` (HUD's Fair Market Rents), `state_` (the State of
Alaska), `curated_` (files maintained by hand in `curated/`), `dwelling_`
(what the dwelling rules wrote) or `derived_` (caches computed from the
others). Views have no source prefix.

For how the sources fit together, see [methodology.md](methodology.md).

## Join keys

Other projects can join these tables against their own sources on these
columns:

- `listing_id`: the id in the listing's Airbnb URL, stable for the life of
  the listing.
- `host_id`: the primary host's Airbnb user id, stable for the life of the
  host account. It is on `listings`; a listing changing hands opens a new
  version. `hosts` keeps each host's name and
  bio, for matching a host to a person elsewhere.
- `host_profile_id`: the id in a host's or co-host's Airbnb profile address
  (`airbnb.com/users/profile/<host_profile_id>`), on `listing_cohosts` and
  `host_profiles`. A different number from the same person's `host_id`, and
  the only one Airbnb gives for a co-host. `host_profiles` maps one to the other.
- `registration_id`: the Muni's STR registration id, on `registrations` and
  on every listing that shows one.
- `parcel_id`: the Muni's 11-digit Parcel_ID, on `registrations`,
  `licenses`, `muni_permits` and `property_parcels`, and on a listing
  through its registration.
- A coordinate: a listing's `location_lat`/`location_lng`, with
  `location_is_exact` saying whether it is exact or jittered; a
  registration's geocoded coordinate.
- `dwelling_id`: a dwelling, on `dwellings` and the `dwelling_` views. It
  never changes; `dwelling_redirects` says where a merged or emptied one went.
- `entity_id`: a person or organization, on `entities` and the `entity_` views.
- `voter_id`: the Division of Elections' number for a voter, on `state_voters`.
- `entity_number`: a company's State filing, on `state_entities`.
- `post_occurrence_id`, `facebook_id` and `url`: a Facebook post
  occurrence's ids and link.

## From Airbnb

- `airbnb_listing_observations`: one row per listing per scrape date, including
  whether its page was read (`page_fetch_ok`) and a price quote: Airbnb's
  price (`quote_total`) for a stay of `quote_nights` nights from
  `quote_check_in`, the listing's earliest bookable stay that day, and
  `quote_breakdown` its price-detail lines, which show discounts and fees.
  `quote_total` is the sum of the breakdown's items; the oldest rows hold the
  displayed total, rounded to the dollar. Airbnb prices stays of about a month
  or more by the month: when the breakdown has an "Average monthly price",
  `quote_total` is for a month, not for `quote_nights`. A stay Airbnb would not quote has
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
- `airbnb_reviews`: one row per review read, with `created_at`, when the guest
  posted it in UTC, and `stay_length`, Airbnb's label for how long they stayed
  (`one-night`, `few-nights`, `about-a-week`, `over-a-week`; NULL when Airbnb labels
  the kind of trip instead). A review is usually posted on the day of
  checkout. The text, rating and reviewer are not collected. Listings with many
  reviews may lack their older ones.
- `airbnb_review_reads`: one row per listing per scrape date its reviews were
  read, about weekly, with its `review_count` that day. Search's own count, on
  `airbnb_listing_observations`, is NULL once Airbnb stopped sending it.
- `airbnb_listing_photos`: each listing's photo URLs, cover photo first, one row
  each time the photos or the cover photo change. Reordering the other photos
  writes no row. `listing_photos_current` *(view)* has each listing's latest
  set. Photos never open a listing version.
- `airbnb_scrape_runs`: one row per Airbnb scrape, with counts and errors
- `listings` *(view)*: one row per listing version, derived from the
  observations. `listings_active` filters to `is_active`. `host_id` is the
  primary host's Airbnb user id (`airbnb.com/users/show/<host_id>`), stable
  for the life of the host account; a change of host opens a new version.
  Co-hosts are in `listing_cohosts`; a change of them opens no version.
  `first_available_date_est` is the earlier of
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
  `listings_ever_seen`: the Anchorage listing portfolio each host is
  the primary host of, over the whole archive. Counts only
  listings inside the Muni, so a host with 2 here and 40 elsewhere
  reads as 2 — their true portfolio is not in this database. No threshold marking
  where a casual host ends and a commercial one begins is stored.
- `listings_active_with_host` *(view)*: `listings_active` plus the host's
  name, years hosting, and portfolio counts as of the latest run, and
  `most_listings_managed`: the active listings of whichever of its host and
  co-hosts has the most, hosted and co-hosted
- `listing_cohosts` *(view)*: one row per listing and co-host, as the listing's
  page last named them: `host_profile_id`, `name`, and their `host_id` if they
  are also a listing's primary host. Earlier days' co-hosts are in
  `airbnb_listing_observations.cohosts`, which is `[]` for a listing with none
  and NULL where they were not read.
- `host_profiles` *(view)*: one row per host or co-host, with how many active
  listings they are the primary host of (`listings_hosted`), co-host
  (`listings_cohosted`), and both (`listings_managed`).
- `host_profile_portfolios` *(view)*: those three counts per host or co-host per
  scrape date, from the first that read co-hosts. A count of managed listings
  added across people has a listing once for each of its host and co-hosts.
- `calendar_current` *(view)*: the current version of each night. Use this
  instead of `airbnb_calendar_status` for "how many listings had calendar
  data that night, and how many of those were available"; it drops the frozen
  future nights of inactive listings
- `latest_scrape_date` *(view)*: the date of the latest completed Airbnb
  scrape, which `is_active` is measured from
- `listing_versions`, `listing_activity`, `host_versions`, `host_activity`
  *(views)*: the steps `listings` and `hosts` are built from; query those
  instead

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
- `latest_registry_date` *(view)*: the date of the latest completed license
  scrape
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

## Building permits

Development Services publishes a
[report](https://www.muni.org/departments/public_works_infrastructure/development_services/permits_inspections/permit_activity_reports.php)
each month listing every building permit it processed, from January 2019.
Its header says "Issued:", but a permit is listed in the month it was
processed and is often issued weeks later. The
Muni's page lacks February and April 2020 and October to December 2023.
The tables are empty until a permit scrape gets past muni.org's
[Cloudflare challenge](scraping-cloudflare.md). Stored as printed:

- `muni_permits`: one row per line of a month's report: `period_start`
  (the month), `permit_id`, `application` (the section:
  `Commercial`, `Residential` or `Other`), `work_type` (`BldgNew`,
  `BldgAlter`, `BldgAdd`, `Reroof`, `Deck`, `Demolition`, `ChangeUse`,
  `Fire`, ...), `issued_to` (a contractor or the owner), `address`,
  `parcel_id`, `units`, `legal` and `valuation` (dollars, as declared on
  the application). Renovations are the `BldgAlter`, `BldgAdd`, `Reroof`,
  `Deck`, `QuakeRep` and `FireRehab` rows. `units` is the dwellings a new
  building adds on the Residential lines, with a few 0s and some square
  footage. On Commercial lines, where apartment buildings are, it is
  blank from December 2022 on. It is negative on some demolitions. Most mechanical, electrical and plumbing permits are not
  in the reports. A month's rows come from its newest stored report; four
  months print one permit twice, so `line` and not `permit_id` keys a
  month.
- `muni_permit_reports`: one row per report file read, with the report's
  own `total_records` and `total_valuation`. A report is read once per URL;
  a re-upload has a new URL and replaces its month's rows.
- `muni_permit_scrape_runs`: one row per permit scrape

## From anchorage-property

- `property_parcels`: one row per parcel, copied whole from
  [anchorage-property](https://github.com/NickCrews/anchorage-property)'s
  current parcels by each parcel scrape: `parcel_address`, `parcel_type`
  (`RESIDENTIAL`, `CONDO`, ...), `total_living_units`, `land_use`,
  `zoning_district`, the parcel's centroid, `valid_from`, when
  anchorage-property last saw it change, the owner of record and mailing
  address (`owner_name`, `owner_address`, `owner_city`, `owner_state`,
  `owner_zip`), `exemption_types_all` (`OWNERS PRIMARY RESIDENCE`, ...),
  `appraised_total_value`, `community_council`, the council whose polygon
  holds the centroid (NULL for the few parcels outside every council), and
  `geom_wkb`, the parcel's outline as WKB in EPSG:4326 (read it with the
  spatial extension's `ST_GeomFromWKB`; every condo unit in a building has
  the building lot's outline). Leave `geom_wkb` out of a `SELECT *`. No
  history; that stays in anchorage-property.
  Join on `parcel_id` from `licenses`, `registrations` or
  `listings_active_with_registration.registration_parcel_id`.
- `property_parcel_scrape_runs`: one row per parcel scrape, with the
  anchorage-property ingest run it copied

## From the State of Alaska

From the Division of Corporations, Business and Professional Licensing's
database downloads, each replaced whole by every scrape. No history.

- `state_business_licenses`: every active Alaska business license, wherever
  the business is: `license_number`, `owners` (the licensee: a person,
  people separated by `;`, or a company), `business_name` (the trade name),
  `status`, issue, renew and expiry dates, `has_telemedicine`, and the
  physical and mailing addresses. No entity number; a company licensee's
  name usually matches `state_entities.legal_name`.
- `state_entities`: every registered corporation, LLC, partnership,
  nonprofit and business name: `entity_number`, `entity_type`,
  `legal_name`, `assumed_name`, `status`, formation and expiration dates,
  `home_state`, `registered_agent`, and the entity's and its agent's
  mailing and physical addresses.
- `state_entity_officials`: one row per official and title of an entity
  (member, manager, officer, director, partner, shareholder) and per
  registered agent (`official_title = 'Registered Agent'`):
  `parent_entity_number` (joins `state_entities.entity_number`),
  `official_last_or_entity_name`, `official_first_name`, and
  `official_entity_number` for some officials that are themselves entities.
- `state_scrape_runs`: one row per scrape, with
  `newest_license_issue_date`, the best sign of how current the downloads
  are.

From the Division of Elections:

- `state_voters`: every registered voter in the statewide voter list the
  Division of Elections provides, every column, replaced whole by each load:
  `voter_id` (the Division's number), name, `party`, `district_precinct`,
  registration dates, residence address (`PRIVATE` when confidential),
  mailing address, `gender`, `vote_history` (a list, most recent first) and
  `list_date`. See
  [`packages/voters-scraper/README.md`](../packages/voters-scraper/README.md).
- `state_voter_list_loads`: one row per load, with the file name and list
  date.

## From HUD

- `hud_fair_market_rents`: HUD's Fair Market Rents for every borough and
  census area in Alaska, one row per (`fiscal_year`, `county_fips`,
  `bedrooms`), FY2017 on: `county_name`, `fmr_area_code` and `fmr_area_name`
  (the metro area for a borough in one, otherwise the borough itself), and
  `fair_market_rent` in dollars a month. A fiscal year's rows are replaced
  each time it is scraped. See
  [`packages/hud-scraper/README.md`](../packages/hud-scraper/README.md).
- `hud_scrape_runs`: one row per scrape.

## From Facebook

Housing posts in Facebook groups and Marketplace, from private export
bundles that are never published
([facebook-export](../packages/facebook-export/README.md)). The Facebook
import ([facebook-import](../packages/facebook-import/README.md)) rebuilds
these tables whole from every bundle on each run, with no names, photos,
contact details or post text. What a column holds is what the parser read
from the text, with its confidence; nothing here is cleaned up for a model.

- `facebook_post_occurrences`: one row per post occurrence, a post as
  seen in one group or one Marketplace search, so a post shared to three
  groups is three rows. `surface` is `group` or `marketplace`, `media_type` is
  `text`, `share`, `photo`, `video` or `link`, and `fetch_window_id` names
  the pass it is attributed to. The author is left out. The text is
  `text_key` and `normalized_text_key`: hashes that are equal for the same
  text, and for the same text up to case, digits, spacing and punctuation (a
  repost). `body_source` says where the text came from
  (`api`, `browser` or `ocr`); when the export later recovered text the
  fetch did not return, `recovered_by` names the recovery row whose text
  was read. `housing_probability` is the parser's probability that the post
  is about housing at all, and `parser` names the parser and its version.
- `facebook_offers`: one row per offer in a post, keyed by
  (`post_occurrence_id`, `offer_index`). `offer_kind` is `for_rent`,
  `room_for_rent`, `for_sale`, `wanted_to_rent` or `wanted_to_buy`;
  `building_kind` is `house`, `apartment`, `condo`, `townhouse`,
  `multiplex`, `manufactured_home`, `cabin`, `land` or `other`. `bedrooms`,
  `bathrooms`, `sqft`, `address`, `furnished` and `utilities_included` are
  NULL when the post does not say. Each read value has a `_confidence`
  from 0 to 1. `address` is only published on `for_rent` and `for_sale`
  offers. `place_hint` is a named place ("Spenard", "Eagle River") when the
  post gives one.
- `facebook_offer_prices`: every dollar amount in an offer, with its
  `role` (`rent`, `sale`, `deposit`, `budget`) and, for rent, its `period`.
- `facebook_offer_excerpts`: for each value in an offer (`field`), the text
  it was read from, at most 40 characters, with every run of 7 or more
  digits replaced by `#`.
- `facebook_post_classifications`: for each question the parser asked of a
  post (`is_housing`, `offer_kind`), its probability for each answer.
- `facebook_groups`: each group read, with its name, size, and the place it
  says it covers (`place_hint`).
- `facebook_fetch_windows`: each pass over a stretch of a group or search,
  with its dates and why it stopped; a window that stopped early read some
  of its posts and not others. A pass with `keyword` set read only the
  group's posts matching it. `posts_returned` counts the posts Facebook
  gave the pass, and `occurrences_kept` the rows of `facebook_post_occurrences`
  attributed to it: a post several keyword passes returned is attributed
  to one.
- `facebook_import_runs`: one row per Facebook import, with the bundles
  and parser used and counts.
- `facebook_offers_located` *(view)*: `facebook_offers` plus the post's
  ids, dates and group, the group's place, the Muni geocoder's match for
  the offer's address (`geocoded_lat`, `geocoded_lng`,
  `community_council`), and `parcel_id` with the parcel's type and
  appraised value when exactly one parcel in `property_parcels` has the
  matched address.

## Curated

Loaded from `curated/entities/` by `pnpm entities load`, replaced whole each time.
The files are the record; see [CONTRIBUTING.md](../CONTRIBUTING.md#entities).

- `curated_entities`: `entity_id`, `kind` (`person`, `company`, `trust`,
  `government`, `nonprofit`, `none`), `name`, `note`.
- `curated_entity_decisions`: the decision log. `seq` is the line order,
  `name_key` and `address_key` the evidence key (an empty `address_key`:
  the name at any address), `verdict` (`is`, `includes` or `is_not`),
  `entity_id`, `decided_on`, `decided_by`, an example of the raw name and
  address, `note`.
- `curated_entity_relations`: `entity_id` `relation` `other_entity_id`, with
  `verdict`, `decided_on`, `decided_by`, `note`.
- `curated_mail_drops`: address keys that do not tie names together.
- `curated_load_runs`: one row per load, with the git commit of `curated/entities/`.
- `derived_name_keys`, `derived_address_keys`: the keys of every name and
  address in the sources, refreshed on each connection. The views compute
  any key missing from them, so a stale cache is slower, not wrong.

## Entities

- `entity_mentions` *(view)*: one row per name in a source: `source`,
  `record_key` (the parcel, registration, license or host id), `role`
  (`owner`, `registrant`, `licensee`, `trade_name`, `host`), the raw `name`
  and `address`, `name_key`, `address_key`, `str_active` (the record has an
  active STR), `community_council`, `parcel_id`.
- `entity_mentions_resolved` *(view)*: `entity_mentions` with `status`
  (`linked`, `conflict`, `not_an_entity`, `unlinked`), `entity_ids` (one
  entity, or each one a name lists), `conflict_entity_ids` and `linked_by`
  (`name_and_address` or `name`).
- `entity_mention_links` *(view)*: one row per linked mention and entity,
  with `entities_named`, how many entities the mention names.
- `entity_decisions` *(view)*: the decision in force for each evidence key
  and entity.
- `entity_decisions_unmatched` *(view)*: decisions no mention or voter has
  the key of.
- `entity_relations` *(view)*: the relations in force: `member_of`,
  `trustee_of`, `manages_for`, `agent_for` or `associated_with`, defined in
  [TERMINOLOGY.md](TERMINOLOGY.md#who-is-involved), with what each rests on in `note`.
- `entity_groups` *(view)*: each entity's `group_id`, the lowest entity id it
  reaches through `member_of` and `trustee_of`.
- `entities` *(view)*: one row per entity: kind, name, group, mention counts,
  roles, example names, mailing places, whether any mail goes outside
  Alaska, parcels and living units owned, STR parcels, homeowner-exemption
  addresses, listings on owned parcels, listings hosted, owner entities
  hosted for, active registrations, state business licenses. A parcel owned
  by a couple counts for each of them.
- `entity_group_holdings` *(view)*: the same totals by entity group, each
  parcel and listing counted once.
- `listings_active_with_entities` *(view)*: each active listing with its
  host's, registrant's and parcel owners' entities, as lists.
- `state_entity_names` *(view)*: the `entity_number` of the one company in
  `state_entities` with each `name_key`.
- `entity_filings` *(view)*: each company entity's `entity_number` in the
  State's filings, matched by name.
- `parcel_owner_officials` *(view)*: who the State's filings name behind each
  company that owns a parcel, one row per parcel and official: `company_name`,
  `official_name`, `titles`, `filed_as_person` (false for a company or trust
  whose own officials are not on file) and `through`, the parent companies the
  official was found under. It covers every owner filed under its exact name
  and needs no decision; the names are as filed, so one person can be spelled
  two ways. `entity_relations` has the ones a reviewer recorded.
- `entity_unlinked_keys` *(view)*: evidence keys no decision covers, with
  `priority` (STR mentions first).
- `entity_link_proposals` *(view)*: for each unlinked key, the entities it
  may name, by `rule`: `same_name`, `same_address` (with `shares_word`),
  `owner_of_hosted`, or `new` with `related_keys`.
- `entity_mail_drop_proposals` *(view)*: addresses used by many surnames.
- `entity_voters` *(view)*: each voter in `state_voters` linked to a person
  entity by a decision about the voter's name and residence (or mailing
  address where the residence is `PRIVATE`), with the residence and mailing
  address: where the person lives as of `list_date`.
- `entity_places` *(view)*: where each entity lives, works or gets mail, no
  finer than a community council or a city, so it can be shown without an
  address. A row per entity, `basis` (`voter_residence`, `voter_mail`,
  `owner_mail`, `license_office`, `license_mail`) and place, with the
  `record_keys` it is from. `community_council` is the council of the parcel
  at the address, and NULL for a post office box or outside the Muni. A voter
  whose residence is `PRIVATE` has a `confidential` row with no place, and no
  council on the others.
- `entity_voter_proposals` *(view)*: for each person entity with no linked
  voter, the voters whose first name and surname are words of its name, with
  `evidence` (`residence_is_mailing`, `mailing_is_mailing`,
  `owns_residence`), `middle_name_agrees`, `name_matches` and the voter's
  `name_key` and `address_key`.
- `entity_linkage_stats` *(view)*: linked, conflicting and unlinked
  mentions by source and role.

## Dwellings

A dwelling's id is minted once and kept. The rules place records in
dwellings and write the database; people and agents write `curated/dwellings/`. See
[TERMINOLOGY.md](TERMINOLOGY.md#dwellings) and
[CONTRIBUTING.md](../CONTRIBUTING.md#dwellings).

Written by the assign step (`pnpm dwellings assign`), never by hand:

- `dwelling_ids`: one row per dwelling a rule minted: `dwelling_id`
  (`dwl` and 22 base64url characters), `minted_on`, `minted_by` (the rule),
  and the `street`, `unit` and `parcel_id` it was minted for.
- `dwelling_assignments`: one row per placement a rule made: `source`
  (`parcel`, `registration`, `listing`), `source_id`, `dwelling_id`,
  `room`, `rule`, `evidence` (JSON: what it
  matched on), `assigned_on`, and `ended_on` once the rule no longer makes
  it. Rows are never deleted.
- `dwelling_assign_runs`: one row per assign run: dwellings minted,
  placements made and ended, or `error_summary`.

Loaded from `curated/dwellings/` by `pnpm dwellings load`, replaced whole each time:

- `curated_dwellings`: dwellings a person or agent created.
- `curated_dwelling_decisions`: `seq`, `source`, `source_id`, `verdict`
  (`is`, `is_not`), `dwelling_id`, `room`, `decided_on`,
  `decided_by`, `note`.
- `curated_dwelling_corrections`: a `field` (`street`, `unit`, `parcel_id`,
  `bedrooms`) and its `value` for a dwelling; an empty value clears it.
- `curated_dwelling_merges`: `dwelling_id` and the `merged_into` it resolves to.
- `curated_lodgings`: hotels, motels, inns, hostels and other lodgings a
  reviewer identified: `lodging_id` (`lod` and a random UUID in
  base64url), `name`, `lodging_kind`, `parcel_id`, and the `evidence` that
  ties the name to the parcel.
- `curated_lodging_decisions`: `seq`, `source` (`listing` or `host`),
  `source_id`, `verdict` (`is`, `is_not`), `lodging_id`, `decided_on`,
  `decided_by`, `note`.
- `curated_registration_matches`: `seq`, `listing_id`, `registration_id`,
  `verdict` (`is`, `is_not`), `decided_on`, `decided_by`, `note`: a
  registration that covers a listing that does not show it.
- `curated_dwelling_load_runs`: one row per load, with the git commit.

Views:

- `listing_lodgings` *(view)*: one row per listing in a lodging, with the
  lodging's name, kind and parcel and `linked_by`: `listing` or `host` for a
  decision, `airbnb_type` for a listing Airbnb types as a hotel or hostel that
  shows no registration. The latest decision holds, and one about a listing
  outranks one about its host. Only a registration
  it shows or was matched to places one in a dwelling.
- `registration_addresses` *(view)*: each registration's
  `registered_address` as `street`, `unit` (the unit designator: `APT 1`,
  `#501`, `Unit:COND 5B` give `1`, `501`, `5B`) and `room` (`ROOM 4`,
  `Bedroom B`), normalized so the parcel record's style and typed text
  agree. An address with no unit takes the unit the registration's earlier
  addresses on the archived layer gave at the same street, when they agree.
- `parcel_addresses` *(view)*: each parcel's address, normalized the same way.
- `listing_components` *(view)*: pairs of active listings where
  `combo_listing_id` covers `component_listing_id`, from their calendars,
  with the evidence: `same_registration`, `meters`, `violations`,
  `matched_stretches`, `combo_name_says_combo`. See
  [the research](research/combo-listings/README.md).
- `dwelling_identities` *(view)*: every dwelling id, minted or created by
  hand, with its identity when made.
- `dwelling_decisions` *(view)*: the latest decision for each record and dwelling.
- `dwelling_merge_targets` *(view)*: each merged dwelling and where it
  resolves, through chains of merges.
- `dwelling_listings` *(view)*: one row per dwelling and listing that rents
  it out, or a room in it: `dwelling_id`, `listing_id`,
  `dwellings_in_listing` (above 1 when the listing rents out several
  together), `room`, `rule` (or `decision`), `since`, `decided_by` and
  `evidence`.
- `dwelling_registrations` *(view)*: one row per dwelling and registration for
  it, with the same columns but `dwellings_in_listing`. A dwelling is on one
  parcel, `dwellings.parcel_id`, so there is no such view for parcels.
- `dwelling_members` *(view)*: the step those two and `dwellings` are read
  from, over listings, registrations and parcels: one row per placement in
  force. That is an open rule row, with decisions applied (a decision outranks
  every rule; a record with an `is` decision is only in the dwellings its
  decisions say, though a parcel keeps its rules' too) and merges followed.
  Its parcel rows are what the Muni's count says, before corrections.
- `dwellings` *(view)*: one row per dwelling not merged away and with
  members (or created by hand): `address`, `street`, `unit`, `parcel_id`
  (corrections applied), `community_council`, `lat`/`lng`, `str_status`
  (`listed_whole`, `listed_rooms`, `registered`, `none`), `bedrooms` (from the
  entire-home listings of it alone, or a correction), its registrations and
  hosts, `listing_ids` (every active listing that rents it out, alone or
  together with other dwellings), `entire_home_listings` and `room_listings`
  (of it alone), its parcel's facts and owner of record,
  `owner_mail_outside_alaska`, `has_homeowner_exemption`, and the entities
  linked to its owner, registrants and hosts. `counted_only`: nothing but the
  Muni's count of living units says it exists; on a parcel with several, its
  address is the parcel's and which unit it is is not known. Owners belong to the parcel,
  which may hold other dwellings.
- `dwelling_redirects` *(view)*: each dwelling id `dwellings` does not
  show, and `redirect_to`: where it was merged (`reason` `merged`), or where
  most of its last registrations and listings are now (`emptied`). A dwelling
  only the parcel's count said existed is `retired` when the count goes down;
  it has the `parcel_id` and no `redirect_to`.
- `dwelling_conflicts` *(view)*: dwellings to review, by `kind`:
  `parcel_over` (more dwellings on a parcel than living units),
  `several_whole_listings`, `registration_elsewhere` (a member
  registration's address moved off the dwelling's), `listing_only`.
- `dwelling_history` *(view)*: one row per event: created, joined, left,
  decision, correction, merged, and each address the Muni published for a
  member registration. Includes the events of dwellings merged into it.
- `parcel_dwellings` *(view)*: every parcel with its `living_units` (1 for a
  condo or house where the Muni gives the count of its whole development), the
  dwellings on it by STR status, `dwellings_counted_only`: how many of them
  only that count says exist, and `dwellings_unidentified`: living units with
  no dwelling, on parcels that are not residential.
- `council_housing` *(view)*: by community council: living units,
  owner-occupied single-unit parcels (homeowner exemption), and dwellings
  listed whole, by the room, or registered only; `share_listed_whole`.

## Across sources

- `listings_active_with_registration` *(view)*: `listings_active` plus
  the registration matching `registration_id`, as `registration_*`
  columns: active or not, business name, address, parcel id and type,
  community council, issue and expiry dates, the license description, and
  how many active listings cite it. `registration_found` is false when the
  listing shows no id, claims an exemption, or shows an id not in the
  registry, which includes ids issued since the last license scrape.
  `matched_registration_id` is the registration such a listing was matched to,
  which the `registration_*` columns do not describe. See
  [methodology.md](methodology.md#how-a-listing-gets-an-address-a-parcel-and-an-owner).
- `listing_registration_matches` *(view)*: one row per listing that shows no
  id on file and was matched to a registration: `listing_id`,
  `registration_id`, `decided_on`, `decided_by`, `note`.
- `source_freshness` *(view)*: one row per upstream source (`airbnb`, `facebook`, `hud`,
  `muni_licenses`, `muni_permits`, `property_parcels`, `state_business`, `state_voters`)
  with the date and finish time of its latest successful run. Each source runs on its own schedule, so the dates
  differ.
