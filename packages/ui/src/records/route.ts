/**
 * The URL hash: a page, and the stack of record dialogs open over it.
 *
 *   #/records/dwellings?open=dwelling:dwlq2Zk7W1nT0yb3Xv8rJp4m9A~listing:53815925
 *
 * The page is everything before `?`. `open` lists the dialogs bottom to top,
 * each as `type:id`, so a link to a record is a permalink and closing a
 * dialog returns to the page as it was.
 */

import { useSyncExternalStore } from 'react';

import { RECORD_TYPES, type RecordType } from './types';

export interface OpenRecord {
  type: RecordType;
  id: string;
}

export interface Route {
  /** '/records/dwellings', '/linkage', or '' for the story. */
  page: string;
  open: OpenRecord[];
}

export function parseHash(hash: string): Route {
  const body = hash.replace(/^#/, '');
  const [page = '', query = ''] = body.split('?', 2);
  const open = (new URLSearchParams(query).get('open') ?? '')
    .split('~')
    .filter(Boolean)
    .flatMap((item) => {
      const at = item.indexOf(':');
      const type = item.slice(0, at) as RecordType;
      const id = item.slice(at + 1);
      return at > 0 && id && RECORD_TYPES.includes(type) ? [{ type, id }] : [];
    });
  return { page, open };
}

export function formatHash({ page, open }: Route): string {
  const query = open.length ? `?open=${open.map((o) => `${o.type}:${encodeURIComponent(o.id)}`).join('~')}` : '';
  return `#${page}${query}`;
}

const subscribe = (onChange: () => void) => {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
};

let cachedHash: string | null = null;
let cachedRoute: Route = { page: '', open: [] };

function currentRoute(): Route {
  if (window.location.hash !== cachedHash) {
    cachedHash = window.location.hash;
    cachedRoute = parseHash(decodeURIComponent(cachedHash));
  }
  return cachedRoute;
}

export const useRoute = (): Route => useSyncExternalStore(subscribe, currentRoute);

function go(route: Route): void {
  window.location.hash = formatHash(route);
}

/** Open a record's dialog on top of the stack. */
export function openRecord(type: RecordType, id: string): void {
  const route = currentRoute();
  const top = route.open.at(-1);
  if (top?.type === type && top.id === id) return;
  go({ ...route, open: [...route.open, { type, id }] });
}

/** Close the top dialog, or every dialog above `index`. */
export function closeRecord(index?: number): void {
  const route = currentRoute();
  go({ ...route, open: route.open.slice(0, index ?? route.open.length - 1) });
}

/** Replace the top dialog: following a redirect, so back skips the old id. */
export function replaceTopRecord(type: RecordType, id: string): void {
  const route = currentRoute();
  const hash = formatHash({ ...route, open: [...route.open.slice(0, -1), { type, id }] });
  window.history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

export function goToPage(page: string): void {
  go({ page, open: currentRoute().open });
}
