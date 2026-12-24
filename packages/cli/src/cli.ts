#!/usr/bin/env node
/**
 * `anchorage-housing scrape <airbnb|licenses|parcels|state-business|permits|voters|facebook|hud> [--db PATH] [--date YYYY-MM-DD] [-v] [source options]`
 * `anchorage-housing entities <command> [options]`: see `@anchorage-housing/entities/cli`.
 * `anchorage-housing dwellings <command> [options]`: see `@anchorage-housing/dwellings/cli`.
 * `anchorage-housing db <command> [options]`: see `@anchorage-housing/db/cli`.
 */

import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { scrapeAirbnb } from '@anchorage-housing/airbnb-scraper/scrape';
import { dbMain } from '@anchorage-housing/db/cli';
import { DEFAULT_ARCHIVE_DIR, importFacebook } from '@anchorage-housing/facebook-import/import';
import { loadFacebookTables } from '@anchorage-housing/facebook-import/files';
import { DEFAULT_CLEF_URL, makeParser, PARSER_NAMES, type ParserName } from '@anchorage-housing/facebook-import/parsers';
import { scrapeHud } from '@anchorage-housing/hud-scraper/scrape';
import { GEOCODE_BUDGET_MS } from '@anchorage-housing/licenses-scraper/geocode';
import { LICENSE_READ_BUDGET_MS, scrapeLicenses } from '@anchorage-housing/licenses-scraper/scrape';
import { dwellingsMain } from '@anchorage-housing/dwellings/cli';
import { entitiesMain } from '@anchorage-housing/entities/cli';
import { ANCHORAGE_PROPERTY_URL, scrapeParcels } from '@anchorage-housing/parcels-scraper/scrape';
import { scrapeStateBusiness } from '@anchorage-housing/state-business-scraper/scrape';
import { scrapePermits } from '@anchorage-housing/permits-scraper/scrape';
import { scrapeVoters } from '@anchorage-housing/voters-scraper/scrape';
import { parseIsoDate, type IsoDate } from '@anchorage-housing/utils/dates';
import { describeError, log, setLevel } from '@anchorage-housing/utils/log';

/** The repo's `data/anchorage_housing.duckdb`, from any working directory. */
const DEFAULT_DB_PATH = fileURLToPath(
  new URL('../../../data/anchorage_housing.duckdb', import.meta.url),
);

/** The repo's `curated/entities/`, the hand-maintained entities files. */
const DEFAULT_ENTITIES_DIR = fileURLToPath(new URL('../../../curated/entities', import.meta.url));

/** The repo's `curated/dwellings/`, the hand-maintained dwelling decisions. */
const DEFAULT_DWELLINGS_DIR = fileURLToPath(new URL('../../../curated/dwellings', import.meta.url));

export const SOURCES = ['airbnb', 'licenses', 'parcels', 'state-business', 'permits', 'voters', 'facebook', 'hud'] as const;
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
  /** voters only: the voter list, a CSV or .csv.gz file. */
  sourcePath?: string;
  /** voters only: the date the Division of Elections produced the list. */
  listDate?: IsoDate;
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
  /** facebook only: also save the published tables as files here. */
  saveDir?: string;
  /** facebook only: load the tables saved here, in place of an import. */
  loadDir?: string;
}

/** Each source's run. Resolves to true iff its error-severity checks passed. */
export type Scrapers = Record<Source, (options: ScrapeOptions) => Promise<boolean>>;

async function scrapeFacebook(options: ScrapeOptions): Promise<boolean> {
  if (options.loadDir) return loadFacebookTables({ dbPath: options.dbPath, dir: options.loadDir });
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
    ...(options.saveDir ? { saveDir: options.saveDir } : {}),
  });
}

const SCRAPERS: Scrapers = {
  airbnb: scrapeAirbnb,
  licenses: scrapeLicenses,
  parcels: scrapeParcels,
  'state-business': scrapeStateBusiness,
  permits: scrapePermits,
  voters: scrapeVoters,
  facebook: scrapeFacebook,
  hud: scrapeHud,
};

const USAGE = `usage: anchorage-housing scrape <source> [options]
       anchorage-housing entities <command> [options]   (entities --help)
       anchorage-housing dwellings <command> [options]  (dwellings --help)
       anchorage-housing db <command> [options]         (db --help)

sources:
  airbnb      search Anchorage, fetch each listing's calendar and page, merge,
              run quality checks
  licenses    find the newest license id, read a batch of CityView license
              pages, geocode new addresses, write them, run quality checks
  parcels     copy anchorage-property's current parcels into property_parcels,
              replacing them, if the source passes its checks
  state-business
              copy the State of Alaska's business licenses, corporations and
              their officials into the state_ tables, replacing them, if the
              downloads pass their checks
  permits     read each monthly building permit report not yet stored, check
              it against its own totals, store the ones that pass
  voters      load the State of Alaska's statewide voter list, a CSV the
              Division of Elections provides on request, into state_voters,
              replacing it, if the file passes its checks
  facebook    import the private Facebook export bundles: validate, parse,
              strip personal information, geocode, and replace the
              facebook_ tables if the rows pass the privacy checks
  hud         read HUD's Fair Market Rents for every Alaska borough and census
              area, FY2017 on, from the HUD User API (needs HUD_API_TOKEN),
              replacing the years read, if they pass their checks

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

voters options:
  --source PATH   the voter list, a CSV or .csv.gz file (required)
  --list-date DATE
                  the date the Division produced the list (default: the date
                  in the file name, as in voterlist20260408.csv)

facebook options:
  --parser NAME   ${PARSER_NAMES.join(', ')} (default: rules)
  --clef-url URL  the Clef-Flash /v1/systemone server for --parser local
                  (default: ${DEFAULT_CLEF_URL})
  --clairic       also extract fields with Clairic (slow)
  --archive DIR   the private archive (default: ${DEFAULT_ARCHIVE_DIR})
  --parse-limit N parse at most N new texts; the rest get no offers
  --no-geocode    skip geocoding offer addresses
  --save DIR      also save the published tables as files in DIR
  --load DIR      load the tables saved in DIR; no import, no private archive
`;

/** Options that only some sources take. */
const SOURCE_OPTIONS = {
  'read-budget-seconds': ['licenses'],
  'geocode-budget-seconds': ['licenses'],
  source: ['parcels', 'voters'],
  'list-date': ['voters'],
  parser: ['facebook'],
  'clef-url': ['facebook'],
  clairic: ['facebook'],
  archive: ['facebook'],
  'parse-limit': ['facebook'],
  'no-geocode': ['facebook'],
  save: ['facebook'],
  load: ['facebook'],
} as const satisfies Record<string, readonly Source[]>;

function usageError(message: string): number {
  process.stderr.write(`${message}\n\n${USAGE}`);
  return 2;
}

export async function main(argv: string[], scrapers: Scrapers = SCRAPERS): Promise<number> {
  if (argv[0] === 'entities') {
    return entitiesMain(argv.slice(1), { dir: DEFAULT_ENTITIES_DIR, db: DEFAULT_DB_PATH });
  }
  if (argv[0] === 'dwellings') {
    return dwellingsMain(argv.slice(1), { dir: DEFAULT_DWELLINGS_DIR, db: DEFAULT_DB_PATH });
  }
  if (argv[0] === 'db') return dbMain(argv.slice(1), { db: DEFAULT_DB_PATH });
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
        'list-date': { type: 'string' },
        parser: { type: 'string' },
        'clef-url': { type: 'string' },
        clairic: { type: 'boolean' },
        archive: { type: 'string' },
        'parse-limit': { type: 'string' },
        'no-geocode': { type: 'boolean' },
        save: { type: 'string' },
        load: { type: 'string' },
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
  for (const [option, owners] of Object.entries(SOURCE_OPTIONS)) {
    if (values[option as keyof typeof SOURCE_OPTIONS] !== undefined && !(owners as readonly Source[]).includes(chosen)) {
      return usageError(`--${option} applies only to ${owners.join(' and ')}`);
    }
  }
  if (chosen === 'voters' && values.source === undefined) return usageError('voters needs --source PATH');
  let date;
  let listDate;
  try {
    date = values.date === undefined ? undefined : parseIsoDate(values.date);
  } catch (err) {
    return usageError(`--date: ${describeError(err)}`);
  }
  try {
    listDate = values['list-date'] === undefined ? undefined : parseIsoDate(values['list-date']);
  } catch (err) {
    return usageError(`--list-date: ${describeError(err)}`);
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

  if (values.load !== undefined) {
    const others = (['parser', 'clef-url', 'clairic', 'archive', 'parse-limit', 'no-geocode', 'save', 'date'] as const).filter((o) => values[o] !== undefined);
    if (others.length) return usageError(`--load does not take --${others[0]}`);
  }

  const dbPath = values.db;
  await mkdir(dirname(dbPath), { recursive: true });

  try {
    const ok = await scrapers[chosen]({
      dbPath,
      ...(date === undefined ? {} : { scrapeDate: date }),
      ...budgetsMs,
      ...(values.source === undefined ? {} : chosen === 'voters' ? { sourcePath: values.source } : { sourceUrl: values.source }),
      ...(listDate === undefined ? {} : { listDate }),
      ...(values.parser === undefined ? {} : { parser: values.parser as ParserName }),
      ...(values['clef-url'] === undefined ? {} : { clefUrl: values['clef-url'] }),
      ...(values.clairic ? { clairic: true } : {}),
      ...(values.archive === undefined ? {} : { archiveDir: values.archive }),
      ...(parseLimit === undefined ? {} : { parseLimit }),
      ...(values['no-geocode'] ? { skipGeocoding: true } : {}),
      ...(values.save === undefined ? {} : { saveDir: values.save }),
      ...(values.load === undefined ? {} : { loadDir: values.load }),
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
