import { useCallback, useMemo, useState } from 'react';
import { dropLinked, type LinkedFrom, type OpenRecord } from '../records/route';
import type { Needs, Row } from '../records/sql';
import type { Column, RecordType } from '../records/types';
import { predicateSql, toggled, type Bounds, type Except, type Filter, type Filters } from '../queries/filters';

/** A table a workspace shows: where its rows are and what its columns mean. */
export interface Source {
  /** A table's name, or a parenthesized query with an alias. */
  table: string;
  needs: Needs;
  /** What its rows are, plural: 'listings'. */
  noun: string;
  /** The record type a row opens; none leaves rows unclickable. */
  type?: RecordType;
  /** The record a row opens, where rows of one table open records of several types. */
  opens?: (row: Row) => OpenRecord;
  idKey: string;
  labelKey: string;
  columns: Column[];
  /** Whether it has `lng` and `lat` columns, so it can be a map layer. */
  mapped: boolean;
  /** The columns on a row's card on the map, for a source without a record type; one with a type shows that type's card. */
  card?: { tags: readonly string[]; stats: readonly string[] };
  defaultSort: Sort;
}

export interface Sort {
  key: string;
  desc: boolean;
}

/**
 * A reader's view of a source: its filters, search and sort. The map, grid
 * and charts showing the source share one view, so narrowing in any of them
 * narrows them all.
 */
export interface View {
  source: Source;
  filters: Filters;
  setFilter: (key: string, filter: Filter | null) => void;
  /** Adds `value` to a column's filter, or takes it out. */
  toggle: (key: string, value: string | null) => void;
  /** The values a column's filter keeps, empty when it has none. */
  picked: (key: string) => (string | null)[];
  search: string;
  setSearch: (text: string) => void;
  sort: Sort;
  setSort: (sort: Sort) => void;
  /** Whether only rows on the visible part of the map are kept. */
  followMap: boolean;
  setFollowMap: (follow: boolean) => void;
  setMapBounds: (bounds: Bounds) => void;
  /** The record whose linked records are the only rows kept, if any. */
  linked: LinkedFrom | null;
  /** Keeps only the records `linked` names, dropping every other filter; null shows the rest again. */
  setLinked: (linked: LinkedFrom | null) => void;
  clear: () => void;
  /** SQL for the rows kept, `true` when nothing narrows them. */
  predicate: string;
  predicateWithout: (except: Except) => string;
}

const without = (filters: Filters, key: string): Filters => Object.fromEntries(Object.entries(filters).filter(([k]) => k !== key));

export function useView(source: Source, initial: { filters?: Filters; sort?: Sort } = {}): View {
  const [filters, setFilters] = useState<Filters>(initial.filters ?? {});
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<Sort>(initial.sort ?? source.defaultSort);
  const [followMap, setFollowMap] = useState(false);
  const [mapBounds, setMapBounds] = useState<Bounds | null>(null);
  const [linked, setLinkedState] = useState<LinkedFrom | null>(null);

  const setFilter = useCallback(
    (key: string, filter: Filter | null) =>
      setFilters((current) => {
        const rest = without(current, key);
        return filter ? { ...rest, [key]: filter } : rest;
      }),
    [],
  );
  const toggle = useCallback(
    (key: string, value: string | null) =>
      setFilters((current) => {
        const next = toggled(current[key], value);
        const rest = without(current, key);
        return next ? { ...rest, [key]: next } : rest;
      }),
    [],
  );
  const setLinked = useCallback((next: LinkedFrom | null) => {
    setLinkedState(next);
    if (next === null) return dropLinked();
    setFilters({});
    setSearch('');
    setFollowMap(false);
  }, []);
  const clear = useCallback(() => {
    setFilters({});
    setSearch('');
    setFollowMap(false);
    setLinked(null);
  }, [setLinked]);

  return useMemo<View>(() => {
    const narrowing = { filters, search, bounds: followMap ? mapBounds : null, linked };
    return {
      source,
      filters,
      setFilter,
      toggle,
      picked: (key) => {
        const filter = filters[key];
        return filter?.op === 'in' ? filter.values : [];
      },
      search,
      setSearch,
      sort,
      setSort,
      followMap,
      setFollowMap,
      setMapBounds,
      linked,
      setLinked,
      clear,
      predicate: predicateSql(source, narrowing),
      predicateWithout: (except) => predicateSql(source, narrowing, except),
    };
  }, [source, filters, setFilter, toggle, search, sort, followMap, mapBounds, linked, setLinked, clear]);
}

const ignore = () => {};

/** A view of the rows `where` keeps that a reader can't change, for a record's own map. */
export const fixedView = (source: Source, where: string): View => ({
  source,
  filters: {},
  setFilter: ignore,
  toggle: ignore,
  picked: () => [],
  search: '',
  setSearch: ignore,
  sort: source.defaultSort,
  setSort: ignore,
  followMap: false,
  setFollowMap: ignore,
  setMapBounds: ignore,
  linked: null,
  setLinked: ignore,
  clear: ignore,
  predicate: where,
  predicateWithout: () => where,
});

export const columnOf = (source: Source, key: string): Column | undefined => source.columns.find((c) => c.key === key);
