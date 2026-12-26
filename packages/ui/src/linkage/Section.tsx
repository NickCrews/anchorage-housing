import type { FC, ReactNode } from 'react';

/** A titled part of the linkage page, with what goes beside its title in `aside`. */
export const Section: FC<{ title: string; note?: ReactNode; aside?: ReactNode; children: ReactNode }> = ({ title, note, aside, children }) => (
  <section className="flex flex-col gap-2">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="text-base font-semibold">{title}</h2>
      {aside}
    </div>
    {note && <p className="text-muted-foreground max-w-4xl">{note}</p>}
    {children}
  </section>
);
