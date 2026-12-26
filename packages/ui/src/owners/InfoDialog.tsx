import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@sqlrooms/ui';
import { Info } from 'lucide-react';
import { useState, type FC, type ReactNode } from 'react';

/** Starts a dialog's focus on the dialog, not on its first control, which may be a word whose tip would open. */
export const focusDialog = (e: Event) => {
  e.preventDefault();
  (e.currentTarget as HTMLElement).focus();
};

/** An "i" beside a section's title or a control that opens a longer explanation of it. */
export const InfoDialog: FC<{ title: string; className?: string; children: ReactNode }> = ({ title, className = '', children }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label={`About “${title}”`}
        title={title}
        onClick={() => setOpen(true)}
        className={`text-muted-foreground hover:text-foreground hover:bg-muted inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${className}`}
      >
        <Info className="h-4 w-4" aria-hidden />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent onOpenAutoFocus={focusDialog} className="outline-none max-h-[calc(100dvh-3rem)] w-[min(34rem,calc(100vw-1.5rem))] max-w-none overflow-y-auto rounded-lg p-5">
          <DialogTitle className="pr-8">{title}</DialogTitle>
          <DialogDescription className="sr-only">How this is counted.</DialogDescription>
          <div className="space-y-3 text-sm leading-relaxed">{children}</div>
        </DialogContent>
      </Dialog>
    </>
  );
};
