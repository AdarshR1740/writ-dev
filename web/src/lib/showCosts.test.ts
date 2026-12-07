import { beforeEach, describe, expect, it, vi } from "vitest";

// A small stand-in for the supabase client: what the page would read and write, and the sign-out listener.
const state = vi.hoisted(() => ({
  user: { id: "u1" } as { id: string } | null,
  updateError: null as { message: string } | null,
  update: vi.fn(),
  eq: vi.fn(),
  authListener: null as ((event: string) => void) | null,
}));

vi.mock("./supabase", () => ({
  supabase: {
    auth: {
      getUser: async () => ({ data: { user: state.user } }),
      onAuthStateChange: (cb: (event: string) => void) => {
        state.authListener = cb;
        return { data: { subscription: { unsubscribe() {} } } };
      },
    },
    from: () => ({
      update: (v: unknown) => {
        state.update(v);
        return { eq: async (...a: unknown[]) => { state.eq(...a); return { error: state.updateError }; } };
      },
    }),
  },
}));

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

async function load() {
  vi.resetModules();
  return import("./showCosts");
}

describe("setShowCosts", () => {
  beforeEach(() => {
    state.user = { id: "u1" };
    state.updateError = null;
    state.update.mockClear();
    state.eq.mockClear();
    vi.stubGlobal("localStorage", memoryStorage());
  });

  it("saves the choice on the profile of the signed-in person and keeps a browser copy", async () => {
    const { setShowCosts } = await load();
    await setShowCosts(false);
    expect(state.update).toHaveBeenCalledWith({ show_ai_costs: false });
    expect(state.eq).toHaveBeenCalledWith("id", "u1");
    expect(localStorage.getItem("writ.showCosts")).toBe("0");
  });

  it("restores the old choice and throws when the save fails", async () => {
    const { setShowCosts } = await load();
    state.updateError = { message: "nope" };
    await expect(setShowCosts(false)).rejects.toEqual({ message: "nope" });
    expect(localStorage.getItem("writ.showCosts")).toBe("1");
  });

  it("keeps the browser copy without a database write when nobody is signed in", async () => {
    const { setShowCosts } = await load();
    state.user = null;
    await setShowCosts(false);
    expect(state.update).not.toHaveBeenCalled();
    expect(localStorage.getItem("writ.showCosts")).toBe("0");
  });

  it("starts from the browser copy", async () => {
    localStorage.setItem("writ.showCosts", "0");
    const { setShowCosts } = await load();
    // Turning it on and failing must put back "off", the value it started from.
    state.updateError = { message: "nope" };
    await expect(setShowCosts(true)).rejects.toBeDefined();
    expect(localStorage.getItem("writ.showCosts")).toBe("0");
  });

  it("forgets the choice on sign-out, so the next person does not inherit it", async () => {
    const { setShowCosts } = await load();
    await setShowCosts(false);
    state.authListener!("SIGNED_IN");
    expect(localStorage.getItem("writ.showCosts")).toBe("0");
    state.authListener!("SIGNED_OUT");
    expect(localStorage.getItem("writ.showCosts")).toBeNull();
  });
});
