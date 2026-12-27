import { useMemo, useState, type FC, type ReactNode } from 'react';

import type { LadderStep } from '@anchorage-housing/price-model/misses';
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
import { Conversions } from './Conversions';
import { Compared, FoldTest, Kept, KnownOfHome, Ladder, MissHistogram, SaleDots, Worst } from './Figures';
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
  const e = fitted?.evaluation.rent.matched.model;
  const ladder = (step: LadderStep) => fitted?.ladder.find((s) => s.step === step);
  const [nothing, parcelAlone, withBedrooms] = [ladder('nothing'), ladder('year'), ladder('bedrooms')];

  return (
    <main className="bg-background h-full w-full overflow-y-auto">
      <SiteHeader />
      <article className="mx-auto max-w-3xl px-4 py-14">
        <h1 className="text-4xl font-semibold tracking-tight text-balance">What would this home rent or sell for?</h1>
        <p className="text-muted-foreground mt-5 text-lg leading-relaxed">
          No one publishes what each home in Anchorage rents or sells for. But the Muni keeps a record of every property, with what it
          thinks each is worth, and some people post their prices on Facebook. We learn from the posts how prices follow the Muni's records, and use
          that to estimate every home, posted or not.
        </p>
        {settings !== DEFAULT_SETTINGS && (
          <p className="mt-4 rounded-md border px-3 py-2 text-sm">
            The figures on this page use your settings.{' '}
            <button type="button" className="underline" onClick={() => setSettings(DEFAULT_SETTINGS)}>
              Back to ours
            </button>
          </p>
        )}

        <Part n={1} title="Try it on any address">
          <p>Any parcel in the Municipality will do. The address is enough, and anything else you know helps.</p>
          {live((f) => (
            <ParcelEstimate fitted={f} />
          ))}
        </Part>

        <Part n={2} title="What we know of a home">
          <p>
            For every home, we have the Muni's record of its <B>parcel</B>: the piece of land and what stands on it. It says nothing of bedrooms or rent. For a
            few homes, a public post in a Facebook housing group or on Marketplace says both. An AI model reads each post, and we look up the parcel at its address.
          </p>
          <Figure>
            <KnownOfHome />
          </Figure>
          <p>The posts are what the model learns from. Many can't be used: they are for homes outside the Muni, repeat another post, or give no price. And few give an address:</p>
          {live((f) => (
            <Kept fitted={f} />
          ))}
          <p>
            Posts matched to a parcel teach the most. The others still show what a bedroom or a bathroom is worth, so they count for less instead of
            nothing.
          </p>
        </Part>

        <Part n={3} title="Start from the parcel, then add what else you know">
          <p>
            The parcel alone gives a rent. It already allows for the bedrooms a building like that usually has. Each detail you add then moves the rent only as far as it
            differs from what we expected. Make up a home:
          </p>
          {live((f) => (
            <BuildRent fitted={f} />
          ))}
          <p>
            Each percentage is what a fact adds <em>to the ones above it</em>, not what it is worth alone: facts overlap, and in another order the steps
            would differ. The estimate would not.
          </p>
        </Part>

        <Part n={4} title="Which facts matter">
          <p>
            Tell the model one more thing at a time and see how far off it still is. Knowing nothing, a typical guess misses by{' '}
            <N>{nothing && pct1(nothing.error)}</N>. The Muni's record alone brings that to <N>{parcelAlone && pct1(parcelAlone.error)}</N>, and the number of bedrooms
            to <N>{withBedrooms && pct1(withBedrooms.error)}</N>.
          </p>
          {live((f) => (
            <Ladder fitted={f} />
          ))}
          <p>A parcel with several homes gets the rent of one of them.</p>
        </Part>

        <Part n={5} title="What would short-term rentals rent for?">
          <p>
            This is what we built the estimate for. A home rented to visitors could be rented to someone who lives here instead. Its parcel is known, and its listing gives the
            bedrooms and bathrooms, so we can estimate the rent of each, unfurnished and with the tenant paying the utilities:
          </p>
          {live((f) => (
            <Conversions fitted={f} />
          ))}
          <p>
            One home's estimate can be well off. The average is steadier, because misses above and below cancel out. The range is where the average would
            fall if we had happened on other posts. It doesn't cover the ways all posts could mislead us, listed below.
          </p>
        </Part>

        <Part n={6} title="A sale price is simpler">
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

        <Part n={7} title="How we know: hide some prices and guess them">
          <p>
            A model can look good by remembering what it was shown. So we split the posts into parts, hide one, learn from the rest, and
            guess the hidden prices. Then we hide the next. All posts from one address stay together, or the model could peek.
          </p>
          <Figure>
            <FoldTest folds={settings.folds} />
          </Figure>
          <p>
            Then we compare the guesses with what was asked, and with simpler ways to guess. Facebook has mostly apartments, and short-term rentals are mostly houses and
            duplexes, so we can also count the posts to match:
          </p>
          {live((f) => (
            <Compared fitted={f} offers={offers} fmr={fmr} />
          ))}
        </Part>

        <Part n={8} title="How far off is it, really?">
          <p>
            There are two honest answers. The <B>typical miss</B> is the middle one: half of the guesses do better, half worse. The{' '}
            <B>average miss</B> adds them all up, so a few terrible guesses pull it far up. Leave out the worst and watch which one moves:
          </p>
          {live((f) => (
            <MissHistogram fitted={f} />
          ))}
          <p>
            For rent, knowing the bedrooms and bathrooms, the typical miss is <N>{e && pct1(e.bathrooms.medianAbsPctError)}</N> and the average is <N>{e && pct1(e.bathrooms.meanAbsPctError)}</N>.
            Half of the guesses are within the first, but <N>{fitted && pct1(fitted.misses.rent.filter((m) => m.error > 0.5).length / fitted.misses.rent.length)}</N> are off by more than half the price.
          </p>
          {live((f) => (
            <Worst fitted={f} />
          ))}
          <p>
            Neither the records nor the posts say everything that sets a price. An owner may want a quick deal, and a rent far
            too low for the home may be bait for a scam. The guess can then be better than the "truth" we score it against.
          </p>
          <p>
            That is why every estimate comes with a range. For rent, it is as wide as it took to hold {pct1(settings.intervalCoverage)} of the hidden prices, and wider the less you
            tell us of the home. For sale prices it is set from the posts we learned from, and <N>{fitted && pct1(fitted.evaluation.sale.intervalCoverage)}</N> of the hidden ones fell inside.
          </p>
        </Part>

        <Part n={9} title="What could still be wrong">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <B>Asking is not paying.</B> We never see what was agreed. If places go for less than asked, every estimate is too high.
            </li>
            <li>
              <B>Facebook is not the whole market.</B> Large landlords and real estate agents mostly advertise elsewhere, and people who stay put don't post at all. A tenant of ten
              years likely pays less than a new one is asked.
            </li>
            <li>
              <B>Few posts give an address.</B> What we know about parcels comes from <N>{fitted && int(fitted.rent.matched)}</N> rent posts and <N>{fitted && int(fitted.sales.length)}</N>{' '}
              sale posts.
            </li>
            <li>
              <B>We can't see inside.</B> A new kitchen or a leaking roof changes the price, and neither the post's facts nor the Muni's record may show it.
            </li>
            <li>
              <B>Part of a house can look like all of it.</B> The Muni counts a house with a rented-out basement as one home, so the basement's rent is estimated
              from the value of the whole house, and is likely too high.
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

        <Part n={10} title="Change what we assume">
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
