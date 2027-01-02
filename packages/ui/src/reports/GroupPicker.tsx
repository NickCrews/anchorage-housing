import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Popover, PopoverContent, PopoverTrigger } from '@sqlrooms/ui';
import { ChevronDown, Plus, X } from 'lucide-react';
import { useState, type FC, type ReactNode } from 'react';

import { SERIES_COLORS } from './colors';

interface Option {
  value: string;
  label: string;
}

/** One thing to choose about a group, such as its area. */
export interface Choice {
  name: string;
  value: string;
  /** Under headings. Those under an empty one come without it. */
  options: { heading: string; options: Option[] }[];
  onChange: (value: string) => void;
}

export interface PickedGroup {
  label: string;
  choices: Choice[];
  /** Missing for a group that has to stay, such as the only one. */
  onRemove?: () => void;
}

const buttonClass = 'hover:bg-muted flex h-7 shrink-0 items-center gap-1 rounded-full border px-2.5 font-medium';

/**
 * Picks the groups a whole report shows, from one to as many as a chart has colors for.
 * Each is a chip in the color it has in the charts, which opens its choices.
 */
export const GroupPicker: FC<{
  groups: PickedGroup[];
  onAdd: () => void;
  presets: { name: string; onPick: () => void }[];
  /** More at the end of the row, such as an "i" or links. */
  children?: ReactNode;
}> = ({ groups, onAdd, presets, children }) => {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div role="group" aria-label="Groups to compare" className="flex flex-wrap items-center gap-1.5 pb-2 text-xs sm:text-sm">
      {groups.map((group, i) => (
        <span key={i} className="flex h-7 max-w-full min-w-0 items-center rounded-full border" style={{ borderColor: SERIES_COLORS[i], background: `color-mix(in srgb, ${SERIES_COLORS[i]} 8%, transparent)` }}>
          <Popover open={open === i} onOpenChange={(isOpen) => setOpen(isOpen ? i : null)}>
            <PopoverTrigger className={`hover:bg-foreground/5 flex h-full min-w-0 items-center gap-1.5 rounded-full pl-2.5 font-medium ${group.onRemove ? 'pr-1' : 'pr-2.5'}`} title="Change this group">
              <span className="size-2.5 shrink-0 rounded-sm" style={{ background: SERIES_COLORS[i] }} aria-hidden />
              <span className="truncate">{group.label}</span>
              <ChevronDown className="size-3.5 shrink-0 opacity-60" aria-hidden />
            </PopoverTrigger>
            <PopoverContent align="start" collisionPadding={8} className="w-72 max-w-[calc(100vw-1rem)] space-y-3 p-3 text-sm">
              {group.choices.map((choice) => (
                <label key={choice.name} className="block space-y-1">
                  <span className="text-muted-foreground text-xs">{choice.name}</span>
                  <select className="bg-background h-8 w-full rounded-md border px-2" value={choice.value} onChange={(e) => choice.onChange(e.target.value)}>
                    {choice.options.map(({ heading, options }) => {
                      const items = options.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ));
                      return heading ? (
                        <optgroup key={heading} label={heading}>
                          {items}
                        </optgroup>
                      ) : (
                        items
                      );
                    })}
                  </select>
                </label>
              ))}
            </PopoverContent>
          </Popover>
          {group.onRemove && (
            <button
              type="button"
              aria-label={`Remove ${group.label}`}
              title="Remove this group"
              onClick={() => {
                setOpen(null);
                group.onRemove!();
              }}
              className="text-muted-foreground hover:text-foreground flex h-full shrink-0 items-center rounded-full pr-2 pl-1"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          )}
        </span>
      ))}
      {groups.length < SERIES_COLORS.length && (
        <button
          type="button"
          className={buttonClass}
          onClick={() => {
            onAdd();
            setOpen(groups.length);
          }}
        >
          <Plus className="size-3.5" aria-hidden /> Add group
        </button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger className={buttonClass}>
          Presets <ChevronDown className="size-3.5 opacity-60" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {presets.map(({ name, onPick }) => (
            <DropdownMenuItem key={name} onSelect={onPick}>
              {name}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {children}
    </div>
  );
};
