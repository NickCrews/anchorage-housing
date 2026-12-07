#!/usr/bin/env node
/** `anchorage-housing scrape <airbnb|licenses|parcels|facebook|hud> [--db PATH] [--date YYYY-MM-DD] [-v] [source options]` */

import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { scrapeAirbnb } from '@anchorage-housing/airbnb-scraper/scrape';
import { DEFAULT_ARCHIVE_DIR, importFacebook } from '@anchorage-housing/facebook-import/import';
import { DEFAULT_CLEF_URL, makeParser, PARSER_NAMES, type ParserName } from '@anchorage-housing/facebook-import/parsers';
import { scrapeHud } from '@anchorage-housing/hud-scraper/scrape';
import { GEOCODE_BUDGET_MS } from '@anchorage-housing/licenses-scraper/geocode';
import { LICENSE_READ_BUDGET_MS, scrapeLicenses } from '@anchorage-housing/licenses-scraper/scrape';
import { ANCHORAGE_PROPERTY_URL, scrapeParcels } from '@anchorage-housing/parcels-scraper/scrape';
import { parseIsoDate, type IsoDate } from '@anchorage-housing/utils/dates';
import { describeError, log, setLevel } from '@anchorage-housing/utils/log';

/** The repo's `data/anchorage_housing.duckdb`, from any working directory. */
const DEFAULT_DB_PATH = fileURLToPath(
  new URL('../../../data/anchorage_housing.duckdb', import.meta.url),
);

export const SOURCES = ['airbnb', 'licenses', 'parcels', 'facebook', 'hud'] as const;
export type Source = (typeof SOURCES)[number];

export interface ScrapeOptions {
  dbPath: string;
  /** The date the run is recorded under; today, UTC, when absent. */
  scrapeDate?: IsoDate;
  /** licenses only: milliseconds the page reads may start requests for. */
  readBudgetMs?: number;
  /** licenses only: milliseconds the geocoding may start requests for. */
  geocodeBudgetMs?: number;
  /** parcels only: anchorage-property's database, a URL or a local path. */
  sourceUrl?: string;
  /** facebook only: which parser reads the posts. */
  parser?: ParserName;
  /** facebook only, parser local: the Clef endpoint. */
  clefUrl?: string;
  /** facebook only: also extract fields with Clairic. */
  clairic?: boolean;
  /** facebook only: the private archive. */
  archiveDir?: string;
  /** facebook only: parse at most this many new texts. */
  parseLimit?: number;
  /** facebook only: skip geocoding. */
  skipGeocoding?: boolean;
}

/** Each source's run. Resolves to true iff its error-severity checks passed. */
export type Scrapers = Record<Source, (options: ScrapeOptions) => Promise<boolean>>;

async function scrapeFacebook(options: ScrapeOptions): Promise<boolean> {
  return importFacebook({
    dbPath: options.dbPath,
    parser: await makeParser({
      name: options.parser ?? 'rules',
      ...(options.clefUrl ? { clefUrl: options.clefUrl } : {}),
      ...(options.clairic ? { clairic: true } : {}),
    }),
    ...(options.scrapeDate ? { importDate: options.scrapeDate } : {}),
    ...(options.archiveDir ? { archiveDir: options.archiveDir } : {}),
    ...(options.parseLimit !== undefined ? { parseLimit: options.parseLimit } : {}),
    ...(options.skipGeocoding ? { skipGeocoding: true } : {}),
  });
}

const SCRAPERS: Scrapers = {
  airbnb: scrapeAirbnb,
  licenses: scrapeLicenses,
  parcels: scrapeParcels,
  facebook: scrapeFacebook,
  hud: (options) => scrapeHud(options),
};

const USAGE = `usage: anchorage-housing scrape <source> [options]

sources:
  airbnb      search Anchorage, fetch each listing's calendar and page, merge,
              run quality checks
  licenses    find the newest license id, read a batch of CityView license
              pages, geocode new addresses, write them, run quality checks
  parcels     copy anchorage-property's current parcels into property_parcels,
              replacing them, if the source passes its checks
  facebook    import the private Facebook export bundles: validate, parse,
              strip personal information, geocode, and replace the
              facebook_ tables if the rows pass the privacy checks
  hud         read HUD's Fair Market Rents for Anchorage from the HUD User
              API (needs HUD_API_TOKEN)

options:
  --db PATH       path to the DuckDB file (default: ${DEFAULT_DB_PATH})
  --date DATE     date to record this run under (default: today, UTC)
  -v, --verbose   log every check, not just failures
  -h, --help      show this message

licenses options:
  --read-budget-seconds N
                  seconds the page reads may start requests for
                  (default: ${LICENSE_READ_BUDGET_MS / 1000})
  --geocode-budget-seconds N
                  seconds the geocoding may start requests for
                  (default: ${GEOCODE_BUDGET_MS / 1000})

parcels options:
  --source URL    anchorage-property's database, a URL or a local path
                  (default: ${ANCHORAGE_PROPERTY_URL})

facebook options:
  --parser NAME   ${PARSER_NAMES.join(', ')} (default: rules)
  --clef-url URL  the Clef-Flash /v1/systemone server for --parser local
                  (default: ${DEFAULT_CLEF_URL})
  --clairic       also extract fields with Clairic (slow)
  --archive DIR   the private archive (default: ${DEFAULT_ARCHIVE_DIR})
  --parse-limit N parse at most N new texts; the rest get no offers
  --no-geocode    skip geocoding offer addresses
`;

/** Options that only one source takes. */
const SOURCE_OPTIONS = {
  'read-budget-seconds': 'licenses',
  'geocode-budget-seconds': 'licenses',
  source: 'parcels',
  parser: 'facebook',
  'clef-url': 'facebook',
  clairic: 'facebook',
  archive: 'facebook',
  'parse-limit': 'facebook',
  'no-geocode': 'facebook',
} as const satisfies Record<string, Source>;

function usageError(message: string): number {
  process.stderr.write(`${message}\n\n${USAGE}`);
  return 2;
}

export async function main(argv: string[], scrapers: Scrapers = SCRAPERS): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      options: {
        db: { type: 'string', default: DEFAULT_DB_PATH },
        date: { type: 'string' },
        'read-budget-seconds': { type: 'string' },
        'geocode-budget-seconds': { type: 'string' },
        source: { type: 'string' },
        parser: { type: 'string' },
        'clef-url': { type: 'string' },
        clairic: { type: 'boolean' },
        archive: { type: 'string' },
        'parse-limit': { type: 'string' },
        'no-geocode': { type: 'boolean' },
        verbose: { type: 'boolean', short: 'v', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
      allowPositionals: true,
    });
  } catch (err) {
    return usageError(describeError(err));
  }

  const { values, positionals } = parsed;
  if (values.help) {
    process.stdout.write(USAGE);
    return 0;
  }

  setLevel(values.verbose ? 'debug' : 'info');

  const [command, source, ...extra] = positionals;
  if (command !== 'scrape') {
    return usageError(command === undefined ? 'no command given' : `unknown command: ${command}`);
  }
  if (!SOURCES.includes(source as Source)) {
    return usageError(source === undefined ? 'no source given' : `unknown source: ${source}`);
  }
  if (extra.length > 0) return usageError(`unexpected argument: ${extra[0]}`);
  const chosen = source as Source;

  // Validated before the run so a bad option is a usage error, not a failed run.
  for (const [option, owner] of Object.entries(SOURCE_OPTIONS)) {
    if (values[option as keyof typeof SOURCE_OPTIONS] !== undefined && owner !== chosen) {
      return usageError(`--${option} applies only to ${owner}`);
    }
  }
  let date;
  try {
    date = values.date === undefined ? undefined : parseIsoDate(values.date);
  } catch (err) {
    return usageError(`--date: ${describeError(err)}`);
  }
  const budgetsMs: { readBudgetMs?: number; geocodeBudgetMs?: number } = {};
  for (const [option, key] of [
    ['read-budget-seconds', 'readBudgetMs'],
    ['geocode-budget-seconds', 'geocodeBudgetMs'],
  ] as const) {
    const value = values[option];
    if (value === undefined) continue;
    const seconds = Number(value);
    if (!(Number.isInteger(seconds) && seconds >= 0)) return usageError(`--${option}: not a whole number: ${value}`);
    budgetsMs[key] = seconds * 1000;
  }

  if (values.parser !== undefined && !PARSER_NAMES.includes(values.parser as ParserName)) {
    return usageError(`--parser: not one of ${PARSER_NAMES.join(', ')}: ${values.parser}`);
  }
  const parseLimit = values['parse-limit'] === undefined ? undefined : Number(values['parse-limit']);
  if (parseLimit !== undefined && !(Number.isInteger(parseLimit) && parseLimit >= 0)) {
    return usageError(`--parse-limit: not a whole number: ${values['parse-limit']}`);
  }

  const dbPath = values.db;
  await mkdir(dirname(dbPath), { recursive: true });

  try {
    const ok = await scrapers[chosen]({
      dbPath,
      ...(date === undefined ? {} : { scrapeDate: date }),
      ...budgetsMs,
      ...(values.source === undefined ? {} : { sourceUrl: values.source }),
      ...(values.parser === undefined ? {} : { parser: values.parser as ParserName }),
      ...(values['clef-url'] === undefined ? {} : { clefUrl: values['clef-url'] }),
      ...(values.clairic ? { clairic: true } : {}),
      ...(values.archive === undefined ? {} : { archiveDir: values.archive }),
      ...(parseLimit === undefined ? {} : { parseLimit }),
      ...(values['no-geocode'] ? { skipGeocoding: true } : {}),
    });
    return ok ? 0 : 1;
  } catch (err) {
    log.error(describeError(err));
    return 1;
  }
}

// True only when run directly, so importing this file does not start a run.
if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
