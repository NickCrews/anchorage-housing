#!/usr/bin/env node
/**
 * `pnpm model <evaluate|rent|sale> [--db PATH] [--settings JSON] [query options]`
 *
 * evaluate   cross-validated error of the rent and sale models and the
 *            baselines, with the settings in use
 * rent       estimate a monthly rent: --bedrooms N [--bathrooms N]
 *            [--sqft N] [--building-kind K] [--area COUNCIL_OR_MARKET]
 *            [--parcel PARCEL_ID]. With a parcel, --bedrooms may be left out,
 *            and the rent is estimated from the parcel's facts alone
 * sale       estimate a parcel's sale price: --parcel PARCEL_ID
 *
 * --settings takes a JSON object of `ModelSettings` overrides, e.g.
 * '{"markets":[],"dedupe":"none"}'.
 */

import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { Database } from '@anchorage-housing/db/database';

import { evaluate, type Metrics } from './evaluate.ts';
import { hasDwelling, parcelByIdSql, rentQueryOf, saleQueryOf, type ParcelRow } from './parcel.ts';
import { prepare } from './prepare.ts';
import { fitParcelRent, fitRent } from './rent.ts';
import { FMR_ROWS_SQL, OFFER_ROWS_SQL, type FmrRow, type OfferRow } from './rows.ts';
import { fitSale } from './sale.ts';
import { withDefaults, type ModelSettings } from './settings.ts';

const DEFAULT_DB_PATH = fileURLToPath(new URL('../../../data/anchorage_housing.duckdb', import.meta.url));

const pct = (x: number) => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : '—');
const dollars = (x: number) => `$${Math.round(x).toLocaleString('en-US')}`;

function line(name: string, m: Metrics | null): string {
  if (!m) return `  ${name.padEnd(22)} (no data)`;
  return (
    `  ${name.padEnd(22)} n=${String(m.n).padStart(5)}  median error ${pct(m.medianAbsPctError).padStart(6)}  ` +
    `mean error ${pct(m.meanAbsPctError).padStart(6)}  interval coverage ${pct(m.intervalCoverage)}`
  );
}

async function load(dbPath: string): Promise<{ offers: OfferRow[]; fmr: FmrRow[] }> {
  const db = await Database.open(dbPath);
  try {
    return { offers: await db.rows<OfferRow>(OFFER_ROWS_SQL), fmr: await db.rows<FmrRow>(FMR_ROWS_SQL) };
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
  const { offers, fmr } = await load(values.db);
  const num = (v: string | undefined) => (v === undefined ? null : Number(v));

  if (command === 'evaluate') {
    const e = evaluate(offers, fmr, settings);
    console.log(`settings: ${JSON.stringify(settings)}\n`);
    console.log(`rent (asking monthly rent; dropped: ${JSON.stringify(e.rent.dropped)})`);
    console.log(line('model', e.rent.model));
    console.log(line('  on matched parcels', e.rent.modelOnParcels));
    console.log(line('  parcel facts alone', e.rent.parcelOnly));
    console.log(line('median for bedrooms', e.rent.bedroomMedian));
    console.log(line('HUD FMR for bedrooms', e.rent.hudFmr));
    console.log(`\nsale (asking price; ${e.sale.offersWithParcel} offers matched a parcel; dropped: ${JSON.stringify(e.sale.dropped)})`);
    console.log(line('appraisal multiple', e.sale.model));
    return 0;
  }
  if (command === 'rent') {
    const { examples } = prepare(offers, 'for_rent', settings);
    const parcel = values.parcel ? await readParcel(values.db, values.parcel) : null;
    if (parcel) console.log(describe(parcel));
    if (parcel && !hasDwelling(parcel)) throw new Error('the Muni counts no dwelling on this parcel');
    const fromParcel = parcel ? rentQueryOf(parcel) : { bedrooms: null };
    const model = parcel && values.bedrooms === undefined ? fitParcelRent(examples, settings) : fitRent(examples, settings);
    const r = model.predict({
      ...fromParcel,
      bedrooms: num(values.bedrooms),
      bathrooms: num(values.bathrooms),
      sqft: num(values.sqft),
      buildingKind: values['building-kind'] ?? null,
      ...(values.area ? { area: values.area } : {}),
    });
    console.log(
      `${dollars(r.estimate)} a month${parcel ? ' for a dwelling there' : ''} (${pct(settings.intervalCoverage)} interval ${dollars(r.low)} to ${dollars(r.high)}), from ${model.n} offers`,
    );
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
  console.error('usage: pnpm model <evaluate|rent|sale> [--db PATH] [--settings JSON] [query options]');
  return 2;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
