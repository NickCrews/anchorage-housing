import { useNavigate } from '@tanstack/react-router';
import { useState, type FC } from 'react';
import { searchOf, useRoute } from '../records/route';
import { BY_PLURAL, RECORD_TYPES, RECORDS, typesOf } from '../records/types';
import { SiteHeader } from '../site/SiteHeader';
import { LAYER_ORDER, type LayerType } from '../workspace/sources';
import { Workspace, type Preset } from '../workspace/Workspace';

/**
 * The explorer: a workspace with every record type, at `/explore/<plural>`
 * for the open table. It starts with that table's layer on the map, or the
 * listings when the type has no place on a map.
 */
export const Explorer: FC = () => {
  const { page, open, from } = useRoute();
  const navigate = useNavigate();
  const active = BY_PLURAL.get(page.split('/')[2] ?? '')?.type ?? 'listing';
  const [preset] = useState<Preset>(() => {
    const layer = LAYER_ORDER.find((type) => type === active) ?? 'listing';
    return { tables: [...RECORD_TYPES], layers: { [layer]: {} } satisfies Partial<Record<LayerType, object>> };
  });
  // A hand-edited link may name a field that doesn't hold this table's records.
  const via = from && RECORDS[from.type].columns.find((c) => c.key === from.via);
  const linked = via && via.kind === 'links' && typesOf(via.to).includes(active) ? from : null;
  return (
    <main className="bg-background flex h-full w-full flex-col">
      <SiteHeader />
      <h1 className="sr-only">Explore the data</h1>
      <Workspace preset={preset} active={active} linked={linked} onActivate={(type) => void navigate({ to: '/explore/{-$type}', params: { type: RECORDS[type].plural }, search: searchOf({ open, from: null }) })} />
    </main>
  );
};
