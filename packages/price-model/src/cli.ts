#!/usr/bin/env node
/**
 * `pnpm model <evaluate|rent|conversions|sale> [--db PATH] [--settings JSON] [query options]`
 *
 * evaluate   cross-validated error of the rent and sale models and the
 *            baselines, with the settings in use
 * rent       estimate a monthly rent from any of --parcel PARCEL_ID,
 *            --bedrooms N, --bathrooms N, --sqft N, --building-kind K and
 *            --area COUNCIL_OR_MARKET
 * conversions  the average rent short-term rentals would fetch long-term
 * sale       estimate a parcel's sale price: --parcel PARCEL_ID
 *
 * --settings takes a JSON object of `ModelSettings` overrides, e.g.
 * '{"markets":[],"dedupe":"none"}'.
 */

import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { Database } from '@anchorage-housing/db/database';

import { conversionRents, convertible, STR_DWELLING_ROWS_SQL, type StrDwellingRow } from './conversions.ts';
import { evaluate, type Metrics, type Scores } from './evaluate.ts';
import { hasDwelling, parcelByIdSql, rentQueryOf, saleQueryOf, type ParcelRow } from './parcel.ts';
import { prepare } from './prepare.ts';
import { fitRent, type Known } from './rent.ts';
import { FMR_ROWS_SQL, OFFER_ROWS_SQL, type FmrRow, type OfferRow } from './rows.ts';
import { fitSale } from './sale.ts';
import { withDefaults, type ModelSettings } from './settings.ts';

const DEFAULT_DB_PATH = fileURLToPath(new URL('../../../data/anchorage_housing.duckdb', import.meta.url));

const pct = (x: number) => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : '—');
const dollars = (x: number) => `$${Math.round(x).toLocaleString('en-US')}`;

function line(name: string, m: Metrics | null, coverage?: number): string {
  if (!m) return `  ${name.padEnd(24)} (no data)`;
  return (
    `  ${name.padEnd(24)} n=${String(m.n).padStart(5)}  median error ${pct(m.medianAbsPctError).padStart(6)}  ` +
    `mean error ${pct(m.meanAbsPctError).padStart(6)}  bias ${pct(m.bias).padStart(6)}` +
    (coverage === undefined ? '' : `  interval coverage ${pct(coverage)}`)
  );
}

const KNOWN_LABELS: Record<Known, string> = {
  parcel: 'parcel alone',
  bedrooms: '+ bedrooms',
  bathrooms: '+ bathrooms',
  everything: '+ all the post says',
};

function scoreLines(scores: Scores): string[] {
  return [
    ...(Object.keys(KNOWN_LABELS) as Known[]).map((known) => line(KNOWN_LABELS[known], scores.model[known])),
    line('median for bedrooms', scores.bedroomMedian),
    line('HUD FMR for bedrooms', scores.hudFmr),
  ];
}

/** The offers and HUD's rents, and the short-term rentals when `withStrs`, which takes seconds. */
async function load(dbPath: string, withStrs: boolean): Promise<{ offers: OfferRow[]; fmr: FmrRow[]; strs: StrDwellingRow[] }> {
  const db = await Database.open(dbPath);
  try {
    return { offers: await db.rows<OfferRow>(OFFER_ROWS_SQL), fmr: await db.rows<FmrRow>(FMR_ROWS_SQL), strs: withStrs ? await db.rows<StrDwellingRow>(STR_DWELLING_ROWS_SQL) : [] };
  } finally {
    db.close();
  }
}

async function readParcel(dbPath: string, parcelId: string): Promise<ParcelRow> {
  const db = await Database.open(dbPath);
  try {
    const [parcel] = await db.rows<ParcelRow>(parcelByIdSql(parcelId));
    if (!parcel) throw new Error(`no parcel ${parcelId}`);
    return parcel;
  } finally {
    db.close();
  }
}

function describe(p: ParcelRow): string {
  const facts = [
    p.parcel_type,
    p.community_council,
    `${p.total_living_units ?? 0} dwellings`,
    p.year_built && `built ${p.year_built}`,
    p.appraised_total_value && `appraised ${dollars(p.appraised_total_value)}`,
  ];
  return `${[p.parcel_address, p.condo_unit_number].filter(Boolean).join(' #')} (${facts.filter(Boolean).join(', ')})`;
}

export async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      db: { type: 'string', default: DEFAULT_DB_PATH },
      settings: { type: 'string' },
      bedrooms: { type: 'string' },
      bathrooms: { type: 'string' },
      sqft: { type: 'string' },
      'building-kind': { type: 'string' },
      area: { type: 'string' },
      parcel: { type: 'string' },
    },
    allowPositionals: true,
  });
  const settings: ModelSettings = withDefaults(values.settings ? JSON.parse(values.settings) : {});
  const command = positionals[0];
  const { offers, fmr, strs } = await load(values.db, command === 'evaluate' || command === 'conversions');
  const num = (v: string | undefined) => (v === undefined ? null : Number(v));

  if (command === 'evaluate') {
    const e = evaluate(offers, fmr, settings, strs);
    console.log(`settings: ${JSON.stringify(settings)}\n`);
    console.log(`rent (asking monthly rent, from ${e.rent.examples} offers; dropped: ${JSON.stringify(e.rent.dropped)})`);
    console.log(['on offers matched to a parcel', ...scoreLines(e.rent.matched)].join('\n'));
    if (e.rent.likeStrs) console.log(['the same offers, weighted to the kinds and sizes of short-term rentals', ...scoreLines(e.rent.likeStrs)].join('\n'));
    console.log(['on offers with no parcel', line('all the post says', e.rent.unmatched)].join('\n'));
    console.log(`\nsale (asking price; ${e.sale.offersWithParcel} offers matched a parcel; dropped: ${JSON.stringify(e.sale.dropped)})`);
    console.log(line('appraisal multiple', e.sale.model, e.sale.intervalCoverage));
    return 0;
  }
  if (command === 'rent') {
    const { examples } = prepare(offers, 'for_rent', settings);
    const parcel = values.parcel ? await readParcel(values.db, values.parcel) : null;
    if (parcel) console.log(describe(parcel));
    if (parcel && !hasDwelling(parcel)) throw new Error('the Muni counts no dwelling on this parcel');
    const fromParcel = parcel ? rentQueryOf(parcel) : {};
    const model = fitRent(examples, settings);
    const r = model.predict({
      ...fromParcel,
      bedrooms: num(values.bedrooms),
      bathrooms: num(values.bathrooms),
      sqft: num(values.sqft),
      buildingKind: values['building-kind'] ?? null,
      ...(values.area ? { area: values.area } : {}),
    });
    console.log(
      `${dollars(r.estimate)} a month${parcel ? ' for a dwelling there' : ''} (${pct(settings.intervalCoverage)} interval ${dollars(r.low)} to ${dollars(r.high)}), from ${model.examples.length} offers, ${model.matched} matched to a parcel`,
    );
    return 0;
  }
  if (command === 'conversions') {
    const model = fitRent(prepare(offers, 'for_rent', settings).examples, settings);
    console.log(`average long-term rent of the ${convertible(strs).length} dwellings listed whole as short-term rentals (95% interval)`);
    for (const g of conversionRents(model, strs)) {
      console.log(`  ${g.name.padEnd(20)} n=${String(g.dwellings).padStart(5)}  ${dollars(g.average)} a month (${dollars(g.low)} to ${dollars(g.high)})`);
    }
    return 0;
  }
  if (command === 'sale') {
    if (!values.parcel) throw new Error('sale needs --parcel');
    const parcel = await readParcel(values.db, values.parcel);
    const query = saleQueryOf(parcel);
    console.log(describe(parcel));
    if (!query) throw new Error('the Muni gives this parcel no appraised value');
    const model = fitSale(prepare(offers, 'for_sale', settings).examples, settings);
    const r = model.predict(query);
    console.log(`${dollars(r.estimate)} (${dollars(r.low)} to ${dollars(r.high)}), multiple from cell '${r.cell}' of ${model.n} offers`);
    return 0;
  }
  console.error('usage: pnpm model <evaluate|rent|conversions|sale> [--db PATH] [--settings JSON] [query options]');
  return 2;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
