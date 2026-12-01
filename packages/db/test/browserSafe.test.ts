/**
 * The modules a browser imports to build queries reach no Node-only module,
 * following imports through this repo's own packages.
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const PACKAGES = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** Packages a browser can load. */
const BROWSER_SAFE = ['drizzle-orm', '@duckdbfan/drizzle-duckdb/helpers'];

function importsOf(file: string): string[] {
  const source = readFileSync(file, 'utf8');
  return [...source.matchAll(/^(?:import|export)\s(?!type\b)[^;]*?from\s+'([^']+)'/gms)].map((match) => match[1]!);
}

/** Every module `entry` reaches that is not a file of this repo. */
function externalImports(entry: string): Set<string> {
  const seen = new Set<string>();
  const external = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const specifier of importsOf(file)) {
      if (specifier.startsWith('.')) visit(resolve(dirname(file), specifier));
      else if (specifier.startsWith('@anchorage-str-db/')) {
        const [, pkg, ...rest] = specifier.split('/');
        visit(resolve(PACKAGES, pkg!, 'src', `${rest.join('/')}.ts`));
      } else external.add(specifier);
    }
  };
  visit(entry);
  return external;
}

describe.each(['views', 'schema', 'columns', 'sql'])('%s.ts', (module) => {
  it('imports nothing a browser cannot load', () => {
    const external = [...externalImports(resolve(PACKAGES, 'db/src', `${module}.ts`))];
    expect(
      external.filter((specifier) => !BROWSER_SAFE.some((safe) => specifier === safe || specifier.startsWith(`${safe}/`))),
    ).toEqual([]);
  });
});
