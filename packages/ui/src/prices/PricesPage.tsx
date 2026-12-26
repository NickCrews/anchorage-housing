import { useMemo, useState, type FC, type ReactNode } from 'react';

import { median } from '@anchorage-housing/price-model/prepare';
import { FMR_ROWS_SQL, OFFER_ROWS_SQL, type FmrRow, type OfferRow } from '@anchorage-housing/price-model/rows';
import { DEFAULT_SETTINGS, type ModelSettings } from '@anchorage-housing/price-model/settings';

import { B, Figure, Part } from '../components/Explainer';
import { Loading } from '../components/Loading';
import { int, pct1 } from '../format';
import { useRow, useRows } from '../lib/query';
import { presentSql } from '../queries/offers';
import { REPO_URL } from '../site/links';
import { SiteHeader } from '../site/SiteHeader';
import { N } from '../story/ui';
import { BuildRent } from './BuildRent';
import { Compared, FoldTest, Kept, Ladder, MissHistogram, ReadPost, SaleDots, Worst } from './Figures';
import { fitAll, type Fitted } from './model';
import { Offers } from './Offers';
import { ParcelEstimate } from './ParcelEstimate';
import { Settings } from './Settings';

/**
 * How rents and sale prices are estimated, shown step by step, and how far off
 * the estimates are. The model is `packages/price-model`, fitted and tested in the
 * browser on the published offers, so every figure is of the latest data and of
 * the reader's settings.
 */
export const PricesPage: FC = () => {
  const { row: offersPresent } = useRow(presentSql('facebook_offers_located'));
  const { row: fmrPresent } = useRow(presentSql('hud_fair_market_rents'));
  const haveOffers = (offersPresent?.n ?? 0) > 0;
  const { rows: offers, isLoading, error } = useRows<OfferRow>(OFFER_ROWS_SQL, { enabled: haveOffers });
  const { rows: fmr } = useRows<FmrRow>(FMR_ROWS_SQL, { enabled: (fmrPresent?.n ?? 0) > 0 });
  const [settings, setSettings] = useState<ModelSettings>(DEFAULT_SETTINGS);

  const { fitted, problem } = useMemo((): { fitted: Fitted | null; problem: string | null } => {
    if (!offers.length) return { fitted: null, problem: null };
    try {
      return { fitted: fitAll(offers, fmr, settings), problem: null };
    } catch (err) {
      return { fitted: null, problem: err instanceof Error ? err.message : String(err) };
    }
  }, [offers, fmr, settings]);
  const empty = offersPresent && (!haveOffers || (!isLoading && !offers.length));
  const failed = error?.message ?? problem ?? (empty ? 'The database holds no housing posts, so there is nothing to show here.' : null);

  /** A figure of the fitted model, once there is one. */
  const live = (show: (f: Fitted) => ReactNode) => (
    <Figure>
      {fitted ? (
        show(fitted)
      ) : failed ? (
        <p className="text-destructive text-sm">{failed}</p>
      ) : (
        <div className="h-48">
          <Loading message="Reading the posts" />
        </div>
      )}
    </Figure>
  );
  const e = fitted?.evaluation;
  const [first, beforeBedrooms, withBedrooms] = [fitted?.ladder[0], fitted?.ladder.at(-2), fitted?.ladder.at(-1)];

  return (
    <main className="bg-background h-full w-full overflow-y-auto">
      <SiteHeader />
      <article className="mx-auto max-w-3xl px-4 py-14">
        <h1 className="text-4xl font-semibold tracking-tight text-balance">How we estimate what a place rents or sells for</h1>
        <p className="text-muted-foreground mt-5 text-lg leading-relaxed">
          No one publishes what each home in Anchorage rents or sells for. But people post their prices on Facebook, and the Muni
          records what it thinks every property is worth. We learn how the two go together, and use that to estimate the homes nobody posted.
        </p>
        <p className="mt-4 text-sm">
          <a href="#try" className="underline">
            Skip to an estimate for any address
          </a>
        </p>
        {settings !== DEFAULT_SETTINGS && (
          <p className="mt-4 rounded-md border px-3 py-2 text-sm">
            The figures on this page use your settings.{' '}
            <button type="button" className="underline" onClick={() => setSettings(DEFAULT_SETTINGS)}>
              Back to ours
            </button>
          </p>
        )}

        <Part n={1} title="Start with what people ask">
          <p>
            We collect public posts from Facebook housing groups and Marketplace. Each is written its own way, so an AI model reads out the
            price, the size and the place. When there is a street address, we look up the parcel: the Muni's record of that piece of land and what stands on it.
          </p>
          <Figure>
            <ReadPost />
          </Figure>
          <p>Most posts can't be used. Many give no price, and the same place is often posted again and again:</p>
          {live((f) => (
            <Kept fitted={f} />
          ))}
        </Part>

        <Part n={2} title="Build a rent from the facts">
          <p>
            Start from the typical rent. Each fact then moves it up or down by a percentage, and the model's whole job is to find the
            percentages that fit the posts best. Make up a home:
          </p>
          {live((f) => (
            <BuildRent fitted={f} />
          ))}
          <p>
            Facts overlap: a home with more bedrooms usually has more bathrooms and a dearer building. So each percentage is what that
            fact adds <em>beside the others</em>, not what it is worth alone. With so few posts matched to a
            parcel, the model can't always tell such facts apart, and one may even point the wrong way: trust the estimate more than any single step.
          </p>
        </Part>

        <Part n={3} title="Which facts matter">
          <p>
            Tell the model one more thing at a time and see how far off it still is. Knowing nothing, a typical guess misses by{' '}
            <N>{first && pct1(first.error)}</N>. The Muni's record alone brings that to <N>{beforeBedrooms && pct1(beforeBedrooms.error)}</N>.
          </p>
          {live((f) => (
            <Ladder fitted={f} />
          ))}
          <p>
            With the number of bedrooms it is <N>{withBedrooms && pct1(withBedrooms.error)}</N>. The Muni doesn't publish bedrooms, so for a home nobody posted, that
            is the most useful thing you can add. A parcel with several homes gets the rent of one of them.
          </p>
        </Part>

        <Part n={4} title="A sale price is simpler">
          <p>
            The Muni appraises every property each year. Asking prices follow those appraisals closely, a little above them:
          </p>
          {live((f) => (
            <SaleDots fitted={f} />
          ))}
          <p>
            So we multiply the appraisal by the middle ratio for that type of parcel, and for its neighborhood where there are enough
            posts. We tried adding the building's value, its age and the number of homes. The guesses got no better, most likely because the
            appraisal already counts them.
          </p>
        </Part>

        <Part n={5} title="How we know: hide some prices and guess them">
          <p>
            A model can look good by remembering what it was shown. So we split the posts into parts, hide one, learn from the rest, and
            guess the hidden prices. Then we hide the next. All posts from one address stay together, or the model could peek.
          </p>
          <Figure>
            <FoldTest folds={settings.folds} />
          </Figure>
          <p>Then we compare the guesses with what was asked, and with simpler ways to guess:</p>
          {live((f) => (
            <Compared fitted={f} />
          ))}
        </Part>

        <Part n={6} title="How far off is it, really?">
          <p>
            There are two honest answers. The <B>typical miss</B> is the middle one: half of the guesses do better, half worse. The{' '}
            <B>average miss</B> adds them all up, so a few terrible guesses pull it far up. Leave out the worst and watch which one moves:
          </p>
          {live((f) => (
            <MissHistogram fitted={f} />
          ))}
          <p>
            For rent, the typical miss is <N>{e && pct1(e.rent.model.medianAbsPctError)}</N> and the average is <N>{e && pct1(e.rent.model.meanAbsPctError)}</N>.
            Half of the guesses are within the first, but <N>{fitted && pct1(fitted.misses.rent.filter((m) => m.error > 0.5).length / fitted.misses.rent.length)}</N> are off by more than half the price.
          </p>
          {live((f) => (
            <Worst fitted={f} />
          ))}
          <p>
            The posts don't say everything that sets a price. A cabin may have no running water, an owner may want a quick deal, and a rent far
            too low for the home may be bait for a scam. The guess can then be better than the "truth" we score it against.
          </p>
          <p>
            That is why every estimate comes with a range. It is set so that {pct1(settings.intervalCoverage)} of asking prices fall inside. On hidden posts,{' '}
            <N>{e && pct1(e.rent.model.intervalCoverage)}</N> of rents and <N>{e && pct1(e.sale.model.intervalCoverage)}</N> of sale prices did.
          </p>
        </Part>

        <Part n={7} title="What could still be wrong">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <B>Asking is not paying.</B> We never see what was agreed. If places go for less than asked, every estimate is too high.
            </li>
            <li>
              <B>Facebook is not the whole market.</B> Large landlords and real estate agents mostly advertise elsewhere, and people who stay put don't post at all. A tenant of ten
              years likely pays less than a new one is asked.
            </li>
            <li>
              <B>Few posts give an address.</B> What we know about parcels comes from <N>{fitted && int(fitted.misses.parcel.length)}</N> rent posts and <N>{fitted && int(fitted.sales.length)}</N>{' '}
              sale posts.
            </li>
            <li>
              <B>We can't see inside.</B> A new kitchen or a leaking roof changes the price, and neither the post's facts nor the Muni's record may show it.
            </li>
            <li>
              <B>Unusual homes look too ordinary.</B> With little to learn from, the model guesses nearer the middle: too low for the dearest homes and too high
              for the cheapest.
            </li>
            <li>
              <B>Sale prices of apartment buildings are the least certain.</B> The ratios come from houses and condos.
            </li>
          </ul>
        </Part>

        <div id="try" className="scroll-mt-20">
          <Part n={8} title="Try it on any address">
            <p>Any parcel in the Municipality, posted or not. Add the bedrooms if you know them.</p>
            {live((f) => (
              <ParcelEstimate fitted={f} />
            ))}
          </Part>
        </div>

        <Part n={9} title="Change what we assume">
          <p>Which posts count and what the model may use are our choices. Change one and every figure on this page is worked out again.</p>
          <Figure>
            <details className="rounded-lg border p-4 sm:p-5">
              <summary className="cursor-pointer text-sm font-medium">Our choices</summary>
              <div className="mt-5 space-y-6">
                {failed ? (
                  <p className="text-destructive text-sm">{failed}</p>
                ) : (
                  fitted && (
                    <p className="text-sm" aria-live="polite">
                      Typical miss with these: <b>{(100 * median(fitted.misses.rent.map((m) => m.error))).toFixed(1)}%</b> on rent,{' '}
                      <b>{(100 * median(fitted.misses.sale.map((m) => m.error))).toFixed(1)}%</b> on sale prices.
                    </p>
                  )
                )}
                <Settings settings={settings} onChange={setSettings} />
              </div>
            </details>
          </Figure>
        </Part>

        <div className="mt-12 border-t pt-6 text-sm">
          <a href={`${REPO_URL}/tree/main/packages/price-model`} className="underline" target="_blank" rel="noreferrer">
            The model, with code
          </a>
        </div>
      </article>
      {offers.length > 0 && <Offers />}
    </main>
  );
};
