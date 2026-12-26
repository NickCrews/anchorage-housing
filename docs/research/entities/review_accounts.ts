/**
 * The fifth review: the voters behind people already recorded, and who the
 * hosts and co-hosts are that no rule links.
 *
 * An agent's review, recorded with decided_by 'claude'. Each command prints
 * lines for `pnpm names apply`; run from the repo root, on a database
 * `pnpm names load` has loaded:
 *
 *     node docs/research/entities/review_accounts.ts voters DB > voters.jsonl
 *     node docs/research/entities/review_accounts.ts hosts DB > hosts.jsonl
 *     node docs/research/entities/review_accounts.ts hosts DB --shuffle SEED > /dev/null
 *
 * voters: a person recorded without a voter is the one voter of their name with
 * evidence beyond it in `person_voter_proposals`, when no middle name disagrees.
 *
 * hosts: Airbnb shows a first name. A voter fits an account when it is their
 * first name, a nickname of it, or their middle name, and the records behind
 * the account's listings tie them to it by one of:
 *
 * - named: one record gives their first name and surname: the parcel's owner,
 *   the registrant, the one State licensee trading under the registrant's name,
 *   or an official of a company that is any of these;
 * - surname and address: one of those records gives their surname, and they
 *   live or get mail where the owner or licensee gets mail, or at the rental;
 * - surname, or address, alone, for a first name as shown.
 *
 * A tie counts only when chance is an unlikely reason for it: the voters
 * expected to have both the first name and the surname, or the first name and
 * one of the homes at the address, are below MAX_SURNAME_CHANCE or MAX_CHANCE. Being named does not
 * need that, but the name has to be one voter's, or at an address.
 *
 * The account is that voter when nobody else is tied to it as well, and they
 * are tied to at least half of its listings. An account that shows two people
 * needs one voter for each. With --shuffle the accounts swap names, so what it
 * still finds is chance.
 */

import { connect } from '../../../packages/db/src/connect.ts';
import { addressKeyText } from '../../../packages/db/src/nameViews.ts';

const [command, dbPath, flag, seed] = process.argv.slice(2);
if (!dbPath || (command !== 'voters' && command !== 'hosts')) throw new Error('usage: review_accounts.ts voters|hosts DB [--shuffle SEED]');
const MIN_COVERAGE = 0.5;
const MAX_CHANCE = 0.02;
/** Stricter for a surname alone: every word of every name behind the listings is a try at one. */
const MAX_SURNAME_CHANCE = 0.002;
/** An address with more voters is a building, a shelter or a mailbox store. */
const MAX_RESIDENTS = 8;

const NICKNAMES = `
ABBY=ABIGAIL ALEX=ALEXANDER ALEX=ALEXANDRA ALEXANDRA=ALI ALEXANDRA=ALLIE ALLIE=ALLISON ALLISON=ALLY AMANDA=MANDY ANDREW=ANDY ANDREW=DREW ANGELA=ANGIE
ANN=ANNE ANN=ANNIE ANNE=ANNIE ANTHONY=TONY BARB=BARBARA BEAU=BEAUREGARD BECCA=REBECCA BECKY=REBECCA BEN=BENJAMIN BETH=ELIZABETH BILL=WILLIAM
BILLY=WILLIAM BOB=ROBERT BOBBY=ROBERT BRAD=BRADLEY CATHERINE=CATHY CATHERINE=KATE CATHERINE=KATHERINE CATHY=KATHLEEN CHARLES=CHUCK CHRIS=CHRISTINA
CHRIS=CHRISTINE CHRIS=CHRISTOPHER CHRISTINA=TINA CINDY=CYNTHIA DAN=DANIEL DANIEL=DANNY DANIELLE=DANNI DAVE=DAVID DEB=DEBORAH DEB=DEBRA DEBBIE=DEBORAH
DEBBIE=DEBRA DICK=RICHARD DON=DONALD DOUG=DOUGLAS ED=EDWARD EDDIE=EDWARD EDWARD=TED ELISABETH=LISA ELIZABETH=LIBBY ELIZABETH=LIZ EUGENE=GENE
FRANCIS=FRANK FRED=FREDERICK GABBY=GABRIELLE GABE=GABRIEL GERALD=GERRY GERALD=JERRY GINNA=VIRGINIA GREG=GREGORY GWENDOLYN=WENDY HANK=HENRY III=TREY
JACK=JOHN JACOB=JAKE JAMES=JIM JAMES=JIMMY JAN=JANET JAN=JANICE JEFF=JEFFREY JENNIFER=JENNY JEROME=JERRY JO=JOANNE JOAN=JONI JOANNE=JONI JOE=JOSEPH
JOEY=JOSEPH JON=JONATHAN JOSEPHINE=JOSI JOSH=JOSHUA JUDITH=JUDY KATE=KATHERINE KATE=KATHLEEN KATE=KATHRYN KATHERINE=KATHY KATHERINE=KATIE
KATHERINE=KATY KATHLEEN=KATHY KATHLEEN=KATIE KATHRYN=KATHY KATHRYN=KATIE KATHRYN=KATY KELLEY=KELLY KEN=KENNETH KENNETH=KENNY KEVAN=KEVIN KIM=KIMBERLY
KIMBERLY=KIMMIE KRISTINA=KRISTY KRISTINE=KRISTY LARRY=LAWRENCE LEN=LEONARD LINDSAY=LINDSEY LORI=LORRAINE LOU=LOUIS LYNN=LYNNE MAGGIE=MARGARET
MANNY=MANUEL MARGARET=MARGE MARGARET=MOLLY MARGARET=PEGGY MARTIN=MARTY MARY=MOLLY MATT=MATTHEW MAX=MAXWELL MEG=MEGAN MEL=MELANIE MEL=MELISSA
MICHAEL=MICKEY MICHAEL=MIKE MICHELE=SHELLY MICHELLE=SHELLY MIM=MIRIAM MITCH=MITCHELL NAN=NANCY NATE=NATHAN NATE=NATHANIEL NATHAN=NATHANIEL
NICHOLAS=NICK NICKI=NICOLE NICOLE=NIKKI NORM=NORMAN PAM=PAMELA PAT=PATRICIA PAT=PATRICK PATRICIA=PATTY PATRICIA=TRICIA PATRICIA=TRISH PETE=PETER
PHIL=PHILIP PHIL=PHILLIP RANDALL=RANDY RAY=RAYMOND REBECCA=REBEKAH RICHARD=RICK ROB=ROBERT RON=RONALD RUSS=RUSSELL SAM=SAMANTHA SAM=SAMUEL
SANDI=SANDRA SANDRA=SANDY SARA=SARAH STACEY=STACY STEPH=STEPHANIE STEPHEN=STEVE STEPHEN=STEVEN STEVE=STEVEN STU=STUART SUE=SUSAN SUE=SUZANNE
SUSAN=SUSIE TAMARA=TAMMIE TAMARA=TAMMY TED=THEODORE TERESA=TERRI TERESA=TERRY TERESA=THERESA TERRANCE=TERRY TERRENCE=TERRY THERESA=TRACY THOMAS=TOM
TIM=TIMOTHY TOBIAS=TOBY VAL=VALERIE VICKI=VICTORIA WES=WESLEY WILL=WILLIAM ZACH=ZACHARY
`;

/** What a note says of an address when the voter list withholds the residence. The files are public. */
const HIDDEN = 'an address that agrees';

const db = await connect(dbPath);

if (command === 'voters') {
  const rows = await db.rows<{ linked_id: string; voter_id: string; evidence: string[]; hidden: boolean }>(`
    WITH likely AS (SELECT * FROM person_voter_proposals WHERE len(evidence) > 0 AND middle_name_agrees IS NOT FALSE)
    SELECT linked_id, voter_id, evidence, residence_address IS NULL AS hidden FROM likely
    WHERE voter_id NOT IN (SELECT voter_id FROM former_state_voters)
    QUALIFY count(*) OVER (PARTITION BY linked_id) = 1 ORDER BY linked_id`);
  for (const r of rows)
    console.log(JSON.stringify({ former_id: r.linked_id, linked_id: `psnvoter${r.voter_id}`, note: `the one voter of the name with ${r.hidden ? HIDDEN : `evidence: ${r.evidence.join(', ')}`}` }));
  console.error(`${rows.length} people`);
  db.close();
  process.exit();
}

const words = (e: string) =>
  `list_filter(string_split_regex(regexp_replace(upper(coalesce(${e}, '')), '[''’]', '', 'g'), '[^A-Z0-9]+'), lambda w: w <> '')`;
const temp = (name: string, query: string) => db.run(`CREATE TEMP TABLE ${name} AS ${query}`);

await temp('mentions', 'SELECT * FROM name_mentions_resolved');
await temp('nick', `SELECT DISTINCT unnest([p[1], p[2]]) AS shown, unnest([p[2], p[1]]) AS given
  FROM (SELECT string_split(unnest(string_split_regex(trim('${NICKNAMES.trim()}'), '\\s+')), '=') AS p)`);
await temp('account', `SELECT name_key, any_value(name) AS name, ${words('any_value(name)')} AS w FROM mentions
  WHERE role IN ('host', 'cohost') AND status = 'unlinked' AND str_active GROUP BY name_key`);
if (flag === '--shuffle')
  await db.run(`CREATE OR REPLACE TEMP TABLE account AS
    WITH a AS (SELECT name_key, row_number() OVER (ORDER BY name_key) AS n FROM account),
      b AS (SELECT name, w, row_number() OVER (ORDER BY hash(name_key || '${seed}')) AS n FROM account)
    SELECT name_key, name, w FROM a JOIN b USING (n)`);
await temp('part', `SELECT name_key, i, regexp_extract(p[i], '^\\W*([A-Z]{2,})', 1) AS shown, len(p) AS parts
  FROM (SELECT name_key, string_split_regex(upper(regexp_replace(name, '\\(.*', '')), '\\s*(&|,|/|\\bAND\\b)\\s*') AS p FROM account), unnest(range(1, len(p) + 1)) AS t(i)`);
await temp('run', `
  SELECT 'AIRBNB HOST ' || host_id AS name_key, listing_id, registration_id, registration_parcel_id AS parcel_id FROM listings_active_with_registration
  UNION
  SELECT coalesce('AIRBNB HOST ' || c.host_id, 'AIRBNB COHOST ' || c.host_profile_id), listing_id, l.registration_id, l.registration_parcel_id
  FROM listings_active_with_registration l JOIN listing_cohosts c USING (listing_id)`);
await temp('licensee', `
  SELECT t.name_key AS trade_key, l.name, l.name_key, l.address_key FROM mentions t
  JOIN mentions l ON l.record_key = t.record_key AND l.source = t.source AND l.role = 'licensee'
  WHERE t.role = 'trade_name' AND t.name_key IN (SELECT name_key FROM mentions WHERE role = 'registrant')
  QUALIFY count(DISTINCT l.name_key) OVER (PARTITION BY t.name_key) = 1`);
// Each record behind a listing: what it is, its name and where it gets mail.
await temp('record', `
  SELECT DISTINCT run.listing_id, 'owner' AS what, o.name, o.name_key, o.address_key FROM run JOIN mentions o ON o.role = 'owner' AND o.record_key = run.parcel_id
  UNION SELECT run.listing_id, 'registrant', g.name, g.name_key, '' FROM run JOIN mentions g ON g.role = 'registrant' AND g.record_key = run.registration_id
  UNION SELECT run.listing_id, 'licensee', l.name, l.name_key, l.address_key
    FROM run JOIN mentions g ON g.role = 'registrant' AND g.record_key = run.registration_id JOIN licensee l ON l.trade_key = g.name_key`);
await temp('said', `
  SELECT listing_id, what, name, string_split(name_key, ' ') AS w FROM record
  UNION SELECT r.listing_id, 'official', concat_ws(' ', o.official_first_name, o.official_last_or_entity_name) || ' of ' || r.name,
    ${words("concat_ws(' ', o.official_first_name, o.official_last_or_entity_name)")}
  FROM record r JOIN state_company_names s ON s.name_key = r.name_key
  JOIN state_entity_officials o ON o.parent_entity_number = s.entity_number WHERE o.official_first_name IS NOT NULL`);
await temp('mail', `SELECT DISTINCT listing_id, what, address_key FROM record
  WHERE address_key <> '' AND address_key NOT IN (SELECT address_key FROM curated_mail_drops)
  UNION SELECT run.listing_id, 'rental', ${addressKeyText('parcel_address', "regexp_extract(g.address, '(\\d{5})(-\\d{4})?\\s*$', 1)")}
  FROM run JOIN property_parcels USING (parcel_id) JOIN mentions g ON g.role = 'registrant' AND g.record_key = run.registration_id
  WHERE regexp_matches(g.address, '\\d{5}(-\\d{4})?\\s*$')`);

const home = `regexp_replace(regexp_replace(upper(residence_address), '\\bLP\\b', 'LOOP'), '\\bWY\\b', 'WAY')`;
await temp('voter', `
  SELECT voter_id, residence_address = 'PRIVATE' AS hidden, ${words('first_name')} AS f, ${words('middle_name')} AS mid, ${words('last_name')} AS l,
    concat_ws(' ', first_name, middle_name, last_name, suffix_name) AS name,
    count(*) OVER (PARTITION BY first_name, last_name) AS namesakes, count(*) OVER (PARTITION BY split_part(first_name, ' ', 1)) AS same_first,
    count(*) OVER (PARTITION BY last_name) AS same_last, count(*) OVER () AS voters,
    list_distinct([CASE WHEN residence_address <> 'PRIVATE' THEN ${addressKeyText(home, 'residence_zip')} END, ${addressKeyText('mailing_address1', 'mailing_zip')}]) AS homes
  FROM state_voters WHERE first_name IS NOT NULL`);
await temp('resident', `SELECT address_key, voter_id, count(*) OVER (PARTITION BY address_key) AS residents
  FROM (SELECT DISTINCT voter_id, unnest(homes) AS address_key FROM voter) WHERE address_key IN (SELECT address_key FROM mail)`);
await temp('fit', `
  WITH g AS (SELECT DISTINCT name_key, i, parts, shown, shown AS given, false AS nick FROM part WHERE shown <> ''
    UNION SELECT name_key, i, parts, p.shown, given, true FROM part p JOIN nick ON nick.shown = p.shown)
  SELECT g.name_key, i, parts, voter_id, bool_or(NOT nick AND given = f[1]) AS as_shown, bool_or(given = mid[1]) AS by_middle FROM g JOIN voter ON given = f[1] OR given = mid[1] GROUP BY ALL`);
await temp('tie', `
  WITH called AS (
    SELECT f.name_key, f.i, f.voter_id, run.listing_id, s.what, s.name,
      list_contains(s.w, v.f[1]) OR f.by_middle AND list_contains(s.w, v.mid[1]) AS named
    FROM fit f JOIN run USING (name_key) JOIN said s USING (listing_id) JOIN voter v ON v.voter_id = f.voter_id AND list_has_all(s.w, v.l) AND len(v.l[1]) > 1
      -- A name that is only a surname and that word again names nobody.
      AND NOT list_contains(v.l, v.f[1])
  ), lives AS (
    SELECT f.name_key, f.i, f.voter_id, run.listing_id, m.what, residents
    FROM fit f JOIN run USING (name_key) JOIN mail m USING (listing_id) JOIN resident t ON t.address_key = m.address_key AND t.voter_id = f.voter_id
    WHERE residents <= ${MAX_RESIDENTS}
  )
  SELECT coalesce(c.name_key, h.name_key) AS name_key, coalesce(c.i, h.i) AS i, coalesce(c.voter_id, h.voter_id) AS voter_id, coalesce(c.listing_id, h.listing_id) AS listing_id,
    c.what AS called_by, c.name AS called, coalesce(c.named, false) AS named, h.what AS lives_at, h.residents
  FROM called c FULL JOIN lives h ON h.name_key = c.name_key AND h.i = c.i AND h.voter_id = c.voter_id AND h.listing_id = c.listing_id`);
await temp('tied', `
  SELECT t.name_key, t.i, f.parts, t.voter_id, v.name, v.hidden, count(DISTINCT t.listing_id) AS listings,
    CASE WHEN bool_or(named AND lives_at IS NOT NULL) THEN 1
      WHEN bool_or(called IS NOT NULL AND lives_at IS NOT NULL) THEN 2
      WHEN bool_or(named) AND any_value(v.namesakes) = 1 THEN 2
      WHEN any_value(f.as_shown) AND bool_or(called IS NOT NULL) AND any_value(v.namesakes) = 1
        AND any_value(v.same_first * v.same_last / v.voters) < ${MAX_SURNAME_CHANCE} THEN 3
      WHEN any_value(f.as_shown) AND any_value(v.same_first / v.voters) * min(residents) < ${MAX_CHANCE} THEN 4
    END AS tier,
    list_sort(list(DISTINCT CASE WHEN named THEN 'named by the ' ELSE 'surname of the ' END || called_by || ' ' || called) FILTER (called IS NOT NULL)) AS calls,
    list(DISTINCT CASE lives_at WHEN 'rental' THEN 'lives or gets mail at the rental' ELSE 'at the ' || lives_at || '''s mailing address' END) FILTER (lives_at IS NOT NULL) AS places
  FROM tie t JOIN fit f ON f.name_key = t.name_key AND f.i = t.i AND f.voter_id = t.voter_id JOIN voter v ON v.voter_id = t.voter_id
  GROUP BY t.name_key, t.i, f.parts, t.voter_id, v.name, v.hidden`);
const rows = await db.rows<{ name_key: string; shown: string; parts: number; i: number; voter_id: string; name: string; tier: number; listings: number; total: number; hidden: boolean; calls: string[] | null; places: string[] | null }>(`
  WITH likely AS (SELECT * FROM tied WHERE tier IS NOT NULL QUALIFY rank() OVER (PARTITION BY name_key, i ORDER BY tier) = 1),
    one AS (SELECT * FROM likely QUALIFY count(*) OVER (PARTITION BY name_key, i) = 1),
    total AS (SELECT name_key, count(DISTINCT listing_id) AS total FROM run GROUP BY name_key)
  SELECT name_key, a.name AS shown, parts::INTEGER AS parts, i::INTEGER AS i, voter_id, one.name, tier::INTEGER AS tier, listings::INTEGER AS listings, total::INTEGER AS total, hidden, calls, places
  FROM one JOIN total USING (name_key) JOIN account a USING (name_key)
  WHERE listings >= ${MIN_COVERAGE} * total
    AND ('psnvoter' || voter_id) NOT IN (SELECT linked_id FROM name_facts f WHERE f.name_key = one.name_key AND f.verdict = 'is_not')
  QUALIFY count(*) OVER (PARTITION BY name_key) = parts AND count(DISTINCT voter_id) OVER (PARTITION BY name_key) = parts
  ORDER BY name_key, i`);
const TIERS = { 1: 'named, and at an address', 2: 'named, or surname and address', 3: 'surname', 4: 'address' } as const;
const tally: Record<string, number> = {};
for (const r of rows) {
  const why = [...(r.calls ?? []).slice(0, 2), ...(r.hidden && r.places ? [HIDDEN] : (r.places ?? []))].join('; ');
  const share = r.listings === r.total ? `all ${r.total}` : `${r.listings} of ${r.total}`;
  tally[TIERS[r.tier as 1]] = (tally[TIERS[r.tier as 1]] ?? 0) + 1;
  console.log(JSON.stringify({
    name_key: r.name_key, address_key: '', linked_id: `psnvoter${r.voter_id}`, ...(r.parts > 1 && { verdict: 'includes' }),
    note: `shown as ${r.shown}; the one voter tied to ${share} listings: ${why}`,
  }));
}
const accounts = await db.count('SELECT count(*) FROM account');
console.error(`${new Set(rows.map((r) => r.name_key)).size} of ${accounts} accounts`, tally);
db.close();
