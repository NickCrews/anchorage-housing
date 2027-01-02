import { Tooltip, TooltipContent, TooltipTrigger } from '@sqlrooms/ui';
import { Info } from 'lucide-react';
import { useRef, useState, type FC, type ReactNode } from 'react';

interface InfoTipProps {
  label: string;
  /** A word in a sentence to open the tip from, in place of the "i". */
  word?: string;
  /** A figure to open the tip from, drawn as it is, across the width it is given. */
  figure?: ReactNode;
  text?: string;
  /** More than a sentence or two, laid out below the label. A function gets what closes the tip, for buttons of its own. */
  children?: ReactNode | ((close: () => void) => ReactNode);
  /** Room for `children`. */
  wide?: boolean;
  /** A button at the end, which also closes the tip. Clicking a `figure` does it too, but a tap opens the tip, where the button is. */
  action?: { label: string; onClick: () => void };
}

/** A button in a tip, which also closes it. */
export const TipButton: FC<{ action: InfoTipProps['action']; close: () => void }> = ({ action, close }) =>
  action ? (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        close();
        action.onClick();
      }}
      className="text-primary mt-1 block underline"
    >
      {action.label}
    </button>
  ) : null;

/** An "i" that explains the thing named beside it, or a word or figure that explains itself: on hover, on keyboard focus, or on a tap. */
export const InfoTip: FC<InfoTipProps> = ({ label, word, figure, text, children, wide = false, action }) => {
  const [open, setOpen] = useState(false);
  const touched = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const buttons = () => [...(content.current?.querySelectorAll('button') ?? [])];
  return (
    <Tooltip open={open} onOpenChange={setOpen} delayDuration={150}>
      <TooltipTrigger
        ref={trigger}
        type="button"
        aria-label={word || figure ? undefined : `About ${label}`}
        // Radix closes a tooltip on press; a tap is how a touch screen opens it.
        onPointerDown={(e) => {
          e.preventDefault();
          touched.current = e.pointerType === 'touch';
        }}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const acts = figure !== undefined && action !== undefined && !touched.current;
          touched.current = false;
          setOpen(!acts);
          if (acts) action.onClick();
          // From the keyboard, which has no other way into the tip.
          else if (e.detail === 0) requestAnimationFrame(() => buttons()[0]?.focus({ preventScroll: true }));
        }}
        // Radix closes the tip when its trigger loses focus.
        onBlur={(e) => content.current?.contains(e.relatedTarget) && e.preventDefault()}
        className={figure ? 'hover:bg-foreground/5 -mx-1 block w-[calc(100%+0.5rem)] rounded px-1 text-left ' + (action ? 'cursor-pointer' : 'cursor-help') : word ? 'cursor-help text-left underline decoration-dotted underline-offset-2' : 'text-muted-foreground/60 hover:text-foreground shrink-0 rounded-full'}
      >
        {figure ?? word ?? <Info className="h-3.5 w-3.5" aria-hidden />}
      </TooltipTrigger>
      <TooltipContent
        ref={content}
        onEscapeKeyDown={() => content.current?.contains(document.activeElement) && trigger.current?.focus()}
        onKeyDown={(e) => {
          if (e.key !== 'Tab') return;
          e.preventDefault();
          const all = buttons();
          const next = all[all.indexOf(e.target as HTMLButtonElement) + (e.shiftKey ? -1 : 1)];
          (next ?? trigger.current)?.focus();
        }}
        collisionPadding={8}
        className={`bg-popover text-popover-foreground z-[70] max-h-[var(--radix-tooltip-content-available-height)] overflow-y-auto border text-left text-xs leading-relaxed font-normal whitespace-normal shadow-md ${wide ? 'w-[38rem] max-w-[calc(100vw-1rem)] p-3' : 'max-w-72'}`}
      >
        <b className="font-semibold">{label}</b>
        {text && <p>{text}</p>}
        {typeof children === 'function' ? children(() => setOpen(false)) : children}
        <TipButton action={action} close={() => setOpen(false)} />
      </TooltipContent>
    </Tooltip>
  );
};
