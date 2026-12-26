import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const PACKAGE = dirname(dirname(fileURLToPath(import.meta.url)));
const VIEW_FILES = ['views.ts', 'nameViews.ts', 'dwellingViews.ts'].map((file) => join(PACKAGE, 'src', file));

/**
 * The exported declarations or functions in the view files that have a type
 * error when `edit` is applied to `file`, in order.
 */
function brokenBy(file: string, edit: (source: string) => string): string[] {
  const edited = join(PACKAGE, 'src', file);
  const { config } = ts.readConfigFile(join(PACKAGE, 'tsconfig.json'), ts.sys.readFile);
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, PACKAGE);
  const host = ts.createCompilerHost(options);
  const readFile = host.readFile.bind(host);
  host.readFile = (path) => {
    const source = readFile(path);
    if (path !== edited || source === undefined) return source;
    const result = edit(source);
    if (result === source) throw new Error(`the edit changed nothing in ${file}`);
    return result;
  };
  host.getSourceFile = (path, languageVersion) => {
    const source = host.readFile(path);
    return source === undefined ? undefined : ts.createSourceFile(path, source, languageVersion, true);
  };
  const program = ts.createProgram(VIEW_FILES, { ...options, noEmit: true }, host);
  const broken = new Set<string>();
  for (const path of VIEW_FILES) {
    const source = program.getSourceFile(path)!;
    for (const { start } of program.getSemanticDiagnostics(source)) {
      const statement = source.statements.find((s) => s.getFullStart() <= start! && start! < s.getEnd())!;
      const named = ts.isVariableStatement(statement) ? statement.declarationList.declarations[0]! : statement;
      broken.add((named as ts.FunctionDeclaration).name!.getText());
    }
  }
  return [...broken];
}

/** Rename the key `from` inside the declaration that starts with `declaration`. */
const renameKey = (declaration: string, from: string) => (source: string) => {
  const start = source.indexOf(declaration);
  const at = source.indexOf(` ${from}: `, start);
  return start < 0 || at < 0 ? source : `${source.slice(0, at)} ${from}Renamed: ${source.slice(at + from.length + 3)}`;
};

describe('renaming a column', { timeout: 60_000 }, () => {
  it('in a table is a type error in each view that uses it', () => {
    expect(brokenBy('schema.ts', renameKey('export const propertyParcels =', 'parcelAddress'))).toEqual([
      'facebookOffersLocated',
      'peopleAndOrgs',
      'ownerGroupHoldings',
      'personVoterProposals',
      'linkedPlaces',
      'parcelOwnerVoters',
      'registrationAddresses',
      'parcelAddresses',
      'parcelDwellings',
    ]);
  });

  it('in a view is a type error in that view and each view that uses it', () => {
    expect(brokenBy('views.ts', renameKey('export const listingActivity =', 'isActive'))).toEqual([
      'listingActivity',
      'listings',
      'calendarCurrent',
      'listingCohosts',
      'hostProfiles',
    ]);
  });
});
