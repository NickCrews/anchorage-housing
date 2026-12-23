/**
 * What the import publishes in place of a post's text: hashes that link
 * identical posts, and short excerpts with long numbers masked.
 *
 * Only text is hashed. A hash of a Facebook user id would identify the
 * author: ids are numbers, so anyone could hash one and look for it. A
 * post's text can't be guessed that way.
 */

import { createHash } from 'node:crypto';

/** Hex digits kept from each hash: 64 bits, enough that distinct texts never collide in this data. */
const KEY_HEX_DIGITS = 16;

/** The longest excerpt published. */
export const MAX_EXCERPT_LENGTH = 40;

/** A run of this many digits or more is masked in excerpts: phone numbers, account and ID numbers. */
export const MASKED_DIGIT_RUN = 7;

/** The first 16 hex digits of the text's SHA-256. */
export function hashText(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, KEY_HEX_DIGITS);
}

/** Text with case, digits, punctuation and whitespace removed, so a repost with a new price or date matches. */
export function normalizeText(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}]+/gu, '');
}

/**
 * The excerpt published for a span: the span's text, whitespace collapsed,
 * cut to `MAX_EXCERPT_LENGTH`, with digit runs of `MASKED_DIGIT_RUN` or more
 * (allowing the separators phone numbers use) replaced by '#'. Null for an
 * empty span.
 */
export function excerpt(text: string, span: readonly [number, number] | null): string | null {
  if (!span) return null;
  const [start, end] = span;
  if (start < 0 || end <= start || end > text.length) return null;
  const raw = text.slice(start, Math.min(end, start + MAX_EXCERPT_LENGTH * 2)).replace(/\s+/g, ' ').trim();
  const masked = maskDigitRuns(raw);
  return masked.length > MAX_EXCERPT_LENGTH ? masked.slice(0, MAX_EXCERPT_LENGTH) : masked || null;
}

const DIGIT_RUN = new RegExp(`\\+?\\d(?:[\\s().-]*\\d){${MASKED_DIGIT_RUN - 1},}`, 'g');

export function maskDigitRuns(text: string): string {
  return text.replace(DIGIT_RUN, '#');
}

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const URL_PATTERN = /https?:\/\/|www\./i;

/** Why a published string might carry personal information, or null. Used by the privacy checks. */
export function personalInformationIn(value: string): string | null {
  if (EMAIL.test(value)) return 'an email address';
  if (new RegExp(`\\d(?:[\\s().-]*\\d){${MASKED_DIGIT_RUN - 1},}`).test(value)) return `a run of ${MASKED_DIGIT_RUN}+ digits`;
  if (URL_PATTERN.test(value)) return 'a link';
  return null;
}
