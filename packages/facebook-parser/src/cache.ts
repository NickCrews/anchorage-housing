/**
 * Parse results cached on disk, one JSON-lines file per parser name and
 * version, keyed by the post's text key. A model run over thousands of posts
 * takes hours, so an import reuses every result it has and parses only new
 * text; changing a parser's version starts a new file.
 *
 * The cache lives in the private archive: a text key is an HMAC, but spans
 * point into the private text. Node only.
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { log } from '@anchorage-housing/utils/log';
import type { ParsedPost, Parser, PostText } from './types.ts';

export function cachePath(dir: string, parser: Parser): string {
  const name = `${parser.name}@${parser.version}`.replace(/[^A-Za-z0-9.@+_-]/g, '_');
  return join(dir, `${name}.jsonl`);
}

function readCache(path: string): Map<string, ParsedPost> {
  const cached = new Map<string, ParsedPost>();
  if (!existsSync(path)) return cached;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const post = JSON.parse(line) as ParsedPost;
      cached.set(post.textKey, post);
    } catch {
      // A line cut short by an interrupted run; the post is parsed again.
    }
  }
  return cached;
}

export interface CachedParseOptions {
  /** Posts sent to the parser per call; each batch is written before the next starts. Default 25. */
  batchSize?: number;
  /** Stop parsing new text after this many posts; the rest come back without a result. Default no limit. */
  limit?: number;
}

export interface CachedParseResult {
  /** Results by text key. Posts past `limit` are missing. */
  parsed: Map<string, ParsedPost>;
  fromCache: number;
  parsedNow: number;
  path: string;
}

/** Parse every post not already in the cache, appending results as each batch finishes. */
export async function parseWithCache(
  parser: Parser,
  posts: readonly PostText[],
  dir: string,
  options: CachedParseOptions = {},
): Promise<CachedParseResult> {
  mkdirSync(dir, { recursive: true });
  const path = cachePath(dir, parser);
  const cached = readCache(path);
  const unique = new Map(posts.map((p) => [p.textKey, p]));
  const todo = [...unique.values()].filter((p) => !cached.has(p.textKey)).slice(0, options.limit ?? Infinity);
  const fromCache = unique.size - [...unique.values()].filter((p) => !cached.has(p.textKey)).length;
  const batchSize = options.batchSize ?? 25;
  log.info(`${parser.name}: ${fromCache} posts cached, ${todo.length} to parse`);
  const started = Date.now();
  let lastLog = started;
  for (let i = 0; i < todo.length; i += batchSize) {
    const batch = todo.slice(i, i + batchSize);
    const results = await parser.parse(batch);
    appendFileSync(path, results.map((r) => JSON.stringify(r) + '\n').join(''));
    for (const r of results) cached.set(r.textKey, r);
    const done = i + batch.length;
    // A progress line at most every 30 s, and at the end.
    if (done < todo.length && Date.now() - lastLog < 30_000) continue;
    lastLog = Date.now();
    const perPost = (Date.now() - started) / done;
    log.info(`${parser.name}: parsed ${done}/${todo.length}, ${(perPost / 1000).toFixed(1)} s per post, ~${Math.round(((todo.length - done) * perPost) / 60_000)} min left`);
  }
  const parsed = new Map<string, ParsedPost>();
  for (const key of unique.keys()) {
    const result = cached.get(key);
    if (result) parsed.set(key, result);
  }
  return { parsed, fromCache, parsedNow: todo.length, path };
}
