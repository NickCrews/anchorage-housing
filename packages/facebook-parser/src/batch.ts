/**
 * Batch files: posts to read, each under a numbered line, small enough to be
 * read with care. A reader answers by number, so a wrong digit in a hash
 * cannot give one post another's reading.
 */

import { offerProblems, publishable, unsupportedValues, type Reading, type ReadOffer } from './readings.ts';
import type { PostText } from './types.ts';

/** Some tools cut a longer line short. */
const MAX_LINE = 1_500;

function wrap(line: string): string[] {
  const lines: string[] = [];
  let rest = line;
  while (rest.length > MAX_LINE) {
    const space = rest.lastIndexOf(' ', MAX_LINE);
    const at = space > 0 ? space : MAX_LINE;
    lines.push(rest.slice(0, at));
    rest = rest.slice(at);
  }
  return [...lines, rest];
}

/** Split posts into batches of at most `maxChars` of text, or one post when it is longer. */
export function batches<T extends { text: string }>(posts: readonly T[], maxChars: number): T[][] {
  const result: T[][] = [];
  let size = Infinity;
  for (const post of posts) {
    if (size + post.text.length > maxChars) {
      result.push([]);
      size = 0;
    }
    result.at(-1)!.push(post);
    size += post.text.length;
  }
  return result;
}

export function batchText(posts: readonly { text: string }[]): string {
  return posts.map((p, i) => `=== POST ${i + 1} ===\n${p.text.split('\n').flatMap(wrap).join('\n')}\n`).join('\n');
}

export interface CheckedBatch {
  readings: Reading[];
  /** Posts with no usable answer, which stay unread. */
  rejected: string[];
  /** Usable answers with a value the text does not contain, to look at. */
  suspect: string[];
}

/** Match a reader's answers to the posts of its batch. */
export function checkBatch(posts: readonly PostText[], answers: string, reader: string): CheckedBatch {
  const result: CheckedBatch = { readings: [], rejected: [], suspect: [] };
  const byNumber = new Map<number, { offers?: unknown }[]>();
  for (const line of answers.split('\n')) {
    if (!line.trim()) continue;
    try {
      const answer = JSON.parse(line) as { n: number; offers?: unknown };
      byNumber.set(answer.n, [...(byNumber.get(answer.n) ?? []), answer]);
    } catch {
      result.rejected.push(`not JSON: ${line.slice(0, 80)}`);
    }
  }
  posts.forEach((post, i) => {
    const n = i + 1;
    const found = byNumber.get(n) ?? [];
    const offers = found[0]?.offers;
    if (found.length !== 1 || !Array.isArray(offers)) {
      result.rejected.push(`post ${n}: ${found.length === 1 ? 'no offers list' : `${found.length} answers`}`);
      return;
    }
    const problems = offers.flatMap(offerProblems);
    if (problems.length) {
      result.rejected.push(`post ${n}: ${problems.join(', ')}`);
      return;
    }
    const missing = (offers as ReadOffer[]).flatMap((o) => unsupportedValues(post.text, o));
    if (missing.length) result.suspect.push(`post ${n}: text lacks ${missing.join(', ')}`);
    result.readings.push({ text_key: post.textKey, reader, offers: (offers as ReadOffer[]).map(publishable) });
  });
  return result;
}
