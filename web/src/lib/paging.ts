/**
 * Paging for the long lists (pieces, history, cards, library). The pure parts live here so they can be tested; the hook is usePaged.
 * A list opens with PAGE_SIZE rows and a "Load more" button. A search or filter needs every row, so it loads the rest first.
 */

export const PAGE_SIZE = 50;
/** One request never asks for more than this: the database caps a single answer (1,000 by default). */
export const CHUNK = 500;
/** The most rows a list will load in total. Past this the list says it is cut off. */
export const MAX_ROWS = 5000;

/** Fetches rows `from` to `to`, both included (Supabase `.range`). */
export type FetchRange<T> = (from: number, to: number) => Promise<T[]>;

/**
 * `count` rows starting at row `from`, and whether more rows exist after them. It asks for one row more than it keeps, so the
 * answer to "is there more?" is exact and no empty "Load more" is ever shown.
 */
export async function fetchRows<T>(fetchRange: FetchRange<T>, from: number, count: number): Promise<{ rows: T[]; more: boolean }> {
  const rows: T[] = [];
  let more = false;
  while (rows.length < count) {
    const want = Math.min(CHUNK, count - rows.length);
    const start = from + rows.length;
    const got = await fetchRange(start, start + want);
    rows.push(...got.slice(0, want));
    more = got.length > want;
    if (!more) break;
  }
  return { rows, more };
}

/**
 * Runs `run` over `values` in groups of `size` and joins the answers. A request that names many ids in its address would be too long,
 * so a lookup "where id is one of these" is made a group at a time.
 */
export async function inChunks<V, R>(values: V[], size: number, run: (chunk: V[]) => Promise<R[]>): Promise<R[]> {
  const groups: V[][] = [];
  for (let i = 0; i < values.length; i += size) groups.push(values.slice(i, i + size));
  return (await Promise.all(groups.map(run))).flat();
}

/** The rows already shown, then the new ones. A row edited while the list was open can come back on a later page: it is kept once. */
export function mergeRows<T extends { id: string }>(have: T[], incoming: T[]): T[] {
  const seen = new Set(have.map((r) => r.id));
  return [...have, ...incoming.filter((r) => !seen.has(r.id))];
}
