/**
 * The parsers an import can use, by name:
 *
 * - `rules`: regular expressions only; offline and instant.
 * - `local`: rules, with Clef-Flash answering whether a post is housing and
 *   what kind of offer it makes, through a `/v1/systemone` endpoint
 *   (`llama-server` with the Clef-Flash GGUF; see the facebook-parser
 *   README). About 3 s a post on an M1 Max. With `clairic`, Clairic-Flash
 *   also reads the fields, in-process; about 15 s a post.
 * - `workers-ai`: the same, on Cloudflare Workers AI, with
 *   `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`.
 */

import { rulesParser } from '@anchorage-housing/facebook-parser/rules';
import { clefHttpClient, systemOneParser, workersAiClient } from '@anchorage-housing/facebook-parser/systemOne';
import type { Parser } from '@anchorage-housing/facebook-parser/types';

export const PARSER_NAMES = ['rules', 'local', 'workers-ai'] as const;
export type ParserName = (typeof PARSER_NAMES)[number];

export const DEFAULT_CLEF_URL = 'http://127.0.0.1:8931';

export interface ParserChoice {
  name: ParserName;
  /** local: the Clef endpoint. */
  clefUrl?: string;
  /** local and workers-ai: also extract fields with Clairic. */
  clairic?: boolean;
}

export async function makeParser(choice: ParserChoice): Promise<Parser> {
  switch (choice.name) {
    case 'rules':
      return rulesParser;
    case 'local': {
      const clairic = choice.clairic
        ? (await import('@anchorage-housing/facebook-parser/mlxClairic')).clairicMlxClient()
        : undefined;
      return systemOneParser({ clef: clefHttpClient(choice.clefUrl ?? DEFAULT_CLEF_URL), ...(clairic ? { clairic } : {}) });
    }
    case 'workers-ai': {
      const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
      const apiToken = process.env.CLOUDFLARE_API_TOKEN;
      if (!accountId || !apiToken) throw new Error('workers-ai needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN');
      const clef = workersAiClient({ accountId, apiToken, model: '@cf/cloudflare/clef-flash' }).clef;
      const clairic = choice.clairic ? workersAiClient({ accountId, apiToken, model: '@cf/cloudflare/clairic' }).clairic : undefined;
      return systemOneParser({ clef, ...(clairic ? { clairic } : {}), concurrency: 8 });
    }
  }
}
