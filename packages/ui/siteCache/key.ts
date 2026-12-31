import { createHash } from 'node:crypto';
import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PACKAGES = fileURLToPath(new URL('../../', import.meta.url));

/** What decides the tables' names, columns and rows, besides the data. */
const SOURCES = ['ui/siteCache/*.ts', 'ui/src/queries/*.ts', '{booking-model,registration-problems,utils}/src/*.ts', 'db/drizzle/*.sql'];

/**
 * Names the code that builds the site cache. A site reads only a cache built by
 * the same code, so a deploy never meets tables of another shape.
 */
export function siteCacheKey(): string {
  const hash = createHash('sha256');
  for (const file of globSync(SOURCES, { cwd: PACKAGES }).sort()) hash.update(file).update(readFileSync(PACKAGES + file));
  return hash.digest('hex').slice(0, 16);
}
