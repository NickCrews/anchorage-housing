import { useMemo, useState } from 'react';

import { evaluate, type Metrics } from '@anchorage-housing/price-model/evaluate';
import { MARKETS } from '@anchorage-housing/price-model/markets';
import { prepare } from '@anchorage-housing/price-model/prepare';
import { fitRent, type RentQuery } from '@anchorage-housing/price-model/rent';
import { FMR_ROWS_SQL, OFFER_ROWS_SQL, type FmrRow, type OfferRow } from '@anchorage-housing/price-model/rows';
import { fitSale } from '@anchorage-housing/price-model/sale';
import { DEFAULT_SETTINGS, type ModelSettings } from '@anchorage-housing/price-model/settings';

import { useRow, useRows } from '../lib/query';
import { Loading } from '../components/Loading';
import { SiteHeader } from '../site/SiteHeader';
import { Offers } from './Offers';

/**
 * The price model, run in the browser on the published Facebook offers.
 * Every setting is a judgement the model makes; changing one refits the
 * models and re-runs the cross-validation, so a reader sees what it costs
 * or gains. The code is `packages/price-model`, the same the CLI runs.
 */

const pct = (x: number) => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : '—');
const dollars = (x: number) => (Number.isFinite(x) ? `$${Math.round(x).toLocaleString('en-US')}` : '—');

const BUILDING_KINDS = ['house', 'apartment', 'condo', 'townhouse', 'multiplex', 'manufactured_home', 'cabin', 'other'];
const PARCEL_TYPES = ['RESIDENTIAL', 'CONDO', 'APARTMENT', 'MH PARK', 'COMMERCIAL', 'OTHER'];
const FEATURE_LABELS: Record<keyof ModelSettings['features'], string> = {
  bedrooms: 'Bedrooms',
  bathrooms: 'Bathrooms',
  sqft: 'Square feet',
  buildingKind: 'Building kind',
  area: 'Community council or market',
  furnished: 'Furnished',
  utilitiesIncluded: 'Utilities included',
  postedYear: 'Year posted',
};

const present = (name: string) =>
  `SELECT count(*)::INT AS n FROM (SELECT view_name AS name FROM duckdb_views() UNION ALL SELECT table_name FROM duckdb_tables())
   WHERE name = '${name}'`;

function Field({ label, children, note }: { label: string; children: React.ReactNode; note?: string }) {
  return (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      <div className="mt-1">{children}</div>
      {note ? <p className="mt-1 text-xs text-gray-500">{note}</p> : null}
    </label>
  );
}

const input = 'w-full rounded border border-gray-300 px-2 py-1 text-sm';

function MetricsRow({ name, m }: { name: string; m: Metrics | null }) {
  return (
    <tr className="border-t">
      <td className="py-1 pr-4">{name}</td>
      <td className="pr-4 text-right">{m ? m.n : '—'}</td>
      <td className="pr-4 text-right">{m ? pct(m.medianAbsPctError) : '—'}</td>
      <td className="pr-4 text-right">{m ? pct(m.meanAbsPctError) : '—'}</td>
      <td className="text-right">{m ? pct(m.intervalCoverage) : '—'}</td>
    </tr>
  );
}

function toggle<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

export function PricesPage() {
  const { row: offersPresent } = useRow<{ n: number }>(present('facebook_offers_located'));
  const { row: fmrPresent } = useRow<{ n: number }>(present('hud_fair_market_rents'));
  const haveOffers = (offersPresent?.n ?? 0) > 0;
  const { rows: offers, isLoading, error } = useRows<OfferRow & Record<string, unknown>>(OFFER_ROWS_SQL, { enabled: haveOffers });
  const { rows: fmr } = useRows<FmrRow & Record<string, unknown>>(FMR_ROWS_SQL, { enabled: (fmrPresent?.n ?? 0) > 0 });

  const [settings, setSettings] = useState<ModelSettings>(DEFAULT_SETTINGS);
  const set = <K extends keyof ModelSettings>(key: K, value: ModelSettings[K]) => setSettings((s) => ({ ...s, [key]: value }));
  const [query, setQuery] = useState<RentQuery>({ bedrooms: 2, bathrooms: 1, sqft: null, buildingKind: null, area: null });
  const [appraised, setAppraised] = useState(400_000);
  const [parcelType, setParcelType] = useState('RESIDENTIAL');

  const result = useMemo(() => {
    if (!offers.length) return null;
    try {
      const rentExamples = prepare(offers, 'for_rent', settings).examples;
      const saleExamples = prepare(offers, 'for_sale', settings).examples;
      const rent = fitRent(rentExamples, settings);
      const sale = fitSale(saleExamples, settings);
      const areas = [...new Set(rentExamples.map((e) => e.area))].sort();
      return { evaluation: evaluate(offers, fmr, settings), rent, sale, areas, error: null };
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  }, [offers, fmr, settings]);

  return (
    <main className="h-full w-full overflow-auto bg-white text-gray-900">
      <SiteHeader />
      <header className="border-b px-6 py-4">
        <h1 className="text-2xl font-semibold">What does a place rent or sell for?</h1>
        <p className="mt-1 max-w-3xl text-sm text-gray-600">
          Estimates from asking prices in public Facebook housing posts, the Muni's parcel appraisals and HUD's Fair Market
          Rents. Every choice the model makes is a setting on the left; changing one refits the model and measures it again
          on posts it did not see. Asking prices are what is measured: what a place rents or sells for can differ.
        </p>
      </header>

      {!offersPresent || (haveOffers && isLoading) ? (
        <div className="h-64">
          <Loading message="Reading the offers" />
        </div>
      ) : error ? (
        <p className="p-6 text-sm text-red-700">{error.message}</p>
      ) : !offers.length ? (
        <p className="p-6 text-sm">
          The database holds no Facebook housing posts yet, so there is nothing to estimate from.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-6 p-6 lg:grid-cols-[22rem_1fr]">
          <aside className="space-y-4">
            <h2 className="text-lg font-semibold">Settings</h2>
            <Field label="Markets" note="Where the post or its group says the place is. None ticked trains on all.">
              <div className="flex flex-wrap gap-2">
                {MARKETS.map((m) => (
                  <label key={m} className="flex items-center gap-1 text-sm">
                    <input type="checkbox" checked={settings.markets.includes(m)} onChange={() => set('markets', toggle(settings.markets, m))} />
                    {m}
                  </label>
                ))}
              </div>
            </Field>
            <Field label="Reposts" note="The same text reposted with a new price or date.">
              <select className={input} value={settings.dedupe} onChange={(e) => set('dedupe', e.target.value as ModelSettings['dedupe'])}>
                <option value="normalized_text">Count once, at the latest price</option>
                <option value="none">Count every post</option>
              </select>
            </Field>
            <Field label="Posted since">
              <input className={input} type="date" value={settings.postedSince ?? ''} onChange={(e) => set('postedSince', e.target.value || null)} />
            </Field>
            <Field label={`Minimum probability a post is about housing: ${settings.minHousingProbability.toFixed(2)}`}>
              <input className="w-full" type="range" min={0} max={1} step={0.05} value={settings.minHousingProbability} onChange={(e) => set('minHousingProbability', Number(e.target.value))} />
            </Field>
            <Field label={`Minimum parser confidence in a value: ${settings.minFieldConfidence.toFixed(2)}`} note="Values below it count as missing.">
              <input className="w-full" type="range" min={0} max={1} step={0.05} value={settings.minFieldConfidence} onChange={(e) => set('minFieldConfidence', Number(e.target.value))} />
            </Field>
            <Field label="Monthly rents kept, dollars">
              <div className="flex gap-2">
                <input className={input} type="number" value={settings.rentRange[0]} onChange={(e) => set('rentRange', [Number(e.target.value), settings.rentRange[1]])} />
                <input className={input} type="number" value={settings.rentRange[1]} onChange={(e) => set('rentRange', [settings.rentRange[0], Number(e.target.value)])} />
              </div>
            </Field>
            <Field label="Rent model features">
              <div className="grid grid-cols-2 gap-1">
                {(Object.keys(FEATURE_LABELS) as (keyof ModelSettings['features'])[]).map((f) => (
                  <label key={f} className="flex items-center gap-1 text-sm">
                    <input type="checkbox" checked={settings.features[f]} onChange={() => setSettings((s) => ({ ...s, features: { ...s.features, [f]: !s.features[f] } }))} />
                    {FEATURE_LABELS[f]}
                  </label>
                ))}
              </div>
            </Field>
            <Field label={`Ridge penalty: ${settings.ridgeLambda}`} note="Higher pulls rarely seen categories toward the average.">
              <input className="w-full" type="range" min={0} max={20} step={0.5} value={settings.ridgeLambda} onChange={(e) => set('ridgeLambda', Number(e.target.value))} />
            </Field>
            <Field label={`Fewest offers for its own area: ${settings.minAreaCount}`}>
              <input className="w-full" type="range" min={1} max={60} step={1} value={settings.minAreaCount} onChange={(e) => set('minAreaCount', Number(e.target.value))} />
            </Field>
            <Field label={`Interval coverage: ${pct(settings.intervalCoverage)}`}>
              <input className="w-full" type="range" min={0.5} max={0.95} step={0.05} value={settings.intervalCoverage} onChange={(e) => set('intervalCoverage', Number(e.target.value))} />
            </Field>
            <Field label="Parcel types for sale multiples" note="Types whose appraisal stands for the one dwelling offered.">
              <div className="flex flex-wrap gap-2">
                {PARCEL_TYPES.map((t) => (
                  <label key={t} className="flex items-center gap-1 text-sm">
                    <input type="checkbox" checked={settings.saleParcelTypes.includes(t)} onChange={() => set('saleParcelTypes', toggle(settings.saleParcelTypes, t))} />
                    {t}
                  </label>
                ))}
              </div>
            </Field>
            <button className="rounded border px-3 py-1 text-sm" onClick={() => setSettings(DEFAULT_SETTINGS)}>
              Reset to the repo's choices
            </button>
          </aside>

          <main className="space-y-8">
            {result && 'error' in result && result.error ? (
              <p className="text-sm text-red-700">{result.error}</p>
            ) : result && 'evaluation' in result && result.evaluation ? (
              <>
                <section>
                  <h2 className="text-lg font-semibold">How far off is it?</h2>
                  <p className="text-sm text-gray-600">
                    Error on posts left out of fitting, five folds, reposts kept together. A baseline is a simple rule to beat.
                  </p>
                  <table className="mt-2 text-sm">
                    <thead>
                      <tr className="text-left text-gray-500">
                        <th className="pr-4">Monthly rent</th>
                        <th className="pr-4 text-right">Offers</th>
                        <th className="pr-4 text-right">Median error</th>
                        <th className="pr-4 text-right">Mean error</th>
                        <th className="text-right">In interval</th>
                      </tr>
                    </thead>
                    <tbody>
                      <MetricsRow name="This model" m={result.evaluation.rent.model} />
                      <MetricsRow name="Median for its bedrooms" m={result.evaluation.rent.bedroomMedian} />
                      <MetricsRow name="HUD Fair Market Rent" m={result.evaluation.rent.hudFmr} />
                    </tbody>
                    <thead>
                      <tr className="text-left text-gray-500">
                        <th className="pt-4 pr-4">Sale price</th>
                      </tr>
                    </thead>
                    <tbody>
                      <MetricsRow name="Appraisal multiple" m={result.evaluation.sale.model} />
                    </tbody>
                  </table>
                  <p className="mt-2 text-xs text-gray-500">
                    Rent offers left out: {Object.entries(result.evaluation.rent.dropped).map(([k, v]) => `${k} ${v}`).join(', ')}.
                  </p>
                </section>

                <section>
                  <h2 className="text-lg font-semibold">Estimate a rent</h2>
                  <div className="mt-2 grid max-w-2xl grid-cols-2 gap-3 md:grid-cols-3">
                    <Field label="Bedrooms">
                      <input className={input} type="number" min={0} value={query.bedrooms ?? ''} onChange={(e) => setQuery({ ...query, bedrooms: e.target.value === '' ? null : Number(e.target.value) })} />
                    </Field>
                    <Field label="Bathrooms">
                      <input className={input} type="number" min={0} step={0.5} value={query.bathrooms ?? ''} onChange={(e) => setQuery({ ...query, bathrooms: e.target.value === '' ? null : Number(e.target.value) })} />
                    </Field>
                    <Field label="Square feet">
                      <input className={input} type="number" min={0} value={query.sqft ?? ''} onChange={(e) => setQuery({ ...query, sqft: e.target.value === '' ? null : Number(e.target.value) })} />
                    </Field>
                    <Field label="Building kind">
                      <select className={input} value={query.buildingKind ?? ''} onChange={(e) => setQuery({ ...query, buildingKind: e.target.value || null })}>
                        <option value="">Unknown</option>
                        {BUILDING_KINDS.map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Area">
                      <select className={input} value={query.area ?? ''} onChange={(e) => setQuery({ ...query, area: e.target.value || null })}>
                        <option value="">Unknown</option>
                        {result.areas!.map((a) => (
                          <option key={a}>{a}</option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  {(() => {
                    const r = result.rent!.predict(query);
                    return (
                      <p className="mt-3 text-xl">
                        {dollars(r.estimate)} a month{' '}
                        <span className="text-sm text-gray-600">
                          ({pct(settings.intervalCoverage)} of similar offers between {dollars(r.low)} and {dollars(r.high)}; fitted on {result.rent!.n} offers)
                        </span>
                      </p>
                    );
                  })()}
                </section>

                <section>
                  <h2 className="text-lg font-semibold">Estimate a sale price</h2>
                  <div className="mt-2 grid max-w-xl grid-cols-2 gap-3">
                    <Field label="Muni appraised value">
                      <input className={input} type="number" value={appraised} onChange={(e) => setAppraised(Number(e.target.value))} />
                    </Field>
                    <Field label="Parcel type">
                      <select className={input} value={parcelType} onChange={(e) => setParcelType(e.target.value)}>
                        {PARCEL_TYPES.map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  {(() => {
                    try {
                      const r = result.sale!.predict({ appraisedValue: appraised, parcelType, area: null });
                      return (
                        <p className="mt-3 text-xl">
                          {dollars(r.estimate)}{' '}
                          <span className="text-sm text-gray-600">
                            ({dollars(r.low)} to {dollars(r.high)}; asking price over appraisal for {r.cell === '|' ? 'all parcels' : r.cell.replace('|', '')}, from {result.sale!.n} offers)
                          </span>
                        </p>
                      );
                    } catch (err) {
                      return <p className="mt-3 text-sm text-red-700">{err instanceof Error ? err.message : String(err)}</p>;
                    }
                  })()}
                </section>

                <section>
                  <h2 className="text-lg font-semibold">What moves the rent</h2>
                  <p className="text-sm text-gray-600">The rent model's coefficients, as a percentage change in rent, largest first.</p>
                  <table className="mt-2 text-sm">
                    <tbody>
                      {result
                        .rent!.coefficients.filter((c) => c.name !== 'intercept')
                        .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
                        .slice(0, 20)
                        .map((c) => (
                          <tr key={c.name} className="border-t">
                            <td className="py-1 pr-4">{c.name}</td>
                            <td className="text-right">{`${c.value >= 0 ? '+' : ''}${((Math.exp(c.value) - 1) * 100).toFixed(1)}%`}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </section>
              </>
            ) : null}
          </main>
        </div>
      )}
      {offers.length > 0 && <Offers />}
    </main>
  );
}
