import { useState, type FC } from 'react';
import { ColumnChart } from '../workspace/charts';
import { Grid } from '../workspace/Grid';
import { LayerMap } from '../workspace/LayerMap';
import type { LayerStyle } from '../workspace/layerStyle';
import { useView } from '../workspace/view';
import { OFFERS } from './offerSources';

const STYLE: LayerStyle = { shape: 'points', colorBy: 'offer', color: [47, 98, 208], size: 4, opacity: 0.8 };

/** The offers on a map, in charts and in a grid that share their filters. They do not change what the model is fitted on. */
export const Offers: FC = () => {
  const view = useView(OFFERS);
  const [layers] = useState({ style: STYLE, backdrop: true });
  return (
    <section className="mt-12 border-t pt-6">
      <h2 className="text-lg font-semibold">The posts</h2>
      <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
        Every post's asking price. Filtering here narrows the map, charts and table, not the posts the model learns from.
      </p>
      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_18rem]">
        <div className="relative h-96 overflow-hidden rounded border">
          <LayerMap layers={[{ view, ...layers }]} />
        </div>
        <div className="space-y-4">
          {['rent', 'sale', 'building_kind'].map((key) => (
            <div key={key}>
              <h3 className="mb-1 text-xs font-semibold">{OFFERS.columns.find((c) => c.key === key)?.label}</h3>
              <ColumnChart view={view} column={key} />
            </div>
          ))}
        </div>
      </div>
      <div className="mt-4 h-96 rounded border">
        <Grid view={view} />
      </div>
    </section>
  );
};
