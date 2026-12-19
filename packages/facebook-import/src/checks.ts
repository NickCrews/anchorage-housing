/**
 * Checks on the rows an import is about to write. The privacy checks are
 * errors: a failure leaves the published tables as they were. They test
 * the output, not the code that built it, so a parser that starts quoting
 * more than it should is caught here.
 */

import type { CheckResult } from '@anchorage-housing/utils/checks';
import { percent } from '@anchorage-housing/utils/checks';

import { MAX_EXCERPT_LENGTH, personalInformationIn } from './anonymize.ts';
import { ADDRESS_OFFER_KINDS, type Merged, type Rows } from './rows.ts';

function examples(values: readonly string[]): string {
  return values.length ? `, e.g. ${values.slice(0, 3).join('; ')}` : '';
}

/** Words of an author's name long enough that finding one in an excerpt means the excerpt names them. */
function nameWords(name: string): string[] {
  return name
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter((w) => w.length >= 4);
}

export function runChecks(rows: Rows, merged: Merged): CheckResult[] {
  const results: CheckResult[] = [];
  const offerKinds = new Map(rows.offers.map((o) => [`${o.postOccurrenceId}#${o.offerIndex}`, o.offerKind]));

  const longExcerpts = rows.excerpts.filter((q) => q.excerpt.length > MAX_EXCERPT_LENGTH);
  results.push({
    name: 'facebook_excerpt_length',
    severity: 'error',
    passed: longExcerpts.length === 0,
    detail: `${longExcerpts.length} of ${rows.excerpts.length} excerpts longer than ${MAX_EXCERPT_LENGTH} characters`,
  });

  const flagged: string[] = [];
  const published: [string, string | null | undefined][] = [
    ...rows.excerpts.map((q) => [`excerpt ${q.postOccurrenceId}`, q.excerpt] as [string, string]),
    ...rows.offers.map((o) => [`place_hint ${o.postOccurrenceId}`, o.placeHint] as [string, string | null | undefined]),
  ];
  for (const [where, value] of published) {
    const reason = value ? personalInformationIn(value) : null;
    if (reason) flagged.push(`${where} has ${reason}`);
  }
  results.push({
    name: 'facebook_no_contact_details',
    severity: 'error',
    passed: flagged.length === 0,
    detail: `${flagged.length} published strings with an email address, phone-length number or link${examples(flagged)}`,
  });

  const authorNames = new Map(merged.posts.map((p) => [p.post.post_occurrence_id, p.post.author_name]));
  const naming: string[] = [];
  for (const q of rows.excerpts) {
    // Addresses are published on purpose, and a street is often named like a person.
    if (q.field === 'address') continue;
    const name = authorNames.get(q.postOccurrenceId);
    if (!name) continue;
    const words = new Set(q.excerpt.toLowerCase().split(/[^\p{L}]+/u));
    if (nameWords(name).some((w) => words.has(w))) naming.push(`${q.postOccurrenceId} ${q.field}`);
  }
  results.push({
    name: 'facebook_no_author_names',
    severity: 'error',
    passed: naming.length === 0,
    detail: `${naming.length} excerpts other than addresses contain a word of their post's author's name${examples(naming)}`,
  });

  const strayAddresses = rows.offers.filter((o) => o.address && !ADDRESS_OFFER_KINDS.includes(o.offerKind as never));
  const strayAddressExcerpts = rows.excerpts.filter(
    (q) => q.field === 'address' && !ADDRESS_OFFER_KINDS.includes(offerKinds.get(`${q.postOccurrenceId}#${q.offerIndex}`) as never),
  );
  results.push({
    name: 'facebook_addresses_only_on_advertisements',
    severity: 'error',
    passed: strayAddresses.length + strayAddressExcerpts.length === 0,
    detail: `${strayAddresses.length} addresses and ${strayAddressExcerpts.length} address excerpts on offers other than ${ADDRESS_OFFER_KINDS.join(' and ')}`,
  });

  const unknownGroups = rows.postOccurrences.filter((p) => p.groupId && !rows.groups.some((g) => g.groupId === p.groupId));
  results.push({
    name: 'facebook_post_occurrences_in_known_groups',
    severity: 'warn',
    passed: unknownGroups.length === 0,
    detail: `${unknownGroups.length} posts in a group no bundle describes`,
  });

  results.push({
    name: 'facebook_recoveries_matched',
    severity: 'warn',
    passed: merged.unmatchedRecoveries.length === 0,
    detail: `${merged.unmatchedRecoveries.length} recovery rows name an occurrence no bundle has${
      merged.unmatchedRecoveries.length ? `; e.g. ${merged.unmatchedRecoveries.slice(0, 5).join(', ')}` : ''
    }`,
  });

  const withText = rows.postOccurrences.filter((p) => p.textKey !== null);
  const parsed = withText.filter((p) => p.parser !== null);
  results.push({
    name: 'facebook_texts_parsed',
    severity: 'warn',
    passed: parsed.length === withText.length,
    detail: `${parsed.length} of ${withText.length} posts with text parsed (${percent(withText.length ? parsed.length / withText.length : 1)})`,
  });

  const housing = parsed.filter((p) => (p.housingProbability ?? 0) >= 0.5).length;
  results.push({
    name: 'facebook_housing_share',
    severity: 'warn',
    passed: parsed.length === 0 || housing / parsed.length >= 0.5,
    detail: `${housing} of ${parsed.length} parsed posts are probably about housing (${percent(parsed.length ? housing / parsed.length : 0)}); a low share suggests a parser fault`,
  });

  const badPrices = rows.prices.filter((p) => !(p.amount > 0) || (p.role === 'rent' && p.period === 'month' && p.amount > 50_000));
  results.push({
    name: 'facebook_prices_plausible',
    severity: 'warn',
    passed: badPrices.length === 0,
    detail: `${badPrices.length} of ${rows.prices.length} prices not positive, or monthly rents over $50,000`,
  });

  return results;
}
