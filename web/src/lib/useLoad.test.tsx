// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useLoad } from "./useLoad";

describe("useLoad", () => {
  it("starts loading, then gives the data", async () => {
    const { result } = renderHook(() => useLoad(async () => "hello", []));
    expect(result.current.loading).toBe(true);
    expect(result.current.data).toBeNull();
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toBe("hello");
    expect(result.current.error).toBeNull();
  });

  it("gives the error text when the load throws", async () => {
    const { result } = renderHook(() => useLoad(async () => { throw new Error("jwt expired"); }, []));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe("Your sign-in has expired. Reload the page and sign in again.");
    expect(result.current.data).toBeNull();
  });

  it("loads again when a dependency changes", async () => {
    const load = vi.fn(async () => "x");
    const { rerender } = renderHook(({ id }) => useLoad(load, [id]), { initialProps: { id: 1 } });
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    rerender({ id: 2 });
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });

  it("does not load again when the dependencies stay the same", async () => {
    const load = vi.fn(async () => "x");
    const { rerender, result } = renderHook(() => useLoad(load, []));
    await waitFor(() => expect(result.current.loading).toBe(false));
    rerender();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("reload() fetches again and clears an earlier error", async () => {
    let fail = true;
    const { result } = renderHook(() => useLoad(async () => { if (fail) throw new Error("boom"); return 7; }, []));
    await waitFor(() => expect(result.current.error).toBe("boom"));
    fail = false;
    await act(async () => { await result.current.reload(); });
    expect(result.current.data).toBe(7);
    expect(result.current.error).toBeNull();
  });

  it("ignores a slow answer that arrives after a newer one", async () => {
    const resolvers: Array<(v: string) => void> = [];
    const load = () => new Promise<string>((res) => { resolvers.push(res); });
    const { result } = renderHook(() => useLoad(load, []));
    await waitFor(() => expect(resolvers).toHaveLength(1));
    let second!: Promise<unknown>;
    act(() => { second = result.current.reload(); });
    await waitFor(() => expect(resolvers).toHaveLength(2));
    await act(async () => { resolvers[1]!("new"); await second; });
    await act(async () => { resolvers[0]!("old"); });
    expect(result.current.data).toBe("new");
    expect(result.current.loading).toBe(false);
  });

  it("lets the caller set the data directly", async () => {
    const { result } = renderHook(() => useLoad(async () => 1, []));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.setData(5));
    expect(result.current.data).toBe(5);
  });
});
