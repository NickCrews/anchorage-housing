import { useEffect } from 'react';
import { roomStore } from '../store';

/** Whether the reader's connection makes an unasked download unwelcome. Not every browser says. */
const metered = () => {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; type?: string } }).connection;
  return connection?.saveData === true || connection?.type === 'cellular';
};

/**
 * Starts DuckDB behind whatever page is open, so the explorer and reports have
 * only their tables to load when a reader gets there. It waits until the
 * browser is idle, so it never delays the page itself.
 */
export function usePreload(): void {
  useEffect(() => {
    if (metered()) return;
    // A failure shows on the page that needs the data.
    const start = () => void roomStore.getState().dataInit.load().catch(() => {});
    if (!('requestIdleCallback' in window)) {
      const timer = setTimeout(start, 1000);
      return () => clearTimeout(timer);
    }
    const idle = window.requestIdleCallback(start, { timeout: 3000 });
    return () => window.cancelIdleCallback(idle);
  }, []);
}
