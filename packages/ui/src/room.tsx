import { RoomShell } from '@sqlrooms/room-shell';
import { ThemeProvider } from '@sqlrooms/ui';
import type { FC, ReactNode } from 'react';
import { usePreload } from './components/usePreload';
import { RecordDialogs } from './records/Dialogs';
import { roomStore } from './store';

/** The database and the record dialogs, around whichever page is open. */
export const Room: FC<{ children: ReactNode }> = ({ children }) => {
  usePreload();
  return (
    <ThemeProvider defaultTheme="light" storageKey="sqlrooms-ui-theme">
      <RoomShell className="h-screen" roomStore={roomStore}>
        {children}
        <RecordDialogs />
      </RoomShell>
    </ThemeProvider>
  );
};
