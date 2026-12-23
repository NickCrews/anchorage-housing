import { RoomShell } from '@sqlrooms/room-shell';
import { ThemeProvider } from '@sqlrooms/ui';
import type { FC, ReactNode } from 'react';
import { usePreload } from './components/usePreload';
import { EstimatesDialog } from './estimates/EstimatesDialog';
import { RecordDialogs } from './records/Dialogs';
import { roomStore } from './store';

/** The database, the record dialogs and the estimates dialog, around whichever page is open. */
export const Room: FC<{ children: ReactNode }> = ({ children }) => {
  usePreload();
  return (
    <ThemeProvider defaultTheme="light" storageKey="sqlrooms-ui-theme">
      <RoomShell className="h-screen" roomStore={roomStore}>
        {children}
        <RecordDialogs />
        <EstimatesDialog />
      </RoomShell>
    </ThemeProvider>
  );
};
