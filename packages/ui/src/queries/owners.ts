import { MODEL_COLUMNS, type Model } from '@anchorage-housing/booking-model/assumptions';
import { LAST_MONTH_SQL, MUNI_CITIES } from '@anchorage-housing/booking-model/estimates';
import { claimsHomeSql } from '@anchorage-housing/booking-model/listings';
import { COMPANY_WORDS, TRUST_WORDS } from '@anchorage-housing/booking-model/nameKind';
import { sqlList } from '@anchorage-housing/utils/sql';

import type { Query, SiteDatabase } from './database';

/**
 * Who owns and who operates each dwelling with an active Airbnb listing, and
 * where they live, as tables built from the record tables. A host is a profile
 * a listing names as running it, as its host or a co-host. An operator is the
 * person or company behind one or more hosts, who may also be an owner. A
 * reader can open the records behind a figure, with where each owner lives and
 * what that rests on (`evidence`), which may be a voter no reviewer checked.
 * `owners/Method.tsx` explains these rules to readers; keep the two in step.
 */

/** An address without punctuation, unit words and long street types. */
const address = (line: string) =>
  [
    ['[.,#]', ' '],
    ['\\bP\\s*O\\s*BOX\\b', 'PO BOX'],
    ...Object.entries({
      AVENUE: 'AVE', STREET: 'ST', DRIVE: 'DR', ROAD: 'RD', CIRCLE: 'CIR', BOULEVARD: 'BLVD', LANE: 'LN', COURT: 'CT', PLACE: 'PL',
      HIGHWAY: 'HWY', PARKWAY: 'PKWY', TERRACE: 'TER', NORTH: 'N', SOUTH: 'S', EAST: 'E', WEST: 'W',
    }).map(([long, short]) => [`\\b${long}\\b`, short]),
    ['\\b(SUITE|STE|UNIT|APT|APARTMENT|NO|LOT|SPC)\\b', ' '],
    ['\\s+', ' '],
  ].reduce((sql, [pattern, to]) => `regexp_replace(${sql}, '${pattern}', '${to}', 'g')`, `upper(coalesce(${line}, ''))`);
const addressKey = (line: string) => `nullif(trim(${address(line)}), '')`;

/** A name's words in capitals. */
const words = (name: string) =>
  `list_filter(string_split_regex(regexp_replace(upper(coalesce(${name}, '')), '[''’]', '', 'g'), '[^A-Z0-9]+'), lambda x: x <> '')`;

/** Words that many names share, so that sharing one says nothing. */
const COMMON =
  'LLC INC CORP CO LP LLP LTD TRUST TRUSTEE TRUSTEES TTEE TR REVOCABLE IRREVOCABLE LIVING FAMILY ESTATE PROPERTIES PROPERTY RENTALS RENTAL HOLDINGS INVESTMENTS GROUP MANAGEMENT ALASKA AK ANCHORAGE GIRDWOOD JR SR II III THE AND OF HOMES HOME CASA HOUSE CABIN OUR MY'.split(' ');
const telling = (list: string) => `list_filter(${list}, lambda x: len(x) > 1 AND NOT list_contains([${COMMON.map((w) => `'${w}'`).join(', ')}], x))`;

/** Short forms hosts go by, and the name an owner is recorded under. */
const NICKNAMES =
  'TOMMY:THOMAS TOM:THOMAS MATT:MATTHEW LIZZY:ELIZABETH LIZ:ELIZABETH BETH:ELIZABETH TIM:TIMOTHY MIKE:MICHAEL BOB:ROBERT ROB:ROBERT BILL:WILLIAM WILL:WILLIAM JIM:JAMES JAKE:JACOB JOE:JOSEPH DAN:DANIEL DAVE:DAVID STEVE:STEVEN CHRIS:CHRISTOPHER KATE:KATHERINE KATIE:KATHERINE KATHY:KATHERINE JEN:JENNIFER JENNY:JENNIFER JENN:JENNIFER SUE:SUSAN PAM:PAMELA DEB:DEBORAH DEBBIE:DEBORAH RICK:RICHARD RICH:RICHARD DICK:RICHARD TONY:ANTHONY ANDY:ANDREW DREW:ANDREW NICK:NICHOLAS SAM:SAMUEL BEN:BENJAMIN ALEX:ALEXANDER GREG:GREGORY JEFF:JEFFREY KEN:KENNETH RON:RONALD DON:DONALD ED:EDWARD CINDY:CYNTHIA SANDY:SANDRA PATTY:PATRICIA PAT:PATRICIA PEGGY:MARGARET MAGGIE:MARGARET BECKY:REBECCA BECCA:REBECCA ABBY:ABIGAIL MANDY:AMANDA SHELLY:MICHELLE BRAD:BRADLEY JOSH:JOSHUA ZACH:ZACHARY NATE:NATHAN PHIL:PHILIP TERRY:TERESA CHRISTY:CHRISTINE CHRISSY:CHRISTINE VICKI:VICTORIA VICKY:VICTORIA TORI:VICTORIA THEO:THEODORE TED:THEODORE LARRY:LAWRENCE JERRY:GERALD'
    .split(' ')
    .map((pair) => `(${pair.split(':').map((w) => `'${w}'`).join(', ')})`)
    .join(', ');

/** Mailing and voting cities inside the Muni. */
const MUNI = sqlList(MUNI_CITIES);
const cityPlace = (city: string) =>
  `CASE WHEN upper(trim(${city})) IN ${MUNI} THEN 'muni' ELSE 'alaska' END`;

/** The one of several places nearest the dwelling. */
const nearest = (place: string) => `min_by(${place}, list_position(['muni', 'alaska', 'outside', 'unknown'], ${place}))`;

/** The tax exemption an owner claims for their primary residence. */
const EXEMPT = claimsHomeSql('p.exemption_types_all');

/** Voted in an election from 2024 on. The voter list names one by its year: `24GENR P`. */
const VOTED_LATELY = `len(list_filter(s.vote_history, lambda x: TRY_CAST(left(x, 2) AS INTEGER) BETWEEN 24 AND 50)) > 0`;

/** The most people a State filing can name for a company to count as those people. */
export const SMALL_COMPANY = 4;
/** Titles in a State filing of those who own the company. Others, such as a manager, may only run it. */
const OWNING = `['Member', 'Shareholder', 'Partner', 'General Partner', 'Limited Partner', 'Owner']`;

/** How many owners a co-host must work for to be taken for another operator's staff. */
const STAFF_OWNERS = 2;
/** The fewest dwellings a large operator runs. */
export const LARGE_OPERATOR = 5;
/** The kinds of name a dwelling is held in, a person's own first. An owner with several is of the first. */
export const SORTS = ['person', 'trust', 'small_company', 'company'] as const;
const SORT_LIST = `['${SORTS.join("', '")}']`;

/** What says where a host lives, of `linked_places`, best first. */
const HOST_BASES = `['voter_residence', 'license_office', 'owner_mail', 'license_mail']`;

const TABLES: [name: string, sql: string][] = [
  [
    'who_listings',
    `SELECT l.listing_id::VARCHAR AS listing_id, m.dwelling_id, d.parcel_id,
            coalesce(d.community_council, CASE WHEN l.location_subtitle ILIKE '%girdwood%' THEN 'Girdwood' END) AS community_council,
            l.listing_type = 'entire_home' AS is_whole
     FROM listings_active_with_host l
     JOIN dwelling_listings m USING (listing_id)
     JOIN dwelling_records d ON d.id = m.dwelling_id
     WHERE l.listing_id NOT IN (SELECT listing_id FROM listing_lodgings)`,
  ],
  // Whom each Airbnb profile is linked to. A profile that hosts a listing is known by its host id, and one that only co-hosts by its profile id.
  [
    'who_profiles',
    `SELECT DISTINCT coalesce(CASE WHEN n.source = 'hosts' THEN n.record_key END, c.host_id::VARCHAR, 'profile ' || n.record_key) AS profile, n.linked_id
     FROM name_links n LEFT JOIN (SELECT DISTINCT host_profile_id, host_id FROM listing_cohosts) c ON n.source = 'cohosts' AND c.host_profile_id::VARCHAR = n.record_key
     WHERE n.source IN ('hosts', 'cohosts') AND n.linked_id IS NOT NULL`,
  ],
  // Everyone each listing names as running it: its host and its co-hosts. Profiles linked to one and the same person or company are one host.
  [
    'who_runs',
    `WITH named AS (
        SELECT w.listing_id, w.dwelling_id, w.parcel_id, l.host_id::VARCHAR AS profile, l.host_name, false AS is_cohost
        FROM who_listings w JOIN listings_active_with_host l ON l.listing_id::VARCHAR = w.listing_id
        UNION ALL
        SELECT w.listing_id, w.dwelling_id, w.parcel_id, coalesce(c.host_id::VARCHAR, 'profile ' || c.host_profile_id), c.name, true
        FROM who_listings w JOIN listing_cohosts c ON c.listing_id::VARCHAR = w.listing_id
     ),
     alone AS (SELECT profile, any_value(linked_id) AS linked_id FROM who_profiles WHERE profile IN (SELECT profile FROM named) GROUP BY 1 HAVING count(*) = 1),
     same AS (SELECT profile, min(profile) OVER (PARTITION BY linked_id) AS host_id FROM alone)
     SELECT DISTINCT n.listing_id, n.dwelling_id, n.parcel_id, n.profile, coalesce(s.host_id, n.profile) AS host_id, n.host_name, n.is_cohost
     FROM named n LEFT JOIN same s USING (profile)`,
  ],
  // Small companies with a listed dwelling: the State's filing names one to four people and no other organization, and one of them owns it.
  [
    'who_small_companies',
    `SELECT parcel_id, list(DISTINCT official_name ORDER BY official_name) AS people
     FROM parcel_owner_officials
     WHERE parcel_id IN (SELECT parcel_id FROM who_listings) AND titles <> ['Registered Agent']
     GROUP BY 1
     HAVING bool_and(filed_as_person) AND bool_or(list_has_any(titles, ${OWNING})) AND count(DISTINCT official_name) <= ${SMALL_COMPANY}`,
  ],
  // The parcels of each owner: those whose owner names have the same words, that `name_links` links to the same person or to people
  // and companies that belong together, that a small company and one of its people own with the same mailing address, or whose names are one owner's spelled two ways. Named by its first parcel.
  [
    'who_owner_parcels',
    `WITH RECURSIVE officials AS (
        SELECT s.parcel_id, p.owner_address, p.owner_city, unnest(s.people) AS person FROM who_small_companies s JOIN property_parcels p USING (parcel_id)
     ),
     personal AS (
        SELECT DISTINCT o.parcel_id AS company, p.parcel_id AS own
        FROM officials o JOIN property_parcels p USING (owner_address, owner_city)
        WHERE NOT regexp_matches(upper(p.owner_name), '${COMPANY_WORDS}')
          AND len(list_filter(${words('o.person')}, lambda x: len(x) > 1)) >= 2
          AND list_has_all(${words('p.owner_name')}, list_filter(${words('o.person')}, lambda x: len(x) > 1))
     ),
     -- One owner's name written two ways, with the same mailing address: the same surname first and another word, or four words in any order.
     listed AS (
        SELECT DISTINCT p.parcel_id, ${addressKey('p.owner_address')} AS mail_key, ${words('p.owner_name')}[1] AS surname,
               list_filter(${telling(words('p.owner_name'))}, lambda x: NOT regexp_matches(x, '^[0-9]+$') AND NOT list_contains(['LIV', 'REV'], x)) AS name_words
        FROM who_listings JOIN property_parcels p USING (parcel_id)
        WHERE p.owner_name NOT ILIKE '%OWNER OF RECORD%' AND NOT regexp_matches(upper(p.owner_name), '${COMPANY_WORDS}')
     ),
     spelled AS (
        SELECT a.parcel_id AS one, b.parcel_id AS other FROM listed a JOIN listed b ON a.mail_key = b.mail_key AND a.parcel_id < b.parcel_id
        WHERE len(list_intersect(a.name_words, b.name_words)) >= CASE WHEN a.surname = b.surname THEN 2 ELSE 4 END
     ),
     keys AS (
        SELECT p.parcel_id, 'name ' || n.name_key AS key FROM property_parcels p JOIN derived_name_keys n ON n.name = p.owner_name
        WHERE p.owner_name NOT ILIKE '%OWNER OF RECORD%'
        UNION
        SELECT m.record_key, 'group ' || coalesce(g.group_id, m.linked_id) FROM name_links m LEFT JOIN owner_groups g USING (linked_id)
        WHERE m.source = 'property_parcels' AND m.linked_id IS NOT NULL
        UNION
        SELECT unnest([company, own]), 'company ' || company FROM personal
        UNION
        SELECT unnest([one, other]), 'spelling ' || one || ' ' || other FROM spelled
     ),
     reached AS (
        SELECT DISTINCT parcel_id AS start, parcel_id FROM who_listings JOIN property_parcels USING (parcel_id) WHERE owner_name IS NOT NULL
        UNION
        SELECT r.start, b.parcel_id FROM reached r JOIN keys a USING (parcel_id) JOIN keys b USING (key)
     )
     SELECT DISTINCT min(r.parcel_id) OVER (PARTITION BY r.start) AS owner_id, r.parcel_id, p.owner_name, ${words('p.owner_name')} AS name_words,
            ${addressKey('p.parcel_address')} AS parcel_key, ${addressKey('p.owner_address')} AS mail_key,
            p.owner_city, upper(trim(p.owner_state)) AS owner_state, p.community_council, ${EXEMPT} AS is_exempt,
            regexp_matches(upper(p.owner_name), '${COMPANY_WORDS}') AS is_company
     FROM reached r JOIN property_parcels p USING (parcel_id)`,
  ],
  // The people and organizations each owner is, and whether a reviewer said so, of the name or of what one is to another, not a rule alone.
  [
    'who_owner_names',
    `SELECT o.owner_id, coalesce(member.linked_id, m.linked_id) AS linked_id, bool_or(m.rule LIKE 'reviewed%' OR member.linked_id <> m.linked_id) AS by_reviewer
     FROM who_owner_parcels o
     JOIN name_links m ON m.source = 'property_parcels' AND m.record_key = o.parcel_id AND m.linked_id IS NOT NULL
     LEFT JOIN owner_groups g ON g.linked_id = m.linked_id
     LEFT JOIN owner_groups member ON member.group_id = g.group_id
     GROUP BY ALL`,
  ],
  // People the State's filings name behind a company that owns a listed dwelling, but for one who only accepts its legal mail.
  [
    'who_officials',
    `SELECT DISTINCT o.owner_id, ${words('f.official_name')} AS name_words
     FROM parcel_owner_officials f JOIN who_owner_parcels o USING (parcel_id)
     WHERE f.filed_as_person AND f.titles <> ['Registered Agent'] AND f.parcel_id IN (SELECT parcel_id FROM who_listings)`,
  ],
  // Voters taken for an owner, or for someone behind the owning company: a reviewer linked them, or the first name and surname
  // are both the owner's and the voter lives or gets mail at an address of the owner's.
  [
    'who_voters',
    `WITH names AS (
        SELECT DISTINCT owner_id, name_words FROM who_owner_parcels WHERE NOT is_company
        UNION SELECT owner_id, name_words FROM who_officials
     ),
     name_word AS (SELECT DISTINCT owner_id, name_words, unnest(name_words) AS word FROM names),
     voters AS (
        SELECT s.voter_id, ${words('s.last_name')} AS last_words, ${words('s.first_name')} AS first_words,
               ${addressKey('s.residence_address')} AS residence_key, ${addressKey('s.mailing_address1')} AS mail_key,
               s.residence_city, ${VOTED_LATELY} AS voted_lately
        FROM state_voters s
        WHERE s.residence_address NOT ILIKE 'PRIVATE%' AND split_part(regexp_replace(upper(s.last_name), '[^A-Z0-9]+', ' ', 'g'), ' ', 1) IN (SELECT word FROM name_word)
     ),
     named AS (
        SELECT DISTINCT n.owner_id, v.* FROM name_word n JOIN voters v ON v.last_words[1] = n.word
        WHERE len(v.first_words) > 0 AND list_has_all(n.name_words, v.first_words)
          AND list_has_all(list_filter(n.name_words, lambda x: NOT list_contains(v.first_words, x)), v.last_words)
     ),
     matched AS (
        SELECT n.owner_id, n.voter_id, n.residence_key, n.residence_city, n.voted_lately, false AS by_reviewer
        FROM named n
        WHERE EXISTS (
           SELECT 1 FROM who_owner_parcels o WHERE o.owner_id = n.owner_id
             AND (n.residence_key IN (o.parcel_key, o.mail_key) OR n.mail_key = o.mail_key OR starts_with(n.residence_key, o.parcel_key || ' ')))
        UNION ALL
        SELECT e.owner_id, v.voter_id, ${addressKey('v.residence_address')}, v.residence_city, ${VOTED_LATELY}, e.by_reviewer
        FROM who_owner_names e JOIN person_voters v ON v.person_id = e.linked_id JOIN state_voters s USING (voter_id)
        WHERE v.residence_address IS NOT NULL
     )
     SELECT owner_id, voter_id, any_value(residence_key) AS residence_key, any_value(residence_city) AS residence_city,
            bool_or(voted_lately) AS voted_lately, bool_or(by_reviewer) AS by_reviewer
     FROM matched GROUP BY 1, 2`,
  ],
  // Owners matched to a voter whose address is private on the list, by a reviewer's or a rule's link or by the same first name, surname
  // and mailing address. The precinct they vote in says whether they live in the Muni, never where in it: it has thousands of voters.
  // `place` is null where the precinct has no voter with a public address. `is_linked` is false for the report's own matches alone.
  [
    'who_precincts',
    `WITH names AS (
        SELECT DISTINCT owner_id, name_words FROM who_owner_parcels WHERE NOT is_company
        UNION SELECT owner_id, name_words FROM who_officials
     ),
     name_word AS (SELECT DISTINCT owner_id, name_words, unnest(name_words) AS word FROM names),
     -- A precinct is in the Muni if most of its voters with a public address live there.
     precincts AS (
        SELECT district_precinct, CASE WHEN avg((upper(trim(residence_city)) IN ${MUNI})::INTEGER) > 0.5 THEN 'muni' ELSE 'alaska' END AS place
        FROM state_voters WHERE residence_city IS NOT NULL AND district_precinct IS NOT NULL GROUP BY 1
     ),
     voters AS (
        SELECT s.voter_id, ${words('s.last_name')} AS last_words, ${words('s.first_name')} AS first_words, ${addressKey('s.mailing_address1')} AS mail_key,
               p.place, ${VOTED_LATELY} AS voted_lately
        FROM state_voters s LEFT JOIN precincts p USING (district_precinct)
        WHERE s.residence_address ILIKE 'PRIVATE%'
     ),
     matched AS (
        SELECT n.owner_id, v.voter_id, false AS by_reviewer, false AS is_linked
        FROM name_word n JOIN voters v ON v.last_words[1] = n.word JOIN who_owner_parcels o ON o.owner_id = n.owner_id AND v.mail_key IN (o.mail_key, o.parcel_key)
        WHERE len(v.first_words) > 0 AND list_has_all(n.name_words, v.first_words)
          AND list_has_all(list_filter(n.name_words, lambda x: NOT list_contains(v.first_words, x)), v.last_words)
        UNION ALL
        SELECT e.owner_id, p.voter_id, e.by_reviewer, true FROM who_owner_names e JOIN person_voters p ON p.person_id = e.linked_id WHERE p.residence_private
     ),
     each AS (SELECT owner_id, voter_id, bool_or(by_reviewer) AS by_reviewer, bool_or(is_linked) AS is_linked FROM matched GROUP BY 1, 2)
     SELECT owner_id, arg_min(place, (NOT voted_lately)::INTEGER * 10 + (place <> 'muni')::INTEGER) AS place, bool_or(voted_lately) AS voted_lately, bool_and(by_reviewer) AS by_reviewer, bool_or(is_linked) AS is_linked
     FROM each JOIN voters USING (voter_id) GROUP BY 1`,
  ],
  // Where the owner of each listed dwelling lives, by the first of the rules in \`Method.tsx\` that applies.
  [
    'who_homes',
    `WITH parcels AS (
        SELECT o.*, bool_or(v.residence_key = o.parcel_key OR starts_with(v.residence_key, o.parcel_key || ' ')) AS voter_here,
               bool_or((v.residence_key = o.parcel_key OR starts_with(v.residence_key, o.parcel_key || ' ')) AND v.voted_lately) AS voted_here,
               count(v.voter_id) > 0 AS has_voter
        FROM who_owner_parcels o LEFT JOIN who_voters v USING (owner_id)
        WHERE o.parcel_id IN (SELECT parcel_id FROM who_listings)
        GROUP BY ALL
     ),
     exempt AS (SELECT DISTINCT owner_id, 'muni' AS place FROM who_owner_parcels WHERE is_exempt),
     votes AS (
        -- The voter who voted lately first, then the place nearest the Muni.
        SELECT owner_id, arg_min(place, (NOT voted_lately)::INTEGER * 10 + (place <> 'muni')::INTEGER) AS place
        FROM (SELECT *, ${cityPlace('residence_city')} AS place FROM who_voters) GROUP BY 1
     ),
     -- A company counts as people if it is small, or if any parcel of the owner's, listed or not, is in a person's name.
     types AS (
        SELECT o.owner_id, CASE WHEN bool_or(NOT o.is_company AND o.parcel_id IN (SELECT parcel_id FROM who_listings)) THEN 'person'
                                WHEN bool_or(NOT o.is_company) OR bool_and(s.parcel_id IS NOT NULL) FILTER (WHERE o.parcel_id IN (SELECT parcel_id FROM who_listings)) THEN 'through_company'
                                ELSE 'company' END AS owner_type
        FROM who_owner_parcels o LEFT JOIN who_small_companies s USING (parcel_id) GROUP BY 1
     ),
     billed AS (SELECT owner_id, count(DISTINCT parcel_id) AS homes FROM parcels WHERE mail_key = parcel_key GROUP BY 1),
     ruled AS (
        SELECT p.*, e.place AS exempt_place, v.place AS voter_place, r.place AS precinct_place, r.by_reviewer AS precinct_reviewed,
               -- The site never says that someone it links to a voter whose address is private lives at a dwelling, or claims one as their home.
               CASE WHEN r.is_linked AND r.place IS NOT NULL AND (p.owner_state = 'AK' OR p.owner_state IS NULL OR r.voted_lately) THEN 'precinct'
                    WHEN r.is_linked THEN CASE WHEN p.owner_state IS NOT NULL OR p.owner_city IS NOT NULL THEN 'bill_elsewhere' ELSE 'none' END
                    WHEN p.is_exempt THEN 'exemption_here'
                    WHEN p.voter_here AND (p.owner_state = 'AK' OR p.owner_state IS NULL OR p.voted_here) THEN 'voter_here'
                    WHEN e.place IS NOT NULL THEN 'exemption_elsewhere'
                    -- A voter registered here whose tax bill leaves Alaska and who has not voted lately has probably moved.
                    WHEN v.place IS NOT NULL AND NOT coalesce(p.voter_here, false) THEN 'voter_elsewhere'
                    WHEN p.mail_key = p.parcel_key AND NOT p.is_company AND b.homes = 1 AND r.place IS DISTINCT FROM 'alaska' THEN 'bill_here'
                    WHEN r.place IS NOT NULL AND (p.owner_state = 'AK' OR p.owner_state IS NULL OR r.voted_lately) THEN 'precinct'
                    WHEN p.owner_state IS NOT NULL OR p.owner_city IS NOT NULL THEN 'bill_elsewhere'
                    ELSE 'none' END AS basis
        FROM parcels p LEFT JOIN exempt e USING (owner_id) LEFT JOIN votes v USING (owner_id) LEFT JOIN billed b USING (owner_id) LEFT JOIN who_precincts r USING (owner_id)
     )
     SELECT owner_id, parcel_id, basis,
            CASE WHEN basis LIKE 'exemption%' THEN 'exemption'
                 WHEN basis LIKE 'voter%' THEN CASE WHEN owner_id IN (SELECT owner_id FROM who_voters GROUP BY 1 HAVING bool_and(by_reviewer)) THEN 'voter_reviewed' ELSE 'voter_unchecked' END
                 WHEN basis = 'precinct' THEN CASE WHEN precinct_reviewed THEN 'voter_reviewed' ELSE 'voter_unchecked' END
                 WHEN basis LIKE 'bill%' THEN 'bill' END AS evidence,
            owner_type, is_company, is_exempt, coalesce(voter_here, false) AS voter_here, has_voter, mail_key = parcel_key AS billed_here,
            -- A company lives nowhere, so one whose parcel has an exemption is only in the Muni.
            CASE WHEN basis IN ('exemption_here', 'voter_here', 'bill_here') THEN CASE WHEN owner_type = 'company' THEN 'muni' ELSE 'property' END
                 WHEN basis = 'exemption_elsewhere' THEN exempt_place
                 WHEN basis = 'voter_elsewhere' THEN voter_place
                 WHEN basis = 'precinct' THEN precinct_place
                 WHEN basis = 'none' THEN 'unknown'
                 WHEN owner_state = 'AK' THEN ${cityPlace('owner_city')}
                 ELSE 'outside' END AS place
     FROM ruled JOIN types USING (owner_id)`,
  ],
  // Each host and co-host of a dwelling whose owner is known, and whether anything ties the host to that owner.
  [
    'who_ties',
    `WITH pairs AS (SELECT DISTINCT l.host_id, l.host_name, l.dwelling_id, l.parcel_id, h.owner_id FROM who_runs l JOIN who_homes h USING (parcel_id)),
     -- Hosts with so many owners that one is likely to share a name with them by chance.
     busy AS (SELECT host_id FROM pairs GROUP BY 1 HAVING count(DISTINCT owner_id) > 2),
     owner_words AS (SELECT owner_id, ${telling('list_distinct(flatten(list(name_words)))')} AS name_words FROM who_owner_parcels GROUP BY 1),
     official_words AS (SELECT owner_id, ${telling('list_distinct(flatten(list(name_words)))')} AS name_words FROM who_officials GROUP BY 1),
     host_names_linked AS (
        SELECT DISTINCT r.host_id, m.linked_id, e.kind, ${words('e.name')} AS name_words, ${addressKey('v.residence_address')} AS home_key
        FROM who_runs r JOIN who_profiles m USING (profile) JOIN people_and_orgs e USING (linked_id) LEFT JOIN person_voters v ON v.person_id = m.linked_id
     ),
     related AS (
        SELECT linked_id, org_id AS other_id FROM org_relations WHERE relation IN ('manages_for', 'associated_with')
        UNION SELECT org_id, linked_id FROM org_relations WHERE relation = 'associated_with'
     ),
     linked AS (
        SELECT DISTINCT p.host_id, p.owner_id
        FROM pairs p JOIN host_names_linked h USING (host_id) JOIN owner_words w USING (owner_id) LEFT JOIN official_words f USING (owner_id)
        WHERE EXISTS (SELECT 1 FROM who_owner_names o WHERE o.owner_id = p.owner_id
                      AND (o.linked_id = h.linked_id OR EXISTS (SELECT 1 FROM related r WHERE r.linked_id = h.linked_id AND r.other_id = o.linked_id)))
           OR len(list_intersect(${telling('h.name_words')}, w.name_words)) >= 2
           OR (h.kind = 'person' AND len(list_intersect(${telling('h.name_words')}, coalesce(f.name_words, []))) >= 2)
           -- One word in common, such as a surname, says nothing of a host with many owners.
           OR (p.host_id NOT IN (SELECT host_id FROM busy)
               AND CASE WHEN h.kind = 'person' THEN list_contains(w.name_words, h.name_words[-1]) ELSE len(list_intersect(${telling('h.name_words')}, w.name_words)) = 1 END)
           OR h.home_key IN (SELECT o.mail_key FROM who_owner_parcels o WHERE o.owner_id = p.owner_id)
     ),
     nicknames(short, long) AS (VALUES ${NICKNAMES}),
     first_names AS (
        SELECT DISTINCT host_id, word FROM (SELECT DISTINCT host_id, unnest(${telling(words('host_name'))}[:3]) AS word FROM pairs) WHERE len(word) > 2
     ),
     host_names AS (SELECT host_id, word FROM first_names UNION SELECT host_id, long FROM first_names JOIN nicknames ON short = word),
     named AS (
        SELECT DISTINCT p.host_id, p.owner_id
        FROM pairs p JOIN host_names n USING (host_id) JOIN owner_words w USING (owner_id) LEFT JOIN official_words f USING (owner_id)
        WHERE (list_contains(w.name_words, n.word) OR list_contains(f.name_words, n.word))
          AND p.host_id NOT IN (SELECT host_id FROM busy)
     )
     SELECT DISTINCT p.host_id, p.dwelling_id, p.owner_id, l.host_id IS NOT NULL OR n.host_id IS NOT NULL AS is_owner
     FROM pairs p LEFT JOIN linked l USING (host_id, owner_id) LEFT JOIN named n USING (host_id, owner_id)`,
  ],
  // Co-hosts who work for another operator: they host nothing themselves, have no tie to an owner, and every dwelling they help run, for
  // two or more owners, is also run by the other. They count as part of it.
  [
    'who_teams',
    `WITH each AS (
        SELECT r.host_id, bool_and(r.is_cohost) AS only_cohosts, list(DISTINCT r.dwelling_id) AS dwellings, count(DISTINCT t.owner_id) AS owners, bool_or(coalesce(t.is_owner, false)) AS is_tied
        FROM who_runs r LEFT JOIN who_ties t USING (host_id, dwelling_id) GROUP BY 1 HAVING count(DISTINCT t.owner_id) >= ${STAFF_OWNERS}
     )
     SELECT s.host_id, arg_max(m.host_id, (len(m.dwellings), NOT m.only_cohosts, m.host_id)) AS team_id
     FROM each s JOIN each m ON list_has_all(m.dwellings, s.dwellings)
          AND (len(m.dwellings), NOT m.only_cohosts, m.host_id) > (len(s.dwellings), NOT s.only_cohosts, s.host_id)
     WHERE s.only_cohosts AND NOT s.is_tied GROUP BY 1`,
  ],
  // `who_runs` and `who_ties` with each co-host who works for another operator under its id.
  [
    'who_hosting',
    `SELECT r.* EXCLUDE (host_id), coalesce(t.team_id, r.host_id) AS host_id, t.team_id IS NOT NULL AS is_staff FROM who_runs r LEFT JOIN who_teams t USING (host_id)`,
  ],
  [
    'who_hosting_ties',
    `SELECT coalesce(m.team_id, t.host_id) AS host_id, t.dwelling_id, t.owner_id, bool_or(t.is_owner) AS is_owner FROM who_ties t LEFT JOIN who_teams m USING (host_id) GROUP BY 1, 2, 3`,
  ],
  [
    'who_hosts',
    `WITH tied AS (
        -- The owner a host is, or is close to. One tied to several is the one with the most dwellings they run.
        SELECT host_id, arg_max(owner_id, (n, owner_id)) AS owner_id FROM (SELECT host_id, owner_id, count(*) AS n FROM who_hosting_ties WHERE is_owner GROUP BY 1, 2) GROUP BY 1
     ),
     own_homes AS (
        SELECT t.host_id, bool_or(h.place = 'property') AS on_property, ${nearest('h.place')} FILTER (WHERE h.place <> 'property') AS place
        FROM who_hosting_ties t JOIN who_hosting l USING (host_id, dwelling_id) JOIN who_homes h USING (parcel_id) WHERE t.is_owner GROUP BY 1
     ),
     -- Where the person or company behind the profile lives or has its office, by the best source there is.
     found AS (
        SELECT r.host_id, arg_min(CASE WHEN p.place LIKE '%, AK' THEN ${cityPlace("regexp_replace(p.place, ', AK$', '')")} ELSE 'outside' END, (list_position(${HOST_BASES}, p.basis), p.place)) AS place,
               arg_min(p.basis, (list_position(${HOST_BASES}, p.basis), p.place)) AS basis
        FROM (SELECT DISTINCT host_id, profile FROM who_hosting WHERE NOT is_staff) r JOIN who_profiles USING (profile) JOIN linked_places p USING (linked_id)
        WHERE p.place IS NOT NULL AND list_contains(${HOST_BASES}, p.basis) GROUP BY 1
     )
     SELECT h.host_id, any_value(k.owner_id) AS owner_id,
            CASE WHEN any_value(o.on_property) THEN 'property' ELSE coalesce(any_value(o.place), any_value(f.place), 'unknown') END AS place,
            CASE any_value(f.basis) WHEN 'voter_residence' THEN 'voter_reviewed' WHEN 'owner_mail' THEN 'bill' ELSE CASE WHEN count(f.basis) > 0 THEN 'license' END END AS evidence
     FROM who_hosting h LEFT JOIN tied k USING (host_id) LEFT JOIN own_homes o USING (host_id) LEFT JOIN found f USING (host_id)
     GROUP BY 1`,
  ],
  // Who operates each dwelling. An operator tied to an owner has the owner's id, and any other has a host's. `is_own` is whether they are
  // the dwelling's owner, or someone close to them. `fleet` is how many dwellings the operator runs.
  [
    'who_operating',
    `SELECT *, count(*) OVER (PARTITION BY operator_id)::INTEGER AS fleet FROM (
        SELECT r.dwelling_id, coalesce(h.owner_id, 'host ' || r.host_id) AS operator_id, bool_or(coalesce(t.is_owner, false)) AS is_own
        FROM who_hosting r JOIN who_hosts h USING (host_id) LEFT JOIN who_hosting_ties t USING (host_id, dwelling_id) GROUP BY 1, 2
     )`,
  ],
  [
    'who_dwellings',
    `WITH listed AS (
        SELECT dwelling_id, parcel_id, any_value(community_council) AS community_council, bool_or(is_whole) AS is_whole, list(DISTINCT listing_id) AS listing_ids FROM who_listings GROUP BY 1, 2
     ),
     operated AS (
        SELECT dwelling_id, list(operator_id ORDER BY operator_id) AS operator_ids, coalesce(list(operator_id ORDER BY operator_id) FILTER (WHERE is_own), []) AS own_operator_ids,
               bool_or(is_own) AS by_owner, max(fleet) FILTER (WHERE NOT is_own) AS other_fleet
        FROM who_operating GROUP BY 1
     ),
     cohosts AS (SELECT dwelling_id, list(DISTINCT host_name) AS cohosts FROM who_hosting WHERE is_cohost AND host_name IS NOT NULL GROUP BY 1)
     SELECT l.*, h.owner_id, coalesce(h.place, 'unknown') AS place, coalesce(h.basis, 'none') AS basis, h.evidence,
            coalesce(h.is_company, false) AS is_company, h.is_exempt, h.voter_here, h.has_voter, h.billed_here,
            CASE WHEN h.owner_id IS NULL THEN NULL WHEN h.owner_type = 'company' THEN 'company' WHEN h.is_company THEN 'small_company'
                 WHEN regexp_matches(replace(upper(p.owner_name), '.', ''), '${TRUST_WORDS}|\\b(TRU|TTEES?|LIV)\\b') THEN 'trust' ELSE 'person' END AS sort,
            coalesce(c.cohosts, []) AS cohosts, o.operator_ids, o.own_operator_ids,
            CASE WHEN h.owner_id IS NULL THEN 'unknown' ELSE
              CASE WHEN o.by_owner THEN CASE WHEN o.other_fleet IS NULL THEN 'owner' WHEN o.other_fleet >= ${LARGE_OPERATOR} THEN 'owner_large' ELSE 'owner_small' END
                   WHEN o.other_fleet >= ${LARGE_OPERATOR} THEN 'large' ELSE 'small' END END AS operated_by
     FROM listed l JOIN operated o USING (dwelling_id) LEFT JOIN cohosts c USING (dwelling_id)
     LEFT JOIN who_homes h USING (parcel_id) LEFT JOIN property_parcels p USING (parcel_id)`,
  ],
  // Every owner and operator, by the id the report counts them under, with the record that opens for each.
  [
    'who_people',
    `WITH held AS (SELECT DISTINCT owner_id, parcel_id FROM who_dwellings WHERE owner_id IS NOT NULL),
     named AS (
        SELECT h.owner_id, arg_min(o.owner_name, (o.is_company, o.parcel_id)) AS label, array_to_string(list(DISTINCT o.owner_name ORDER BY o.owner_name), '; ') AS owner_names,
               array_to_string(list_sort(list_distinct(flatten(list(coalesce(s.people, []))))), ', ') AS company_people, min(h.parcel_id) AS parcel_id
        FROM held h JOIN who_owner_parcels o USING (owner_id, parcel_id) LEFT JOIN who_small_companies s USING (parcel_id) GROUP BY 1
     ),
     linked AS (
        SELECT h.owner_id, list(DISTINCT m.linked_id ORDER BY m.linked_id) AS linked_ids
        FROM held h JOIN name_links m ON m.source = 'property_parcels' AND m.record_key = h.parcel_id AND m.linked_id IS NOT NULL GROUP BY 1
     ),
     host_links AS (SELECT host_id, list(DISTINCT linked_id ORDER BY linked_id) AS linked_ids FROM who_hosting JOIN who_profiles USING (profile) WHERE NOT is_staff GROUP BY 1),
     runs AS (SELECT operator_id, count(*)::INTEGER AS runs, list(dwelling_id) AS dwelling_ids FROM who_operating GROUP BY 1),
     owned AS (
        SELECT owner_id, arg_min(sort, list_position(${SORT_LIST}, sort)) AS sort, count(*)::INTEGER AS owns, list(dwelling_id) AS dwelling_ids,
               (SELECT coalesce(list(DISTINCT r.profile) FILTER (WHERE r.profile NOT LIKE 'profile %'), []) FROM who_hosting r JOIN who_dwellings o USING (dwelling_id) WHERE o.owner_id = d.owner_id) AS host_ids
        FROM who_dwellings d WHERE owner_id IS NOT NULL GROUP BY 1
     ),
     -- The nearest place, at a dwelling before any other.
     homes AS (
        SELECT owner_id, arg_min(place, rank) AS place, arg_min(evidence, (rank, list_position(['exemption', 'voter_reviewed', 'voter_unchecked', 'bill'], evidence))) AS evidence
        FROM (SELECT *, list_position(['property', 'muni', 'alaska', 'outside', 'unknown'], place) AS rank FROM who_homes) GROUP BY 1
     ),
     hosted AS (
        SELECT host_id, arg_min(host_name, (is_staff, profile <> host_id, is_cohost, host_name)) AS label, min(listing_id) AS listing_id,
               coalesce(list(DISTINCT profile) FILTER (WHERE profile NOT LIKE 'profile %'), []) AS host_ids
        FROM who_hosting GROUP BY 1
     )
     SELECT o.owner_id AS id, label, sort, coalesce(e.linked_ids, []) AS linked_ids, nullif(owner_names, label) AS owner_names, nullif(company_people, '') AS company_people,
            homes.place, homes.evidence, o.owns, coalesce(r.runs, 0) AS runs, list_distinct(list_concat(o.dwelling_ids, coalesce(r.dwelling_ids, []))) AS dwelling_ids, host_ids, 'parcel' AS opens_type, parcel_id AS opens_id
     FROM owned o JOIN named USING (owner_id) JOIN homes USING (owner_id) LEFT JOIN linked e USING (owner_id) LEFT JOIN runs r ON r.operator_id = o.owner_id
     UNION ALL
     SELECT 'host ' || host_id, coalesce(label, 'Name not given'), 'not_owner', coalesce(e.linked_ids, []), NULL, NULL, h.place, h.evidence, 0, r.runs, r.dwelling_ids, host_ids,
            -- One known only as a co-host has no host record, so whom they are linked to opens, or a listing they help run.
            CASE WHEN len(host_ids) > 0 THEN 'host' WHEN len(e.linked_ids) > 0 THEN CASE WHEN e.linked_ids[1] LIKE 'psn%' THEN 'person' ELSE 'company' END ELSE 'listing' END,
            CASE WHEN len(host_ids) > 0 THEN host_ids[1] WHEN len(e.linked_ids) > 0 THEN e.linked_ids[1] ELSE listing_id END
     FROM hosted JOIN who_hosts h USING (host_id) JOIN runs r ON r.operator_id = 'host ' || host_id LEFT JOIN host_links e USING (host_id)
     WHERE h.owner_id IS NULL`,
  ],
];

/** Builds the `who_*` tables. The record tables must be ready. */
export async function prepareOwners(db: SiteDatabase): Promise<void> {
  for (const [name, sql] of TABLES) await db.createTable(name, `CREATE OR REPLACE TABLE ${name} AS ${sql}`);
}

export const OWNED_DWELLINGS_SQL = 'SELECT * FROM who_dwellings ORDER BY dwelling_id';
export const OWNERS_AND_OPERATORS_SQL: Query<{ id: string; sort: string; place: string }> = 'SELECT id, sort, place FROM who_people ORDER BY id';
/** Every dwelling in each community council, rented or not. */
export const COUNCIL_DWELLINGS_SQL: Query<{ community_council: string | null; dwellings: number }> = 'SELECT community_council, count(*)::INTEGER AS dwellings FROM dwelling_records GROUP BY 1';

/** What each dwelling earned over the finished months. A listing of several dwellings counts an equal part of its earnings for each, and all of its nights. */
export const dwellingEarningsSql = (model: Model): Query<{ id: string; revenue: number; nights: number; booked: number }> => {
  const { revenue, booked } = MODEL_COLUMNS[model];
  return `
  SELECT w.dwelling_id AS id, sum(e.revenue / w.shared) AS revenue, max(e.nights) AS nights, least(1, sum(e.booked) / max(e.nights)) AS booked
  FROM (SELECT dwelling_id, listing_id, count(*) OVER (PARTITION BY listing_id) AS shared FROM who_listings) w
  JOIN (SELECT listing_id::VARCHAR AS listing_id, sum(${revenue}) AS revenue, sum(${booked}) AS booked, sum(nights) AS nights
        FROM est_listing_months WHERE month <= ${LAST_MONTH_SQL} GROUP BY 1) e USING (listing_id)
  GROUP BY 1`;
};
