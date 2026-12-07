import { describe, expect, it, vi } from "vitest";
import { reloadOnceForNewVersion } from "./chunkReload";

const store = (initial?: string) => {
  const data = new Map<string, string>(initial ? [["writ:chunk-reload", initial]] : []);
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};

describe("reloadOnceForNewVersion", () => {
  it("reloads the first time and remembers when", () => {
    const reload = vi.fn(); const s = store();
    expect(reloadOnceForNewVersion(s, reload, 1_000_000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(s.getItem("writ:chunk-reload")).toBe("1000000");
  });
  it("does not reload again within a minute, so a real outage cannot loop", () => {
    const reload = vi.fn();
    expect(reloadOnceForNewVersion(store("1000000"), reload, 1_030_000)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
  it("reloads again once a minute has passed", () => {
    const reload = vi.fn();
    expect(reloadOnceForNewVersion(store("1000000"), reload, 1_070_000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it("ignores a stored value that is not a number", () => {
    const reload = vi.fn();
    expect(reloadOnceForNewVersion(store("junk"), reload, 5)).toBe(true);
  });
});
