/**
 * What a listing's records say about it, as SQL over `est_listings l`. These
 * are the only definitions of what they say: a query that counts them reads them.
 */

/** Registration values, in the order charts list them. */
export const REGISTRATION_VALUES = ['Registered', 'Lapsed', 'Id not on file', 'Claims exempt', 'None shown', 'Registered, not shown', 'Hotel or hostel'] as const;

/**
 * What the registration id a listing shows turns out to be. 'Registered,
 * not shown' is a listing matched to an active registration it does not show,
 * whatever it shows instead. Any other listing in a lodging
 * (`listing_lodgings`) need not show one.
 */
export const REGISTRATION_SQL = `CASE
  WHEN l.matched_registration_is_active THEN 'Registered, not shown'
  WHEN l.registration_id IS NULL AND l.lodging_kind IS NOT NULL THEN 'Hotel or hostel'
  WHEN l.claims_exempt THEN 'Claims exempt'
  WHEN l.registration_id IS NULL THEN 'None shown'
  WHEN l.registration_is_active IS NULL THEN 'Id not on file'
  WHEN NOT l.registration_is_active THEN 'Lapsed'
  ELSE 'Registered'
END`;

/**
 * Conditions that count listings by registration, over rows that have
 * `REGISTRATION_SQL` as `registration` beside the columns it reads. A listing
 * matched to a registration it does not show still shows nothing, or claims to be exempt.
 */
export const REGISTRATION_COUNTS = {
  registered: `registration = 'Registered'`,
  showsNone: `registration_id IS NULL AND claims_exempt IS NOT TRUE AND registration <> 'Hotel or hostel'`,
  exempt: `claims_exempt AND registration <> 'Hotel or hostel'`,
  lodging: `registration = 'Hotel or hostel'`,
  notShown: `registration = 'Registered, not shown'`,
};

/**
 * Whether a parcel has a property tax exemption for its owner's primary
 * residence, from its `exemption_types_all`. Seniors can have one of their own
 * without the ordinary one.
 */
export const claimsHomeSql = (exemptions: string) => `coalesce(${exemptions} ILIKE '%PRIMARY RESI%', false)`;

/** Whether the owner of record claims the parcel as their home. */
export const LIVES_THERE_SQL = `CASE
  WHEN l.owner_name IS NULL THEN 'Owner not known'
  WHEN l.owner_occupied_exemption THEN 'Owner lives there'
  ELSE 'Owner may live elsewhere'
END`;
