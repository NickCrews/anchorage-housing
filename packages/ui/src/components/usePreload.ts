import { useEffect } from 'react';
import { keepTables } from '../lib/keptTables';
import { ensureRecords } from '../lib/siteDatabase';
import { roomStore } from '../store';

/**
 * Readies the database behind whatever page is open, so the explorer,
 * dashboards and reports have it when a reader gets there. It waits until the
 * browser is idle, so it never delays the page itself.
 */
export function usePreload(): void {
  useEffect(() => {
    const start = async () => {
      const { dataInit, db } = roomStore.getState();
      await dataInit.preload();
      if (roomStore.getState().dataInit.status !== 'ready') return;
      const connector = await db.getConnector();
      await ensureRecords(connector, roomStore.getState().estimates.assumptions);
      // After the page has drawn with them.
      setTimeout(() => void keepTables(connector).catch(() => {}), 3000);
    };
    // A failure shows on the page that needs the data.
    const run = () => void start().catch(() => {});
    if (!('requestIdleCallback' in window)) {
      const timer = setTimeout(run, 1000);
      return () => clearTimeout(timer);
    }
    const idle = window.requestIdleCallback(run, { timeout: 3000 });
    return () => window.cancelIdleCallback(idle);
  }, []);
}
