/**
 * What the URL says: a page, and the stack of record dialogs open over it.
 *
 *   /explore/dwellings?open=dwelling:dwlq2Zk7W1nT0yb3Xv8rJp4m9A~listing:53815925
 *
 * `open` lists the dialogs bottom to top, each as `type:id`, so a link to a
 * record is a permalink and closing a dialog returns to the page as it was.
 *
 *   /explore/listings?from=host:21511476&via=listing_ids
 *
 * On an explorer page, `from` and `via` narrow the table to the records one
 * field of one record links to: here, that host's listings.
 *
 * `router.tsx` maps pages to components. It and the functions here share one
 * `history`, so code outside React, such as a map's click handler, can navigate.
 */

import { createBrowserHistory, useLocation } from '@tanstack/react-router';
import { useMemo } from 'react';

import { currentPath } from '../reports/paths';
import { RECORD_TYPES, type RecordType } from './types';

export interface OpenRecord {
  type: RecordType;
  id: string;
}

/** The records linked from one field, `via`, of one record. */
export interface LinkedFrom extends OpenRecord {
  via: string;
}

export interface Route {
  /** The path: '/explore/dwellings', or '/' for the homepage. */
  page: string;
  open: OpenRecord[];
  from: LinkedFrom | null;
}

/** The search params every page takes. */
export interface Search {
  open?: string;
  from?: string;
  via?: string;
}

/** Keeps the params that are the site's own. */
export function validateSearch(search: Record<string, unknown>): Search {
  const text = (key: keyof Search) => (typeof search[key] === 'string' && search[key] ? { [key]: search[key] } : {});
  return { ...text('open'), ...text('from'), ...text('via') };
}

export const parseSearch = (text: string): Record<string, string> => Object.fromEntries(new URLSearchParams(text));

/** Leaves `:` as it is, which a query may hold, so links to records stay readable. */
export function stringifySearch(search: object): string {
  const params = Object.entries(search).flatMap(([key, value]) =>
    value === undefined || value === '' ? [] : [`${key}=${encodeURIComponent(String(value)).replaceAll('%3A', ':')}`],
  );
  return params.length ? `?${params.join('&')}` : '';
}

/**
 * Links published while the site kept its pages after a `#`, such as
 * `/#/explore/hosts?open=host:123` and `/#q3`, open the page they name.
 */
function followHashLink(): void {
  const { pathname, hash } = window.location;
  if (pathname !== '/' || hash.length < 2) return;
  let old = hash.slice(1);
  try {
    old = decodeURIComponent(old);
  } catch {
    // A stray `%`: read it as it is.
  }
  const [page = '', query = ''] = old.split('?', 2);
  const path = currentPath(page);
  if (path === null) return;
  const [to, section] = path.split('#');
  window.history.replaceState(null, '', `${to}${stringifySearch(validateSearch(parseSearch(query)))}${section ? `#${section}` : ''}`);
}

followHashLink();
export const history = createBrowserHistory();
// Pasting such a link into an open tab changes only the hash.
window.addEventListener('hashchange', () => {
  const before = window.location.href;
  followHashLink();
  if (window.location.href !== before) history.replace(window.location.pathname + window.location.search + window.location.hash);
});

function parseRecord(item: string): OpenRecord | null {
  const at = item.indexOf(':');
  const type = item.slice(0, at) as RecordType;
  const id = item.slice(at + 1);
  return at > 0 && id && RECORD_TYPES.includes(type) ? { type, id } : null;
}

function routeOf(pathname: string, { open, from, via }: Search): Route {
  const source = parseRecord(from ?? '');
  return {
    page: pathname.replace(/(.)\/+$/, '$1'),
    open: (open ?? '').split('~').flatMap((item) => parseRecord(item) ?? []),
    from: source && via ? { ...source, via } : null,
  };
}

const formatRecord = (r: OpenRecord) => `${r.type}:${r.id}`;

export const searchOf = ({ open, from }: Pick<Route, 'open' | 'from'>): Search => ({
  ...(from ? { from: formatRecord(from), via: from.via } : {}),
  ...(open.length ? { open: open.map(formatRecord).join('~') } : {}),
});

export const hrefOf = (route: Route): string => `${route.page}${stringifySearch(searchOf(route))}`;

export function useRoute(): Route {
  const { pathname, searchStr } = useLocation();
  return useMemo(() => routeOf(pathname, validateSearch(parseSearch(searchStr))), [pathname, searchStr]);
}

const currentRoute = (): Route => routeOf(history.location.pathname, validateSearch(parseSearch(history.location.search)));

/** The same page with other params. A report's section stays in the hash. */
const push = (route: Route) => history.push(hrefOf(route) + history.location.hash);
const replace = (route: Route) => history.replace(hrefOf(route) + history.location.hash);

/** Open a record's dialog on top of the stack. */
export function openRecord(type: RecordType, id: string): void {
  const route = currentRoute();
  const top = route.open.at(-1);
  if (top?.type === type && top.id === id) return;
  push({ ...route, open: [...route.open, { type, id }] });
}

/** Close the top dialog, or every dialog above `index`. */
export function closeRecord(index?: number): void {
  const route = currentRoute();
  push({ ...route, open: route.open.slice(0, index ?? route.open.length - 1) });
}

/** Replace the top dialog: following a redirect, so back skips the old id. */
export function replaceTopRecord(type: RecordType, id: string): void {
  const route = currentRoute();
  replace({ ...route, open: [...route.open.slice(0, -1), { type, id }] });
}

/** Takes `from` and `via` out of the URL, for a reader who stops narrowing the table by them. */
export function dropLinked(): void {
  const route = currentRoute();
  if (route.from) replace({ ...route, from: null });
}
