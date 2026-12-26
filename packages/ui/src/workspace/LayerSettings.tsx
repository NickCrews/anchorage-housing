import type { FC, ReactNode } from 'react';
import { isCategory, isNumeric } from '../queries/filters';
import { isMarked, shapesOf, type LayerShape, type LayerState, type LayerStyle, type MapLayer } from './layerStyle';
import type { Rgb } from './palette';

const toHex = (c: Rgb) => `#${c.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
const fromHex = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

const SELECT = 'border-input bg-background h-7 w-full rounded border px-1';

/** The controls for how a layer is drawn. Changing one shows the layer. */
export const LayerSettings: FC<{ layer: MapLayer; onChange: (patch: Partial<LayerState>) => void }> = ({ layer, onChange }) => {
  const { view, style } = layer;
  const restyle = (patch: Partial<LayerStyle>) => onChange({ visible: true, style: { ...style, ...patch } });
  const colorable = view.source.columns.filter((c) => (isCategory(c) && c.kind !== 'tags') || isNumeric(c));
  return (
    <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2">
      <Setting label="Show as">
        <select value={style.shape} onChange={(e) => restyle({ shape: e.target.value as LayerShape })} className={SELECT}>
          {shapesOf(view.source).map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </Setting>
      {isMarked(style.shape) && (
        <Setting label="Color by">
          <select value={style.colorBy ?? ''} onChange={(e) => restyle({ colorBy: e.target.value || null })} className={SELECT}>
            <option value="">One color</option>
            {colorable.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </Setting>
      )}
      {style.shape !== 'heat' && (style.colorBy === null || style.shape === 'councils') && (
        <Setting label="Color">
          <input type="color" value={toHex(style.color)} onChange={(e) => restyle({ color: fromHex(e.target.value) })} className="h-6 w-10" />
        </Setting>
      )}
      {(style.shape === 'points' || style.shape === 'heat') && (
        <Setting label="Size">
          <input type="range" min={1} max={12} step={0.5} value={style.size} onChange={(e) => restyle({ size: Number(e.target.value) })} className="w-full" />
        </Setting>
      )}
      <Setting label="Opacity">
        <input type="range" min={0.1} max={1} step={0.05} value={style.opacity} onChange={(e) => restyle({ opacity: Number(e.target.value) })} className="w-full" />
      </Setting>
      <label className="col-span-2 flex cursor-pointer items-center gap-2">
        <input type="checkbox" checked={layer.backdrop ?? false} onChange={(e) => onChange({ backdrop: e.target.checked })} />
        Show filtered-out {view.source.noun} in grey
      </label>
    </div>
  );
};

const Setting: FC<{ label: string; children: ReactNode }> = ({ label, children }) => (
  <label className="contents">
    <span className="text-muted-foreground">{label}</span>
    {children}
  </label>
);
