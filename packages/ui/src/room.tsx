import { RoomShell } from '@sqlrooms/room-shell';
import { ThemeProvider } from '@sqlrooms/ui';
import { useSyncExternalStore } from 'react';
import { Linkage } from './linkage/Linkage';
import { PricesPage } from './prices/PricesPage';
import { Story } from './story/Story';
import { roomStore } from './store';

const subscribeHash = (onChange: () => void) => {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
};

/**
 * `#/linkage` opens the admin linkage page, `#prices` the price model; any
 * other URL is the story.
 */
const usePage = () =>
  useSyncExternalStore(subscribeHash, () =>
    window.location.hash === '#/linkage' ? 'linkage' : window.location.hash === '#prices' ? 'prices' : 'story',
  );

const PAGES = { linkage: Linkage, prices: PricesPage, story: Story } as const;

export const Room = () => {
  const Page = PAGES[usePage()];
  return (
    <ThemeProvider defaultTheme="light" storageKey="sqlrooms-ui-theme">
      <RoomShell className="h-screen" roomStore={roomStore}>
        <Page />
        <RoomShell.LoadingProgress />
      </RoomShell>
    </ThemeProvider>
  );
};
