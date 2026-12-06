import { describe, expect, it, vi } from "vitest";
import { CHUNK, fetchRows, inChunks, mergeRows, type FetchRange } from "./paging";

/** A table of `total` rows with ids "r0", "r1", …, answering like `.range(from, to)` (both ends included). */
const table = (total: number): FetchRange<{ id: string }> => async (from, to) =>
  Array.from({ length: Math.max(0, Math.min(to, total - 1) - from + 1) }, (_, i) => ({ id: `r${from + i}` }));

describe("fetchRows", () => {
  it("keeps the asked-for rows and says there are more when the table is longer", async () => {
    const r = await fetchRows(table(120), 0, 50);
    expect(r.rows).toHaveLength(50);
    expect(r.rows[49].id).toBe("r49");
    expect(r.more).toBe(true);
  });

  it("says there is no more when the table ends exactly at the page", async () => {
    const r = await fetchRows(table(50), 0, 50);
    expect(r.rows).toHaveLength(50);
    expect(r.more).toBe(false);
  });

  it("returns what is left when the table ends inside the page", async () => {
    const r = await fetchRows(table(70), 50, 50);
    expect(r.rows.map((x) => x.id)).toEqual(Array.from({ length: 20 }, (_, i) => `r${50 + i}`));
    expect(r.more).toBe(false);
  });

  it("handles an empty table", async () => {
    expect(await fetchRows(table(0), 0, 50)).toEqual({ rows: [], more: false });
  });

  it("asks in chunks, never for more than CHUNK rows in one request", async () => {
    const inner = table(CHUNK * 2 + 30);
    const spy = vi.fn(inner);
    const r = await fetchRows(spy, 0, CHUNK * 2 + 100);
    expect(r.rows).toHaveLength(CHUNK * 2 + 30);
    expect(r.more).toBe(false);
    for (const [from, to] of spy.mock.calls) expect(to - from).toBeLessThanOrEqual(CHUNK);
  });

  it("stops at the count and reports more when the table is longer than the cap", async () => {
    const r = await fetchRows(table(CHUNK * 3), 0, CHUNK * 2);
    expect(r.rows).toHaveLength(CHUNK * 2);
    expect(r.more).toBe(true);
  });

  it("passes a failure on instead of returning a short list", async () => {
    await expect(fetchRows(async () => { throw new Error("down"); }, 0, 50)).rejects.toThrow("down");
  });
});

describe("mergeRows", () => {
  it("adds new rows after the ones shown", () => {
    expect(mergeRows([{ id: "a" }], [{ id: "b" }]).map((r) => r.id)).toEqual(["a", "b"]);
  });

  it("keeps a row once when it comes back on a later page", () => {
    expect(mergeRows([{ id: "a" }, { id: "b" }], [{ id: "b" }, { id: "c" }]).map((r) => r.id)).toEqual(["a", "b", "c"]);
  });
});

describe("inChunks", () => {
  it("runs the lookup a group at a time and joins the answers in order", async () => {
    const seen: number[][] = [];
    const out = await inChunks([1, 2, 3, 4, 5], 2, async (c) => { seen.push(c); return c.map((n) => n * 10); });
    expect(seen).toEqual([[1, 2], [3, 4], [5]]);
    expect(out).toEqual([10, 20, 30, 40, 50]);
  });

  it("makes no request for an empty list", async () => {
    const run = vi.fn(async () => [1]);
    expect(await inChunks([], 100, run)).toEqual([]);
    expect(run).not.toHaveBeenCalled();
  });

  it("passes a failure on", async () => {
    await expect(inChunks([1], 1, async () => { throw new Error("down"); })).rejects.toThrow("down");
  });
});
