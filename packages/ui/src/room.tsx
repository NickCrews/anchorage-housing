import { RoomShell } from '@sqlrooms/room-shell';
import { ThemeProvider } from '@sqlrooms/ui';
import { useEffect, useState } from 'react';
import { PricesPage } from './prices/PricesPage';
import { Story } from './story/Story';
import { roomStore } from './store';

/** `#prices` shows the price model; anything else, the story. */
function usePage(): 'story' | 'prices' {
  const read = (): 'story' | 'prices' => (window.location.hash === '#prices' ? 'prices' : 'story');
  const [page, setPage] = useState(read);
  useEffect(() => {
    const onHash = () => setPage(read());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return page;
}

export const Room = () => {
  const page = usePage();
  return (
  <ThemeProvider defaultTheme="light" storageKey="sqlrooms-ui-theme">
    <RoomShell className="h-screen" roomStore={roomStore}>
      {page === 'prices' ? <PricesPage /> : <Story />}
      <RoomShell.LoadingProgress />
    </RoomShell>
  </ThemeProvider>
  );
};
