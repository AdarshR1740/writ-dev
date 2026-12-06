import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "./supabase";
import { fetchRows, type FetchRange, MAX_ROWS, mergeRows, PAGE_SIZE } from "./paging";

/**
 * Like useLoad, for a long list: the first PAGE_SIZE rows, then `loadMore` for the next page. `reload` fetches again the same
 * number of rows that are on screen, so the list does not jump back to the top after an edit.
 * `fetchRange(from, to)` must return rows `from` to `to`, both included, in a fixed order (for example `.range(from, to)`).
 */
export function usePaged<T extends { id: string }>(fetchRange: FetchRange<T>, deps: unknown[]) {
  const [rows, setRows] = useState<T[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [capped, setCapped] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const rowsRef = useRef<T[]>([]);
  const busyRef = useRef(false);
  const fetchRef = useRef(fetchRange);
  fetchRef.current = fetchRange;

  const show = (next: T[], more: boolean) => { rowsRef.current = next; setRows(next); setHasMore(more); setError(null); };

  const first = useCallback(async (count: number) => {
    const id = ++seq.current;
    setLoading(true);
    try {
      const r = await fetchRows(fetchRef.current, 0, count);
      if (id === seq.current) { show(r.rows, r.more); setCapped(false); }
    } catch (err) {
      if (id === seq.current) setError(errorMessage(err));
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, deps);

  useEffect(() => { rowsRef.current = []; void first(PAGE_SIZE); }, [first]);

  /** Loads up to `count` more rows; answers with every row on screen afterwards (the export needs them all). */
  const more = useCallback(async (count: number): Promise<T[]> => {
    if (busyRef.current || count <= 0) return rowsRef.current;
    busyRef.current = true;
    setBusy(true);
    const id = seq.current;
    try {
      const r = await fetchRows(fetchRef.current, rowsRef.current.length, count);
      if (id === seq.current) { show(mergeRows(rowsRef.current, r.rows), r.more); setCapped(r.more && count > PAGE_SIZE); }
    } catch (err) {
      if (id === seq.current) setError(errorMessage(err));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
    return rowsRef.current;
  }, []);

  return {
    data: rows,
    error,
    loading,
    busy,
    hasMore,
    /** True when every row was asked for and the list still has more: it is cut off at MAX_ROWS. */
    capped,
    loadMore: () => more(PAGE_SIZE),
    loadAll: () => more(MAX_ROWS - rowsRef.current.length),
    reload: () => first(Math.max(PAGE_SIZE, rowsRef.current.length)),
  };
}

/** While `needAll` is true (a search or filter is on), loads the rest of the list, so the results cover every row. */
export function useLoadAllWhile(p: { hasMore: boolean; busy: boolean; capped: boolean; error: string | null; loadAll: () => Promise<unknown> }, needAll: boolean) {
  useEffect(() => {
    if (needAll && p.hasMore && !p.busy && !p.capped && !p.error) void p.loadAll();
  }, [needAll, p.hasMore, p.busy, p.capped, p.error]);
}
