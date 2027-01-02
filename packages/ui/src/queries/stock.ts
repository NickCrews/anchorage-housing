import { claimsHomeSql } from '@anchorage-housing/booking-model/listings';
import { COMPANY_WORDS, TRUST_WORDS } from '@anchorage-housing/booking-model/nameKind';

import type { Query, SiteDatabase } from './database.ts';
import { address, MUNI, words } from './owners.ts';
import { DWELLING_TYPE } from './records.ts';

/**
 * Every parcel in the Muni, with what is on it, who owns it and where they
 * live, for the reports on all housing. Built from the record tables. The
 * owners report on short-term rentals (`owners.ts`) goes further into who is
 * who, but only for dwellings with a listing. The `HowWeKnow` component
 * explains these rules to readers; keep the two in step.
 *
 * Who lives where is inferred for a whole neighborhood and can be wrong for one
 * dwelling, and a list of dwellings that look empty would help a burglar. So the
 * site publishes only `PUBLISHED_STOCK`: what the Muni says of each parcel, and
 * counts of `kind`, `place` and `has_voter` that name no parcel.
 */

/** An address in a form that two sources spell the same: `111|W6THAVE5` for `111 W 6th Avenue Unit 05`. The house number stays apart, so that 11 16th is not 111 6th. */
const clean = (line: string) => `trim(regexp_replace(replace(${address(line)}, '-', ' '), '([A-Z ])0+([1-9])', '\\1\\2', 'g'))`;
const keyOf = (cleaned: string) => `nullif(split_part(${cleaned}, ' ', 1) || '|' || regexp_replace(substr(${cleaned}, strpos(${cleaned} || ' ', ' ')), '[^A-Z0-9]', '', 'g'), '|')`;
const place = (line: string) => keyOf(clean(line));
/** Where an address starts to name a unit. */
const UNIT = '\\s*(#|\\s(UNIT|APT|APARTMENT|SUITE|STE|SPC|LOT|TRLR)\\b).*$';
/** The same without its unit. */
const building = (line: string) => `regexp_replace(upper(${line}), '${UNIT}', '')`;

/** The most telling words of a mailing address in alphabetical order, since one landlord's companies write its parts in different orders and leave some out. */
const mailbox = (line: string) =>
  `array_to_string(list_sort(list_filter(string_split(replace(${address(line)}, '-', ' '), ' '), lambda x: NOT list_contains(['N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW'], x))), ' ')`;

/** Exemptions that go to an institution for what it is or does, not to a person for a home. */
const INSTITUTION = `regexp_matches(coalesce(p.exemption_types_all, ''), 'MOA|STATE OWNED|FEDERAL|NATIVE|NAVITE|HOUSING AUTH|CHARITABLE|RELIGIOUS|NON-PROFIT|PUBLIC USE')`;
/** Public and nonprofit landlords, whose property is not always exempt. */
const PUBLIC_NAME = `regexp_matches(upper(p.owner_name), '\\b(MUNICIPALITY OF ANCHORAGE|MOA|STATE OF ALASKA|HOUSING AUTHORITY|ALASKA HOUSING FINANCE|AFFORDABLE HOUSING|NEIGHBORHOOD HOUSING|NEIGHBORWORKS|HABITAT FOR HUMANITY|UNITED STATES|LAND TRUST|UNIVERSITY OF ALASKA|CHURCH)\\b')`;

/** Words in the names of companies set up to own a building, which `COMPANY_WORDS` lacks. Names are cut off at 30 characters. */
const BUILDING_WORDS = '\\b(APARTME\\w*|APPARTME\\w*|APTS|ASSOC\\w*|VILLAGE|PLAZA|LIMITED|PRTNRSHP|INVESTMENT|REALTY|RENTALS|DEVELOPMENT|MANAGEMENT)\\b';

/** What the Muni says a parcel is used for, in a few kinds. */
/** The kinds of property that are housing. */
export const HOME_CLASSES = ['Houses', 'Condos', 'Duplexes to fourplexes', 'Apartments', 'Mobile homes'] as const;
export const TAX_CLASSES = [...HOME_CLASSES, 'Vacant land', 'Commercial and industrial', 'Other'] as const;
const TAX_CLASS = `CASE
  WHEN p.land_use IN ('Residential 1 Family', 'Single Family Resid. with ADU') THEN 'Houses'
  WHEN p.land_use = 'Condo (Fee simple)' THEN 'Condos'
  WHEN p.land_use IN ('Residential 2 Family', 'Residential 3 Family', 'Fourplex') THEN 'Duplexes to fourplexes'
  WHEN p.land_use LIKE 'Apartments%' THEN 'Apartments'
  WHEN p.land_use LIKE 'Mobile Home%' THEN 'Mobile homes'
  WHEN p.parcel_type = 'VACANT LAND' THEN 'Vacant land'
  WHEN p.parcel_type IN ('COMMERCIAL', 'INDUSTRIAL') OR p.land_use LIKE 'Hotel%' THEN 'Commercial and industrial'
  ELSE 'Other' END`;

/** The most dwellings, besides their own home, that a small landlord owns. */
export const SMALL_LANDLORD = 9;

/** The fewest houses `stock_voter_cells` counts in a council of its own. */
const FEWEST_HOUSES = 10;

const TABLES: [name: string, sql: string][] = [
  // A company with the mailing address of a public or nonprofit landlord is one it set up to own a building.
  [
    'stock_base',
    `WITH drops AS (SELECT ${mailbox(`regexp_replace(address_key, ' [0-9]{5}$', '')`)} || ' ' || right(address_key, 5) AS mailbox FROM curated_mail_drops),
     facts AS (
     SELECT p.parcel_id, p.community_council AS council, p.land_use, p.parcel_type, p.zoning_district AS zoning, ${DWELLING_TYPE} AS type, ${TAX_CLASS} AS class,
            coalesce(d.dwellings, 0)::INTEGER AS dwellings, coalesce(d.listed_whole, 0)::INTEGER AS listed_whole, p.year_built,
            p.appraised_total_value AS value, p.appraised_land_value AS land, p.appraised_building_value AS building, p.lot_size, p.tax_district, p.appraisal_year,
            greatest(p.taxable_value, 0) AS taxable, coalesce(p.homeowner_exemption, 0) AS homeowner, coalesce(p.personal_exemption, 0) AS personal,
            p.total_value_previous AS value_1, p.total_value_previous_2 AS value_2, p.land_value_previous_2 AS land_2, p.building_value_previous_2 AS building_2, p.deed_date,
            p.parcel_address AS address, p.condo_unit_number AS unit, p.owner_name, p.owner_name IS NULL OR p.owner_name ILIKE '%OWNER OF RECORD%' AS is_unnamed,
            regexp_matches(upper(p.owner_name), '${COMPANY_WORDS}|${BUILDING_WORDS}') AS is_company, regexp_matches(upper(p.owner_name), '${TRUST_WORDS}') AS is_trust,
            ${INSTITUTION} OR ${PUBLIC_NAME} AS is_public, ${INSTITUTION} AS is_institution,
            ${claimsHomeSql('p.exemption_types_all')} AS is_exempt,
            ${place(`p.parcel_address || coalesce(' ' || p.condo_unit_number, '')`)} AS home_key, ${place('p.parcel_address')} AS street_key,
            ${place('p.owner_address')} AS mail_key, ${mailbox('p.owner_address')} || ' ' || left(coalesce(p.owner_zip, ''), 5) AS mailbox,
            upper(trim(p.owner_city)) AS owner_city, upper(trim(p.owner_state)) AS owner_state
     FROM property_parcels p LEFT JOIN parcel_dwellings d USING (parcel_id)
     ),
     boxed AS (SELECT * REPLACE (CASE WHEN len(mailbox) > 7 AND mailbox NOT IN (SELECT mailbox FROM drops) THEN mailbox END AS mailbox) FROM facts)
     SELECT * REPLACE (is_public OR (is_company AND coalesce(mailbox IN (SELECT mailbox FROM boxed WHERE is_public AND mailbox IS NOT NULL), false)) AS is_public) FROM boxed`,
  ],
  // Everyone registered to vote at each address, by the whole address and by the address without its unit.
  [
    'stock_voters',
    // Each address is read once, however many people vote at it, and in steps DuckDB can't fold into one, which would read it a dozen times.
    `WITH voters AS MATERIALIZED (
        SELECT residence_address AS line, list(${words('last_name')} || ${words('first_name')}) AS voters
        FROM state_voters WHERE upper(trim(residence_city)) IN ${MUNI} AND residence_address NOT ILIKE 'PRIVATE%' GROUP BY 1
     ),
     cleaned AS MATERIALIZED (
        SELECT ${clean('line')} AS cleaned, voters FROM voters
        UNION ALL SELECT ${clean(building('line'))}, voters FROM voters WHERE regexp_matches(line, '${UNIT}', 'i')
     ),
     keyed AS MATERIALIZED (SELECT ${keyOf('cleaned')} AS key, voters FROM cleaned)
     SELECT key, flatten(list(voters)) AS voters FROM keyed WHERE key IS NOT NULL GROUP BY 1`,
  ],
  // Whom each parcel belongs to. Companies with one mailing address count as one owner, and as the person whose tax bills go there if
  // there is only one. Everyone else goes by who they are linked to, or by their name.
  [
    'stock_owned',
    `WITH links AS (
        SELECT m.record_key AS parcel_id, min(coalesce(g.group_id, m.linked_id)) AS linked FROM name_links m LEFT JOIN owner_groups g USING (linked_id)
        WHERE m.source = 'property_parcels' AND m.linked_id IS NOT NULL GROUP BY 1
     ),
     named AS (
        SELECT b.parcel_id, b.is_company OR b.is_public AS by_mail, b.mailbox, coalesce('id ' || l.linked, 'name ' || n.name_key, 'name ' || b.owner_name) AS owner
        FROM stock_base b LEFT JOIN derived_name_keys n ON n.name = b.owner_name LEFT JOIN links l USING (parcel_id) WHERE NOT b.is_unnamed
     ),
     people AS (SELECT mailbox, any_value(owner) AS owner FROM named WHERE NOT by_mail AND mailbox IS NOT NULL GROUP BY 1 HAVING count(DISTINCT owner) = 1)
     SELECT n.parcel_id, CASE WHEN n.by_mail THEN coalesce(p.owner, 'mail ' || n.mailbox, n.owner) ELSE n.owner END AS owner_id
     FROM named n LEFT JOIN people p USING (mailbox)`,
  ],
  // What says that an owner lives at a parcel: their exemption, being registered to vote there, or having their tax bill sent there.
  [
    'stock_homes',
    `WITH signs AS (
        SELECT b.parcel_id, o.owner_id, b.council, b.dwellings, b.is_exempt,
               coalesce(NOT b.is_company AND list_bool_or(list_transform(v.voters, lambda x: list_has_all(${words('b.owner_name')}, x))), false) AS votes,
               coalesce(NOT b.is_company AND NOT b.is_public AND b.mail_key IN (b.home_key, b.street_key), false) AS billed,
               v.key IS NOT NULL AS has_voter
        FROM stock_base b LEFT JOIN stock_owned o USING (parcel_id) LEFT JOIN stock_voters v ON v.key = b.home_key
        WHERE b.dwellings > 0
     ),
     ranked AS (SELECT *, CASE WHEN is_exempt THEN 1 WHEN votes THEN 2 WHEN billed THEN 3 END AS sign FROM signs)
     -- An owner lives where the best sign of theirs is, so a tax bill sent to one of their other parcels says nothing.
     SELECT parcel_id, owner_id, council, dwellings, has_voter, sign,
            sign IS NOT NULL AND (owner_id IS NULL OR sign = min(sign) OVER (PARTITION BY owner_id)) AS lives_here
     FROM ranked`,
  ],
  [
    'stock_parcels',
    `WITH owners AS (
        SELECT owner_id, sum(dwellings - lives_here::INTEGER) AS others, arg_min(council, parcel_id) FILTER (WHERE lives_here) AS home_council, bool_or(lives_here) AS is_resident
        FROM stock_homes WHERE owner_id IS NOT NULL GROUP BY 1
     ),
     -- The neighborhood a tax bill goes to, if it goes to a parcel's address.
     mailed AS (SELECT street_key AS mail_key, any_value(council) AS mail_council FROM stock_base WHERE street_key IS NOT NULL AND council IS NOT NULL GROUP BY 1 HAVING count(DISTINCT council) = 1),
     placed AS (
        SELECT b.*, o.owner_id, coalesce(h.lives_here, false) AS lives_here, h.sign, coalesce(h.has_voter, false) AS has_voter, coalesce(w.others, 0)::INTEGER AS others,
               CASE WHEN h.lives_here THEN 'here'
                    WHEN w.is_resident THEN CASE WHEN w.home_council = b.council THEN 'neighborhood' ELSE 'muni' END
                    WHEN b.is_unnamed OR b.owner_state IS NULL THEN 'unknown'
                    WHEN b.owner_state <> 'AK' THEN 'outside'
                    WHEN b.owner_city NOT IN ${MUNI} THEN 'alaska'
                    WHEN m.mail_council = b.council OR (b.owner_city = 'GIRDWOOD' AND b.council = 'Girdwood') THEN 'neighborhood'
                    ELSE 'muni' END AS place,
               CASE WHEN b.is_unnamed THEN 'unknown' WHEN b.is_public THEN 'public' WHEN b.is_company THEN 'company' WHEN b.is_trust THEN 'trust' ELSE 'person' END AS sort
        FROM stock_base b LEFT JOIN stock_owned o USING (parcel_id) LEFT JOIN stock_homes h USING (parcel_id) LEFT JOIN owners w ON w.owner_id = o.owner_id LEFT JOIN mailed m USING (mail_key)
     )
     SELECT * EXCLUDE (home_key, street_key, mail_key, mailbox, owner_city, owner_state, owner_name, is_unnamed, is_company, is_trust),
            -- What the dwellings here are, but for the owner's own and those listed on Airbnb.
            CASE WHEN lives_here THEN 'onsite' WHEN sort = 'public' THEN 'public' WHEN sort = 'unknown' THEN 'unknown'
                 WHEN others > ${SMALL_LANDLORD} THEN 'large' WHEN others > 1 THEN 'small' ELSE 'one' END AS kind
     FROM placed`,
  ],
  [
    'stock_values',
    `SELECT parcel_id, address, unit, council, land_use, type, class, dwellings, year_built, value, land, building, lot_size, tax_district AS district, appraisal_year, taxable, value_1, value_2, land_2, building_2, is_institution
     FROM stock_parcels`,
  ],
  [
    'stock_owner_cells',
    `SELECT council, type, sort, place, kind, CASE WHEN y < 2 THEN 0 WHEN y < 5 THEN 2 WHEN y < 10 THEN 5 WHEN y < 20 THEN 10 WHEN y >= 20 THEN 20 END::INTEGER AS held,
            sum(dwellings)::INTEGER AS dwellings, sum(lives_here::INTEGER)::INTEGER AS own, sum(least(listed_whole, dwellings - lives_here::INTEGER))::INTEGER AS listed
     FROM (SELECT *, date_diff('month', deed_date, current_date) / 12 AS y FROM stock_parcels WHERE dwellings > 0) GROUP BY ALL`,
  ],
  // A cell of a few houses would come close to naming the ones without a voter, so it counts only in the whole Muni.
  [
    'stock_voter_cells',
    `WITH cells AS (
        SELECT council, place, count(*) AS houses, count(*) FILTER (WHERE has_voter) AS voted
        FROM stock_parcels WHERE land_use = 'Residential 1 Family' AND dwellings = 1 AND listed_whole = 0 AND sort <> 'public' GROUP BY ALL
     )
     SELECT CASE WHEN houses >= ${FEWEST_HOUSES} THEN council END AS council, place, sum(houses)::INTEGER AS houses, sum(voted)::INTEGER AS voted FROM cells GROUP BY ALL`,
  ],
  // The number stands for an owner across councils, and is not tied to a name.
  [
    'stock_holdings',
    `SELECT dense_rank() OVER (ORDER BY md5(owner_id))::INTEGER AS owner, council, others, sum(dwellings - lives_here::INTEGER)::INTEGER AS dwellings
     FROM stock_parcels WHERE dwellings > lives_here::INTEGER AND owner_id IS NOT NULL AND sort <> 'public' GROUP BY owner_id, council, others`,
  ],
  [
    'stock_tax_cells',
    `SELECT council, class, place, sort, tax_district AS district, count(*)::INTEGER AS parcels, sum(dwellings)::INTEGER AS dwellings,
            sum(value)::DOUBLE AS value, sum(homeowner)::DOUBLE AS homeowner, sum(personal)::DOUBLE AS personal, sum(greatest(0, value - homeowner - personal - taxable))::DOUBLE AS institution, sum(taxable)::DOUBLE AS taxable,
            coalesce(sum(value) FILTER (WHERE NOT is_institution), 0)::DOUBLE AS now, coalesce(sum(value_1) FILTER (WHERE NOT is_institution), 0)::DOUBLE AS before_1, coalesce(sum(value_2) FILTER (WHERE NOT is_institution), 0)::DOUBLE AS before_2,
            coalesce(sum(CASE WHEN value_2 = 0 THEN value WHEN building_2 = 0 THEN building END) FILTER (WHERE NOT is_institution), 0)::DOUBLE AS built
     FROM stock_parcels WHERE value > 0 GROUP BY ALL`,
  ],
];

/** The tables the pages read. The others say who lives where, parcel by parcel, so the site does not publish them. */
export const PUBLISHED_STOCK = ['stock_values', 'stock_owner_cells', 'stock_voter_cells', 'stock_holdings', 'stock_tax_cells'];

/** Builds the `stock_*` tables. The record tables must be ready. */
export async function prepareStock(db: SiteDatabase): Promise<void> {
  for (const [name, sql] of TABLES) await db.run(`CREATE OR REPLACE TABLE ${name} AS ${sql}`);
}

/** Counts of dwellings that are alike. Each count is of whole dwellings, and they add up over any set of rows. */
export interface OwnerCell {
  council: string | null;
  type: string | null;
  sort: 'person' | 'trust' | 'company' | 'public' | 'unknown';
  place: 'here' | 'neighborhood' | 'muni' | 'alaska' | 'outside' | 'unknown';
  kind: 'onsite' | 'public' | 'large' | 'small' | 'one' | 'unknown';
  /** Years since the newest deed: 0 to 1, 2 to 4, 5 to 9, 10 to 19, or 20 and more. */
  held: 0 | 2 | 5 | 10 | 20 | null;
  dwellings: number;
  /** Those that are their owner's home. */
  own: number;
  /** Those listed whole on Airbnb that are not. */
  listed: number;
}
export const OWNER_CELLS_SQL: Query<OwnerCell> = 'SELECT * FROM stock_owner_cells';

/** Detached houses that are not on Airbnb, by where the owner lives, and how many have anyone registered to vote at them. Condos are left out: their unit numbers rarely match. */
export interface VoterCell {
  council: string | null;
  place: OwnerCell['place'];
  houses: number;
  voted: number;
}
export const VOTER_CELLS_SQL: Query<VoterCell> = 'SELECT * FROM stock_voter_cells';

/** Owners by how many dwellings in the Muni they own besides their home, and how many of those are in the area. */
export interface Holding {
  size: 1 | 2 | 10 | 50;
  owners: number;
  dwellings: number;
}
export const holdingsSql = (where: string): Query<Holding> => `
  SELECT CASE WHEN others >= 50 THEN 50 WHEN others > ${SMALL_LANDLORD} THEN 10 WHEN others > 1 THEN 2 ELSE 1 END::INTEGER AS size, count(DISTINCT owner)::INTEGER AS owners, sum(dwellings)::INTEGER AS dwellings
  FROM stock_holdings WHERE ${where} GROUP BY 1 ORDER BY 1`;

/** Counts of parcels and dwellings that are alike. */
export interface StockCell {
  council: string | null;
  type: string | null;
  /** The first year of the decade the oldest building was built in: 1940 for any before 1950. */
  decade: number | null;
  /** Dwellings on the parcel: 1, 2 to 4, 5 to 19, or 20 and more. */
  together: 1 | 2 | 5 | 20;
  parcels: number;
  dwellings: number;
}
export const STOCK_CELLS_SQL: Query<StockCell> = `
  SELECT council, type, greatest(1940, year_built // 10 * 10)::INTEGER AS decade, CASE WHEN dwellings >= 20 THEN 20 WHEN dwellings >= 5 THEN 5 WHEN dwellings >= 2 THEN 2 ELSE 1 END::INTEGER AS together,
         count(*)::INTEGER AS parcels, sum(dwellings)::INTEGER AS dwellings
  FROM stock_values WHERE dwellings > 0 GROUP BY ALL`;

const quarters = (value: string, as: string) => `quantile_cont(${value}, 0.25) AS ${as}_low, median(${value}) AS ${as}, quantile_cont(${value}, 0.75) AS ${as}_high`;

/** Parcels of housing whose value says what such a home is worth: with a building, taxed, and with one dwelling if it is a house or condo. */
export const VALUED = `dwellings > 0 AND building > 0 AND value > 0 AND NOT is_institution AND (dwellings = 1 OR type NOT IN ('Single-family house', 'Condo'))`;

/** What the middle dwelling of each type is worth, and how large the lots under the houses are. */
export interface TypeValue {
  type: string;
  parcels: number;
  value_low: number;
  value: number;
  value_high: number;
  lot_low: number | null;
  lot: number | null;
  lot_high: number | null;
}
/** A parcel with several dwellings counts once, at its value for each of them. */
export const typeValuesSql = (where: string): Query<TypeValue> => `
  SELECT type, count(*)::INTEGER AS parcels, ${quarters('value / dwellings', 'value')}, ${quarters("CASE WHEN type LIKE '%ouse%' THEN lot_size END", 'lot')}
  FROM stock_values WHERE ${VALUED} AND type IS NOT NULL AND (${where}) GROUP BY 1`;

/** Each neighborhood in a few figures. */
export interface CouncilStock {
  council: string;
  dwellings: number;
  detached: number;
  /** Dwellings in buildings or lots with five or more. */
  many: number;
  recent: number;
  year: number | null;
  house: number | null;
  houses: number;
}
export const COUNCIL_STOCK_SQL: Query<CouncilStock> = `
  SELECT council, sum(dwellings)::INTEGER AS dwellings, coalesce(sum(dwellings) FILTER (WHERE type = 'Single-family house'), 0)::INTEGER AS detached, coalesce(sum(dwellings) FILTER (WHERE dwellings >= 5), 0)::INTEGER AS many,
         coalesce(sum(dwellings) FILTER (WHERE year_built >= appraisal_year - 10), 0)::INTEGER AS recent,
         median(year_built) AS year, median(value) FILTER (WHERE type = 'Single-family house' AND ${VALUED}) AS house, count(*) FILTER (WHERE type = 'Single-family house' AND ${VALUED})::INTEGER AS houses
  FROM stock_values WHERE dwellings > 0 AND council IS NOT NULL GROUP BY 1 ORDER BY 1`;

/** Land the Muni records as vacant and residential, that no institution holds exempt from tax. */
export interface Vacant {
  council: string | null;
  parcels: number;
  acres: number;
  /** Those no larger than an acre, about a house lot. */
  small: number;
  value: number;
}
export const VACANT_SQL: Query<Vacant> = `
  SELECT council, count(*)::INTEGER AS parcels, coalesce(sum(lot_size), 0) / 43560 AS acres, count(*) FILTER (WHERE lot_size <= 43560)::INTEGER AS small, sum(value)::DOUBLE AS value
  FROM stock_values WHERE land_use = 'Residential Vacant Land' AND NOT is_institution AND value > 0 GROUP BY 1`;
