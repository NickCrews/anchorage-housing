import type { FC, ReactNode } from 'react';

/** A numbered section of a page that explains a method. */
export const Part: FC<{ n: number; title: string; children: ReactNode }> = ({ n, title, children }) => (
  <section className="mt-14">
    <h2 className="flex items-baseline gap-3 text-xl font-semibold tracking-tight">
      <span className="text-muted-foreground text-base font-normal tabular-nums">{n}</span>
      {title}
    </h2>
    <div className="text-muted-foreground mt-3 space-y-4 leading-relaxed">{children}</div>
  </section>
);
/** An interactive figure or chart between a section's paragraphs. */
export const Figure: FC<{ children: ReactNode }> = ({ children }) => <div className="text-foreground py-2">{children}</div>;
export const B: FC<{ children: ReactNode }> = ({ children }) => <strong className="text-foreground font-medium">{children}</strong>;
