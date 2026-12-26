/**
 * Bundles and parse results in, published rows out. Pure: no database, no
 * network, so the privacy rules here are tested directly.
 *
 * What is published, and what is not:
 *
 * - Ids, URLs, surfaces, groups, timestamps and photo counts: published.
 * - The author's id and name: never.
 * - The post's title, body, price, beds, lease, location and other detail
 *   lines, its MLS number, and photo URLs: never.
 *   A hash of the text links identical posts.
 * - What the parser read: published, each value with an excerpt of at most
 *   40 characters from the text, long digit runs masked.
 * - Street addresses: only on offers to rent or sell a dwelling, which are
 *   advertisements. A poster looking for a place may name where they live.
 */

import type {
  BodySource,
  Bundle,
  BundleFetchWindow,
  BundleGroup,
  BundlePostOccurrence,
} from '@anchorage-housing/facebook-export/bundle';
import type {
  facebookFetchWindows,
  facebookGroups,
  facebookOfferPrices,
  facebookOfferExcerpts,
  facebookOffers,
  facebookPostClassifications,
  facebookPostOccurrences,
} from '@anchorage-housing/db/schema';
import { postText, type Extracted, type OfferKind, type ParsedPost, type PostText } from '@anchorage-housing/facebook-parser/types';

import { normalizeText, excerpt, hashText } from './anonymize.ts';

export type PostOccurrenceRow = typeof facebookPostOccurrences.$inferInsert;
export type OfferRow = typeof facebookOffers.$inferInsert;
export type PriceRow = typeof facebookOfferPrices.$inferInsert;
export type ExcerptRow = typeof facebookOfferExcerpts.$inferInsert;
export type ClassificationRow = typeof facebookPostClassifications.$inferInsert;
export type GroupRow = typeof facebookGroups.$inferInsert;
export type FetchWindowRow = typeof facebookFetchWindows.$inferInsert;

/** Offer kinds whose address is published: advertisements for a dwelling. */
export const ADDRESS_OFFER_KINDS: readonly OfferKind[] = ['for_rent', 'for_sale'];

/**
 * A post occurrence from the newest bundle that has it, with that bundle's
 * id, and its text from the newest recovery row for it when there is one.
 */
export interface MergedPost {
  post: BundlePostOccurrence;
  bundleId: string;
  /** The text the parser reads, '' for a post with none. */
  text: string;
  /** Where `text`'s body came from. */
  bodySource: BodySource | null;
  /** The recovery row whose text replaced the occurrence's, if any. */
  recoveredBy: string | null;
}

export interface Merged {
  posts: MergedPost[];
  /** Recovery rows naming an occurrence no bundle has. */
  unmatchedRecoveries: string[];
  groups: BundleGroup[];
  fetchWindows: (BundleFetchWindow & { bundleId: string })[];
  bundleIds: string[];
}

/**
 * Combine bundles, oldest export first, so a later bundle's row replaces an
 * earlier one's for the same post occurrence, group or fetch window. A
 * recovery row is not a post of its own: its text, if it has any, replaces
 * the text of the occurrence it names, and a later recovery replaces an
 * earlier one.
 */
export function mergeBundles(bundles: readonly Bundle[]): Merged {
  const ordered = [...bundles].sort((a, b) => a.manifest.exported_at.localeCompare(b.manifest.exported_at));
  const posts = new Map<string, MergedPost>();
  const groups = new Map<string, BundleGroup>();
  const fetchWindows = new Map<string, Merged['fetchWindows'][number]>();
  const recoveries = new Map<string, BundlePostOccurrence>();
  for (const bundle of ordered) {
    const bundleId = bundle.manifest.bundle_id;
    for (const post of bundle.postOccurrences) {
      if (post.recovers_occurrence_id !== null) {
        recoveries.set(post.post_occurrence_id, post);
        continue;
      }
      posts.set(post.post_occurrence_id, {
        post,
        bundleId,
        text: postText(post),
        bodySource: post.body_source,
        recoveredBy: null,
      });
    }
    for (const group of bundle.groups) groups.set(group.group_id, group);
    for (const window of bundle.fetchWindows) fetchWindows.set(window.fetch_window_id, { ...window, bundleId });
  }
  const unmatchedRecoveries: string[] = [];
  for (const recovery of recoveries.values()) {
    const target = posts.get(recovery.recovers_occurrence_id!);
    if (!target) {
      unmatchedRecoveries.push(recovery.post_occurrence_id);
      continue;
    }
    const text = postText(recovery);
    if (!text) continue;
    target.text = text;
    target.bodySource = recovery.body_source;
    target.recoveredBy = recovery.post_occurrence_id;
  }
  return {
    posts: [...posts.values()],
    unmatchedRecoveries,
    groups: [...groups.values()],
    fetchWindows: [...fetchWindows.values()],
    bundleIds: ordered.map((b) => b.manifest.bundle_id),
  };
}

export interface Rows {
  postOccurrences: PostOccurrenceRow[];
  offers: OfferRow[];
  prices: PriceRow[];
  excerpts: ExcerptRow[];
  classifications: ClassificationRow[];
  groups: GroupRow[];
  fetchWindows: FetchWindowRow[];
}

/** Each distinct text among the posts, by its key. */
export function postTexts(merged: Merged): PostText[] {
  const texts = new Map<string, PostText>();
  for (const { post, text } of merged.posts) {
    if (!text) continue;
    const textKey = hashText(text);
    if (!texts.has(textKey)) texts.set(textKey, { textKey, text, postedOn: post.posted_at?.slice(0, 10) ?? null });
  }
  return [...texts.values()];
}

/**
 * Build every published row. `parsed` holds results by text key; a post
 * whose text has none (no text, or not read yet) gets a posts row and
 * no offer.
 */
export function buildRows(merged: Merged, parsed: ReadonlyMap<string, ParsedPost>): Rows {
  const rows: Rows = { postOccurrences: [], offers: [], prices: [], excerpts: [], classifications: [], groups: [], fetchWindows: [] };

  for (const { post, bundleId, text, bodySource, recoveredBy } of merged.posts) {
    const textKey = text ? hashText(text) : null;
    const result = textKey ? parsed.get(textKey) : undefined;
    const normalized = text ? normalizeText(text) : '';
    rows.postOccurrences.push({
      postOccurrenceId: post.post_occurrence_id,
      // The validator requires it on every row but a recovery row.
      fetchWindowId: post.fetch_window_id!,
      surface: post.surface,
      groupId: post.group_id,
      marketplaceQuery: post.marketplace_query,
      facebookId: post.facebook_id,
      url: post.url,
      mediaType: post.media_type,
      postedAt: post.posted_at,
      fetchedAt: post.fetched_at,
      textKey,
      normalizedTextKey: normalized ? hashText(normalized) : null,
      textLength: text ? text.length : null,
      bodySource,
      recoveredBy,
      photoCount: post.photo_count,
      housingProbability: result?.housingProbability ?? null,
      parser: result?.parser ?? null,
      bundleId,
    });
    if (!result) continue;

    for (const c of result.classifications) {
      rows.classifications.push({ postOccurrenceId: post.post_occurrence_id, question: c.question, option: c.option, probability: c.probability });
    }

    result.offers.forEach((offer, offerIndex) => {
      const key = { postOccurrenceId: post.post_occurrence_id, offerIndex };
      const addExcerpt = (field: string, value: Extracted<unknown> | null) => {
        const q = value ? excerpt(text, value.span) : null;
        if (q) rows.excerpts.push({ ...key, field, excerpt: q });
      };
      const showAddress = ADDRESS_OFFER_KINDS.includes(offer.offerKind);
      // Marketplace's own fields stand in for what the parser could not read.
      const listed = (value: Extracted<number> | null, listing: number | null): Extracted<number> | null =>
        value ?? (listing === null ? null : { value: listing, span: null, confidence: 1 });
      const bedrooms = listed(offer.bedrooms, post.listing_bedrooms);
      const bathrooms = listed(offer.bathrooms, post.listing_bathrooms);
      const sqft = listed(offer.sqft, post.listing_sqft);
      const address = offer.address ?? (post.listing_address ? { value: post.listing_address, span: null, confidence: 1 } : null);

      rows.offers.push({
        ...key,
        offerKind: offer.offerKind,
        offerKindConfidence: offer.offerKindConfidence,
        buildingKind: offer.buildingKind?.value ?? null,
        buildingKindConfidence: offer.buildingKind?.confidence ?? null,
        bedrooms: bedrooms?.value ?? null,
        bedroomsConfidence: bedrooms?.confidence ?? null,
        bathrooms: bathrooms?.value ?? null,
        bathroomsConfidence: bathrooms?.confidence ?? null,
        sqft: sqft?.value ?? null,
        sqftConfidence: sqft?.confidence ?? null,
        address: showAddress ? (address?.value ?? null) : null,
        addressConfidence: showAddress ? (address?.confidence ?? null) : null,
        placeHint: offer.placeHint?.value ?? null,
        furnished: offer.furnished?.value ?? null,
        utilitiesIncluded: offer.utilitiesIncluded?.value ?? null,
      });
      addExcerpt('building_kind', offer.buildingKind);
      addExcerpt('bedrooms', offer.bedrooms);
      addExcerpt('bathrooms', offer.bathrooms);
      addExcerpt('sqft', offer.sqft);
      if (showAddress) addExcerpt('address', offer.address);
      addExcerpt('place_hint', offer.placeHint);
      addExcerpt('furnished', offer.furnished);
      addExcerpt('utilities_included', offer.utilitiesIncluded);

      offer.prices.forEach((price, priceIndex) => {
        rows.prices.push({ ...key, priceIndex, amount: price.amount, role: price.role, period: price.period });
        const q = excerpt(text, price.span);
        if (q) rows.excerpts.push({ ...key, field: `price_${priceIndex}`, excerpt: q });
      });
    });
  }

  rows.groups = merged.groups.map((g) => ({
    groupId: g.group_id,
    name: g.name,
    url: `https://www.facebook.com/groups/${g.group_id}`,
    memberCount: g.member_count,
    placeHint: g.place_hint,
  }));
  rows.fetchWindows = merged.fetchWindows.map((w) => ({
    fetchWindowId: w.fetch_window_id,
    groupId: w.group_id,
    marketplaceQuery: w.marketplace_query,
    keyword: w.keyword,
    windowStart: w.window_start,
    windowEnd: w.window_end,
    postsReturned: w.posts_returned,
    occurrencesKept: w.occurrences_kept,
    stopReason: w.stop_reason,
    bundleId: w.bundleId,
  }));
  return rows;
}
