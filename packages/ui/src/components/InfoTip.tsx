import { Tooltip, TooltipContent, TooltipTrigger } from '@sqlrooms/ui';
import { Info, type LucideIcon } from 'lucide-react';
import { useState, type FC, type ReactNode } from 'react';

interface InfoTipProps {
  label: string;
  text?: string;
  /** More than a sentence or two, laid out below the label. */
  children?: ReactNode;
  /** Room for `children`. */
  wide?: boolean;
  /** A button at the end, which also closes the tip. */
  action?: { label: string; onClick: () => void };
  /** What a screen reader calls the button, when "About" and the label is not it. */
  name?: string;
  /** In place of the "i". */
  icon?: LucideIcon;
}

/** An "i" that explains the thing named beside it: on hover, on keyboard focus, or on a tap. */
export const InfoTip: FC<InfoTipProps> = ({ label, text, children, wide = false, action, name, icon: Icon = Info }) => {
  const [open, setOpen] = useState(false);
  return (
    <Tooltip open={open} onOpenChange={setOpen} delayDuration={150}>
      <TooltipTrigger
        type="button"
        aria-label={name ?? `About ${label}`}
        // Radix closes a tooltip on press; a tap is how a touch screen opens it.
        onPointerDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        className="text-muted-foreground/60 hover:text-foreground shrink-0 rounded-full"
      >
        <Icon className="h-3.5 w-3.5" aria-hidden />
      </TooltipTrigger>
      <TooltipContent
        // A press here is not one on whatever holds the tip. One on a button leads away from it.
        onClick={(e) => {
          e.stopPropagation();
          if ((e.target as Element).closest('button')) setOpen(false);
        }}
        collisionPadding={8}
        className={`bg-popover text-popover-foreground z-[70] max-h-[var(--radix-tooltip-content-available-height)] overflow-y-auto border text-left text-xs leading-relaxed font-normal whitespace-normal shadow-md ${wide ? 'w-[38rem] max-w-[calc(100vw-1rem)] p-3' : 'max-w-72'}`}
      >
        <b className="block font-semibold">{label}</b>
        {text && <p>{text}</p>}
        {children}
        {action && (
          <button
            type="button"
            onClick={action.onClick}
            className="text-primary mt-1.5 block underline"
          >
            {action.label}
          </button>
        )}
      </TooltipContent>
    </Tooltip>
  );
};
