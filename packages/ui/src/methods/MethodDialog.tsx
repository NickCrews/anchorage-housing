import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@sqlrooms/ui';
import { Link } from '@tanstack/react-router';
import type { FC } from 'react';

import { CoverageMethod } from '../coverage/CoverageMethod';
import { BookingMethod } from '../estimates/BookingMethod';
import { focusDialog } from '../components/InfoDialog';
import { OwnersMethod } from '../owners/Method';
import { PricesMethod } from '../prices/PricesMethod';
import { AdsMethod } from '../reports/rent/AdsMethod';
import { SiteHeader } from '../site/SiteHeader';
import { useRoomStore } from '../store';
import { METHODS, type Method } from './methods';

const CONTENT: Record<Method, FC> = { booking: BookingMethod, owners: OwnersMethod, ads: AdsMethod, prices: PricesMethod, coverage: CoverageMethod };

/** The method a reader opened, over whichever page they are on. */
export const MethodDialog: FC = () => {
  const shown = useRoomStore((s) => s.methods.shown);
  const close = useRoomStore((s) => s.methods.close);
  if (!shown) return null;
  const { page, title } = METHODS[shown];
  const Content = CONTENT[shown];
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent onOpenAutoFocus={focusDialog} className="flex h-[calc(100dvh-2rem)] w-[min(56rem,calc(100vw-1rem))] max-w-none flex-col gap-0 rounded-lg p-0 outline-none">
        <header className="border-b px-5 py-3.5 pr-12">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="mt-1">
            Close this to go back to where you were, or{' '}
            <a href={page} target="_blank" rel="noreferrer" className="text-foreground underline">
              open it as a page
            </a>
            .
          </DialogDescription>
        </header>
        {/* The key starts a method opened from another at its top. */}
        <div key={shown} className="min-h-0 flex-1 overflow-y-auto">
          <div className="px-4 py-6 sm:px-8">
            <Content />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

/** The same method as a page. */
export const MethodPage: FC<{ method: Method }> = ({ method }) => {
  const Content = CONTENT[method];
  return (
    <main className="bg-background h-full w-full overflow-y-auto">
      <SiteHeader />
      <div className="mx-auto max-w-6xl px-4 py-14">
        <div className="mx-auto mb-5 max-w-3xl">
          <Link to="/about" className="text-muted-foreground hover:text-foreground text-sm">
            About
          </Link>
          <h1 className="mt-1 text-4xl font-semibold tracking-tight text-balance">{METHODS[method].title}</h1>
        </div>
        <Content />
      </div>
    </main>
  );
};
