import { isWasmDuckDbConnector } from '@sqlrooms/duckdb';
import { useEffect, useMemo, useState, type FC, type ReactNode } from 'react';
import { Loading, useDatabase } from '../../components/Loading';
import { useRoomStore } from '../../store';
import { useView } from '../../workspace/view';
import { useStory } from '../context';
import { useChapterNear } from '../near';
import { useXfMaybe, XfContext, type XfContextValue } from './context';
import { buildXfTableSql, xfTableName } from '../../queries/story/table';
import { xfSource } from './table';

/**
 * Builds a chapter's cross-filter table for `month` and provides one view of
 * it to everything in the chapter: the chart in the narrative column, and
 * the map and grid in the panel. The filters stay when the month or an
 * assumption changes. Children render before the table is ready; parts that need it
 * wait inside `XfReady`.
 */
export const XfProvider: FC<{ chapterId: string; month: string; children: ReactNode }> = ({ chapterId, month, children }) => {
  const dataReady = useDatabase() === 'ready';
  const getConnector = useRoomStore((s) => s.db.getConnector);
  const near = useChapterNear();
  const { model } = useStory();
  const version = useRoomStore((s) => s.estimates.version);
  const table = xfTableName(chapterId, version, month);
  const source = useMemo(() => xfSource(table), [table]);
  const view = useView(source);

  const [built, setBuilt] = useState<string | null>(null);
  const [buildError, setBuildError] = useState<Error | null>(null);
  useEffect(() => {
    if (!dataReady || !month || !near || built === table) return;
    let cancelled = false;
    (async () => {
      try {
        const connector = await getConnector();
        if (!isWasmDuckDbConnector(connector)) throw new Error('Expected the WASM DuckDB connector.');
        await connector.execute(buildXfTableSql(table, month, model)).result;
        if (!cancelled) setBuilt(table);
      } catch (err) {
        if (!cancelled) setBuildError(err instanceof Error ? err : new Error(String(err)));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [dataReady, month, model, built, near, table, getConnector]);

  const ready = built === table;
  const value = useMemo<XfContextValue | null>(() => (ready ? { table, view, predicate: view.predicate } : null), [ready, table, view]);

  if (buildError) {
    return <pre className="text-destructive p-4 text-xs whitespace-pre-wrap">{buildError.message}</pre>;
  }
  return <XfContext.Provider value={value}>{children}</XfContext.Provider>;
};

/** Renders children once the chapter's table is built, the loading state before. */
export const XfReady: FC<{ children: ReactNode }> = ({ children }) =>
  useXfMaybe() ? <>{children}</> : <Loading message="Preparing this section" />;

/** "N filters · clear", shown while the chapter has filters. */
export const XfFilterChip: FC = () => {
  const view = useXfMaybe()?.view;
  const filters = view ? Object.keys(view.filters).length + (view.search ? 1 : 0) + (view.followMap ? 1 : 0) : 0;
  if (!view || filters === 0) return null;
  return (
    <button type="button" onClick={view.clear} className="hover:bg-muted rounded-full border px-2.5 py-0.5 text-xs whitespace-nowrap">
      {filters} filter{filters > 1 ? 's' : ''} · clear
    </button>
  );
};
