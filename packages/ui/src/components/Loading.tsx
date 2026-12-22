import { Spinner } from '@sqlrooms/ui';
import { useEffect, type FC } from 'react';
import { useRoomStore } from '../store';

/** The database's loading status. A component calling it starts the load. */
export function useDatabase() {
  const status = useRoomStore((s) => s.dataInit.status);
  const load = useRoomStore((s) => s.dataInit.load);
  useEffect(() => {
    // The error is kept in the store, where `Loading` shows it.
    load().catch(() => {});
  }, [load]);
  return status;
}

/**
 * What a map, table or chart shows in its own space until its data is
 * there: how far the database has loaded, then `message` while its own query
 * runs, or why loading failed. `compact` is for small spaces beside a
 * component that already shows the details.
 */
export const Loading: FC<{ message?: string; compact?: boolean }> = ({ message, compact }) => {
  const status = useDatabase();
  const loading = useRoomStore((s) => s.dataInit.message);
  const progress = useRoomStore((s) => s.dataInit.progress);
  const error = useRoomStore((s) => s.dataInit.error);

  if (status === 'error') {
    return (
      <div className="flex h-full flex-col gap-1 overflow-auto p-4 text-xs">
        <p className="text-destructive font-medium">Could not load the data.</p>
        {!compact && <pre className="text-muted-foreground whitespace-pre-wrap">{error}</pre>}
      </div>
    );
  }
  return (
    <div role="status" className="text-muted-foreground flex h-full min-h-12 flex-col items-center justify-center gap-2 p-4 text-xs">
      <Spinner className="h-5 w-5" />
      {!compact && <p>{status === 'ready' ? (message ?? 'Loading') : loading}…</p>}
      {!compact && progress !== null && (
        <div className="bg-muted h-1.5 w-48 overflow-hidden rounded-full">
          <div className="bg-primary h-full" style={{ width: `${progress * 100}%` }} />
        </div>
      )}
    </div>
  );
};
