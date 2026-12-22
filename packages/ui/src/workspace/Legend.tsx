import { Tooltip, TooltipContent, TooltipTrigger } from '@sqlrooms/ui';
import { ChevronDown, Eye, EyeOff, SlidersHorizontal, type LucideIcon } from 'lucide-react';
import { useState, type FC } from 'react';
import { LayerSettings } from './LayerSettings';
import { isMarked, type LayerState, type MapLayer } from './layerStyle';
import { css, type LegendItem, type Rgb } from './palette';
import { columnOf } from './view';

export type OnLayer = (layer: MapLayer, patch: Partial<LayerState>) => void;

interface LegendProps {
  layers: MapLayer[];
  /** What each color of the layer with this noun means; null when it has one color. */
  itemsOf: (noun: string) => LegendItem[] | null;
  onLayer?: OnLayer;
}

/**
 * What the map's colors mean. Clicking a category filters to it. With
 * `onLayer` it is also the map's controls: it lists the hidden layers too, and
 * each layer has a button that shows or hides it and one that opens its style.
 */
export const Legend: FC<LegendProps> = ({ layers, itemsOf, onLayer }) => {
  // On a phone the open controls would cover the map.
  const [open, setOpen] = useState(() => !onLayer || window.matchMedia('(min-width: 640px)').matches);
  const [styled, setStyled] = useState<string | null>(null);
  if (layers.length === 0) return null;
  return (
    <div
      className={`bg-background/95 absolute right-2 bottom-7 z-10 max-h-[calc(100%-2.75rem)] overflow-y-auto rounded-md border px-2 py-1.5 text-[11px] shadow backdrop-blur ${!onLayer ? 'max-w-52' : !open ? '' : styled ? 'w-64' : 'w-52'}`}
    >
      {onLayer && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="text-muted-foreground hover:text-foreground flex w-full items-center justify-between gap-3">
          On the map
          <ChevronDown className={`h-3.5 w-3.5 ${open ? '' : 'rotate-180'}`} aria-hidden />
        </button>
      )}
      {open && (
        <ul className={onLayer ? 'mt-1 space-y-1.5' : 'space-y-2'}>
          {layers.map((layer) => {
            const { noun } = layer.view.source;
            return (
              <LayerItem
                key={noun}
                layer={layer}
                items={itemsOf(noun)}
                onChange={onLayer && ((patch) => onLayer(layer, patch))}
                styling={styled === noun}
                onStyling={() => setStyled(styled === noun ? null : noun)}
              />
            );
          })}
        </ul>
      )}
    </div>
  );
};

interface LayerItemProps {
  layer: MapLayer;
  items: LegendItem[] | null;
  onChange?: (patch: Partial<LayerState>) => void;
  /** Whether its style settings are open. */
  styling: boolean;
  onStyling: () => void;
}

const LayerItem: FC<LayerItemProps> = ({ layer, items, onChange, styling, onStyling }) => {
  const { view, style, visible = true } = layer;
  const { noun } = view.source;
  const legend = visible && isMarked(style.shape) ? items : null;
  const column = style.colorBy ? columnOf(view.source, style.colorBy) : undefined;
  return (
    <li>
      <div className="flex items-center gap-1.5">
        {!legend && <Swatch color={style.color} hollow={!visible} />}
        <span className={`min-w-0 flex-1 first-letter:uppercase ${visible ? 'font-semibold' : 'text-muted-foreground'}`}>
          {noun}
          {legend && column ? `: ${column.label}` : ''}
        </span>
        {onChange && (
          <>
            <IconButton icon={SlidersHorizontal} label={`Style of ${noun}`} pressed={styling} onClick={onStyling} />
            <IconButton icon={visible ? Eye : EyeOff} label={`${visible ? 'Hide' : 'Show'} ${noun}`} pressed={visible} onClick={() => onChange({ visible: !visible })} />
          </>
        )}
      </div>
      {onChange && styling && (
        <div className="my-1.5 border-y py-2">
          <LayerSettings layer={layer} onChange={onChange} />
        </div>
      )}
      {legend?.map((item) => <Key key={item.label} item={item} layer={layer} />)}
    </li>
  );
};

/** One color and what it means. A category's filters to it. */
const Key: FC<{ item: LegendItem; layer: MapLayer }> = ({ item, layer: { view, style } }) => {
  const column = style.colorBy;
  const { value } = item;
  const content = (
    <>
      <Swatch color={item.color} />
      <span className="truncate">{item.label}</span>
    </>
  );
  if (value === undefined || !column) return <div className="flex items-center gap-1.5">{content}</div>;
  const picked = view.picked(column);
  return (
    <button
      type="button"
      aria-pressed={picked.includes(value)}
      onClick={() => view.toggle(column, value)}
      className={`flex w-full items-center gap-1.5 text-left hover:underline ${picked.length && !picked.includes(value) ? 'opacity-40' : ''}`}
    >
      {content}
    </button>
  );
};

const Swatch: FC<{ color: Rgb; hollow?: boolean }> = ({ color, hollow = false }) => (
  <span className="h-2.5 w-2.5 shrink-0 rounded-full border" style={{ borderColor: css(color), background: hollow ? 'transparent' : css(color) }} />
);

const IconButton: FC<{ icon: LucideIcon; label: string; pressed: boolean; onClick: () => void }> = ({ icon: Icon, label, pressed, onClick }) => (
  <Tooltip delayDuration={300}>
    <TooltipTrigger
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={`hover:text-foreground shrink-0 rounded p-0.5 ${pressed ? 'text-foreground' : 'text-muted-foreground/60'}`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
    </TooltipTrigger>
    <TooltipContent side="left" className="text-xs">
      {label}
    </TooltipContent>
  </Tooltip>
);
