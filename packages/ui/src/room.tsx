import { RoomShell } from '@sqlrooms/room-shell';
import { ThemeProvider } from '@sqlrooms/ui';
import { useSyncExternalStore } from 'react';
import { Linkage } from './linkage/Linkage';
import { Story } from './story/Story';
import { roomStore } from './store';

const subscribeHash = (onChange: () => void) => {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
};

/** `#/linkage` opens the admin linkage page; any other URL is the story. */
const useAdminPage = () => useSyncExternalStore(subscribeHash, () => window.location.hash === '#/linkage');

export const Room = () => (
  <ThemeProvider defaultTheme="light" storageKey="sqlrooms-ui-theme">
    <RoomShell className="h-screen" roomStore={roomStore}>
      {useAdminPage() ? <Linkage /> : <Story />}
      <RoomShell.LoadingProgress />
    </RoomShell>
  </ThemeProvider>
);
