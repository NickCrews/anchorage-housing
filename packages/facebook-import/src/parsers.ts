/**
 * The parsers an import can use, by name:
 *
 * - `rules`: regular expressions only; offline and instant.
 */

import { rulesParser } from '@anchorage-housing/facebook-parser/rules';
import type { Parser } from '@anchorage-housing/facebook-parser/types';

export const PARSER_NAMES = ['rules'] as const;
export type ParserName = (typeof PARSER_NAMES)[number];

export interface ParserChoice {
  name: ParserName;
}

export async function makeParser(choice: ParserChoice): Promise<Parser> {
  switch (choice.name) {
    case 'rules':
      return rulesParser;
  }
}
