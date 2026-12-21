import { RoomShell } from '@sqlrooms/room-shell';
import { ThemeProvider } from '@sqlrooms/ui';
import { Linkage } from './linkage/Linkage';
import { PricesPage } from './prices/PricesPage';
import { RecordDialogs } from './records/Dialogs';
import { Records } from './records/Records';
import { useRoute } from './records/route';
import { Story } from './story/Story';
import { roomStore } from './store';

/**
 * `#/linkage` is the admin linkage page, `#prices` the price model,
 * `#/records/...` the records pages; any other URL is the story.
 */
const Page = () => {
  const { page } = useRoute();
  if (page === '/linkage') return <Linkage />;
  if (page === 'prices') return <PricesPage />;
  if (page === '/records' || page.startsWith('/records/')) return <Records />;
  return <Story />;
};

export const Room = () => (
  <ThemeProvider defaultTheme="light" storageKey="sqlrooms-ui-theme">
    <RoomShell className="h-screen" roomStore={roomStore}>
      <Page />
      <RecordDialogs />
      <RoomShell.LoadingProgress />
    </RoomShell>
  </ThemeProvider>
);
