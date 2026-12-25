import { useState, type FC } from 'react';
import { COUNCIL } from '../records/values';
import { ColumnChart } from '../workspace/charts';
import { Grid } from '../workspace/Grid';
import { LayerMap } from '../workspace/LayerMap';
import type { LayerStyle } from '../workspace/layerStyle';
import { useView, type Source } from '../workspace/view';

/** The offers the model learns from: one row per place advertised in a post, with its asking price. */
const OFFERS: Source = {
  table: `(SELECT o.post_occurrence_id || '-' || o.offer_index AS id,
      coalesce(o.address, o.place_hint, o.group_place_hint, 'No address given') AS label,
      CASE o.offer_kind WHEN 'for_rent' THEN 'For rent' ELSE 'For sale' END AS offer,
      o.building_kind, o.bedrooms, o.bathrooms, o.sqft, o.community_council, o.parcel_id,
      p.rent, p.sale, coalesce(o.posted_at, o.fetched_at)::DATE AS posted_on, o.url,
      o.geocoded_lng AS lng, o.geocoded_lat AS lat
    FROM facebook_offers_located o
    LEFT JOIN (SELECT post_occurrence_id, offer_index,
                 max(amount) FILTER (WHERE role = 'rent' AND period = 'month') AS rent,
                 max(amount) FILTER (WHERE role = 'sale') AS sale
               FROM facebook_offer_prices GROUP BY ALL) p USING (post_occurrence_id, offer_index)
    WHERE o.offer_kind IN ('for_rent', 'for_sale')) AS offers`,
  needs: 'database',
  noun: 'offers',
  idKey: 'id',
  labelKey: 'label',
  columns: [
    { key: 'label', label: 'Place', kind: 'text', width: 220, address: true, help: 'The address or area the post gives. Many posts name only a neighborhood.' },
    { key: 'offer', label: 'Offer', kind: 'tag', width: 110, values: ['For rent', 'For sale'], help: 'Whether the place is for rent or for sale.' },
    { key: 'rent', label: 'Monthly rent', kind: 'money', width: 130, help: 'The rent asked. What was agreed may differ, and utilities may or may not be included.' },
    { key: 'sale', label: 'Sale price', kind: 'money', width: 120, help: 'The price asked, not the price paid.' },
    { key: 'building_kind', label: 'Building', kind: 'tag', width: 130, help: 'The kind of building, read from the post by software, so a few are wrong.' },
    { key: 'bedrooms', label: 'Bedrooms', kind: 'int', width: 115, help: 'As the post states.' },
    { key: 'bathrooms', label: 'Bathrooms', kind: 'int', width: 120, help: 'As the post states.' },
    { key: 'sqft', label: 'Square feet', kind: 'int', width: 125, help: 'As the post states. Most leave it out.' },
    { ...COUNCIL, key: 'community_council', label: 'Council', kind: 'tag', width: 160, help: 'The community council the place is in. Empty when the post gives too little to locate it.' },
    { key: 'parcel_id', label: 'Parcel', kind: 'link', to: 'parcel', width: 190, help: 'The parcel at the address, when the post gives a full one.' },
    { key: 'posted_on', label: 'Posted', kind: 'date', width: 120, help: 'When it was posted, or collected if the post shows no date.' },
    { key: 'url', label: 'Post', kind: 'url', width: 80, help: 'The post on Facebook. It may need a group membership, or be gone.' },
  ],
  mapped: true,
  card: { tags: ['offer', 'building_kind'], stats: ['rent', 'sale', 'bedrooms', 'bathrooms', 'sqft', 'posted_on'] },
  defaultSort: { key: 'posted_on', desc: true },
};

const STYLE: LayerStyle = { shape: 'points', colorBy: 'offer', color: [47, 98, 208], size: 4, opacity: 0.8 };

/** The offers on a map, in charts and in a grid that share their filters. They do not change what the model is fitted on. */
export const Offers: FC = () => {
  const view = useView(OFFERS);
  const [layers] = useState({ style: STYLE, backdrop: true });
  return (
    <section className="border-t p-6">
      <h2 className="text-lg font-semibold">The offers</h2>
      <p className="mt-1 max-w-3xl text-sm text-gray-600">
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
