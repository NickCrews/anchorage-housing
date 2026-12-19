/**
 * What the import publishes in place of personal information: keyed hashes
 * for the author and the text, and short excerpts with long numbers masked.
 *
 * The hash key is private. With it, anyone could test whether a given
 * author id or text is in the data; without it, a key reveals nothing. It is
 * read from `FACEBOOK_HASH_KEY`, or from `hash-key` in the private archive,
 * which the first import creates. Keep the file: a new key changes every
 * published key, so authors and reposts no longer match across releases.
 */

import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Hex digits kept from each HMAC: 64 bits, enough that distinct values never collide in this data. */
const KEY_HEX_DIGITS = 16;

/** The longest excerpt published. */
export const MAX_EXCERPT_LENGTH = 40;

/** A run of this many digits or more is masked in excerpts: phone numbers, account and ID numbers. */
export const MASKED_DIGIT_RUN = 7;

export function loadHashKey(archiveDir: string): string {
  const fromEnv = process.env.FACEBOOK_HASH_KEY;
  if (fromEnv) return fromEnv;
  const path = join(archiveDir, 'hash-key');
  if (!existsSync(path)) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, randomBytes(32).toString('hex') + '\n', { mode: 0o600 });
  }
  return readFileSync(path, 'utf8').trim();
}

export type Hasher = (value: string) => string;

export function hasher(key: string): Hasher {
  return (value) => createHmac('sha256', key).update(value).digest('hex').slice(0, KEY_HEX_DIGITS);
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
