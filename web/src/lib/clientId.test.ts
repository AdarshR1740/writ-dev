import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

function storage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: vi.fn((k: string) => data.get(k) ?? null),
    setItem: vi.fn((k: string, v: string) => void data.set(k, v)),
  };
}

async function load() {
  vi.resetModules();
  return (await import("./clientId")).CLIENT_ID;
}

describe("CLIENT_ID", () => {
  beforeEach(() => vi.unstubAllGlobals());
  afterEach(() => vi.unstubAllGlobals());

  it("makes a web- id and keeps it for the tab", async () => {
    const s = storage();
    vi.stubGlobal("sessionStorage", s);
    const id = await load();
    expect(id).toMatch(/^web-/);
    expect(s.setItem).toHaveBeenCalledWith("writ.clientId", id);
  });
  it("reuses the id saved for this tab, so a reload stays the same client", async () => {
    const s = storage({ "writ.clientId": "web-saved" });
    vi.stubGlobal("sessionStorage", s);
    expect(await load()).toBe("web-saved");
    expect(s.setItem).not.toHaveBeenCalled();
  });
  it("still gives an id when storage is blocked", async () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("blocked"); },
    });
    expect(await load()).toMatch(/^web-/);
  });
  it("gives different ids to different tabs", async () => {
    vi.stubGlobal("sessionStorage", storage());
    const a = await load();
    vi.stubGlobal("sessionStorage", storage());
    const b = await load();
    expect(a).not.toBe(b);
  });
});
