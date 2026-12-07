// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sb = vi.hoisted(() => ({
  session: null as { user: { id: string } } | null,
  memberships: [] as unknown[],
  queryError: null as { message: string } | null,
  listener: null as ((event: string, s: unknown) => void) | null,
  unsubscribe: vi.fn(),
}));

vi.mock("./supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: sb.session } }),
      getUser: async () => ({ data: { user: sb.session?.user ?? null } }),
      onAuthStateChange: (cb: (event: string, s: unknown) => void) => {
        sb.listener = cb;
        return { data: { subscription: { unsubscribe: sb.unsubscribe } } };
      },
    },
    from: () => {
      const q = {
        select: () => q,
        eq: () => q,
        order: async () => ({ data: sb.memberships, error: sb.queryError }),
      };
      return q;
    },
  },
}));

import { SessionProvider, useCompany, useSession } from "./session";

// Top level, so every test in the file is unmounted, including those in the second block: a provider left mounted would load
// after the test environment is gone and fail the whole run with "window is not defined".
afterEach(cleanup);

const wrapper = ({ children }: { children: ReactNode }) => <SessionProvider>{children}</SessionProvider>;
const member = (id: string, name: string, role: string) => ({ role, companies: { id, name } });

describe("SessionProvider", () => {
  beforeEach(() => {
    sb.session = null;
    sb.memberships = [];
    sb.queryError = null;
    sb.unsubscribe.mockClear();
    localStorage.clear();
  });

  it("is ready with no companies when nobody is signed in", async () => {
    const { result } = renderHook(() => useSession(), { wrapper });
    expect(result.current.ready).toBe(false);
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.session).toBeNull();
    expect(result.current.company).toBeNull();
  });

  it("is not ready until the company list has loaded for the signed-in person", async () => {
    sb.session = { user: { id: "u1" } };
    sb.memberships = [member("c1", "Acme", "editor")];
    const { result } = renderHook(() => useSession(), { wrapper });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.companies).toEqual([{ id: "c1", name: "Acme", role: "editor" }]);
    expect(result.current.company?.id).toBe("c1");
  });

  it("reads a company that comes back as a one-item list", async () => {
    sb.session = { user: { id: "u1" } };
    sb.memberships = [{ role: "viewer", companies: [{ id: "c9", name: "Nine" }] }];
    const { result } = renderHook(() => useSession(), { wrapper });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.companies).toEqual([{ id: "c9", name: "Nine", role: "viewer" }]);
  });

  it("skips a membership whose company is missing", async () => {
    sb.session = { user: { id: "u1" } };
    sb.memberships = [{ role: "editor", companies: null }, member("c1", "Acme", "admin")];
    const { result } = renderHook(() => useSession(), { wrapper });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.companies.map((c) => c.id)).toEqual(["c1"]);
  });

  it("is still ready, with an empty list, when the company query fails", async () => {
    sb.session = { user: { id: "u1" } };
    sb.queryError = { message: "down" };
    const { result } = renderHook(() => useSession(), { wrapper });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.companies).toEqual([]);
  });

  it("picks the remembered company, and falls back to the first when it is gone", async () => {
    sb.session = { user: { id: "u1" } };
    sb.memberships = [member("c1", "A", "editor"), member("c2", "B", "editor")];
    localStorage.setItem("writer.company", "c2");
    const first = renderHook(() => useSession(), { wrapper });
    await waitFor(() => expect(first.result.current.ready).toBe(true));
    expect(first.result.current.company?.id).toBe("c2");
    first.unmount();

    localStorage.setItem("writer.company", "gone");
    const second = renderHook(() => useSession(), { wrapper });
    await waitFor(() => expect(second.result.current.ready).toBe(true));
    expect(second.result.current.company?.id).toBe("c1");
  });

  it("selectCompany changes the company and remembers it", async () => {
    sb.session = { user: { id: "u1" } };
    sb.memberships = [member("c1", "A", "editor"), member("c2", "B", "editor")];
    const { result } = renderHook(() => useSession(), { wrapper });
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.selectCompany("c2"));
    expect(result.current.company?.id).toBe("c2");
    expect(localStorage.getItem("writer.company")).toBe("c2");
  });

  it("clears the companies when the person signs out", async () => {
    sb.session = { user: { id: "u1" } };
    sb.memberships = [member("c1", "A", "editor")];
    const { result } = renderHook(() => useSession(), { wrapper });
    await waitFor(() => expect(result.current.companies).toHaveLength(1));
    act(() => sb.listener!("SIGNED_OUT", null));
    await waitFor(() => expect(result.current.companies).toEqual([]));
    expect(result.current.session).toBeNull();
    expect(result.current.ready).toBe(true);
  });

  it("stops listening when it is removed", async () => {
    const { unmount } = renderHook(() => useSession(), { wrapper });
    unmount();
    expect(sb.unsubscribe).toHaveBeenCalled();
  });
});

describe("session hooks outside the provider", () => {
  it("useSession throws", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => renderHook(() => useSession())).toThrow("useSession outside provider");
    vi.restoreAllMocks();
  });
  it("useCompany throws when no company is selected", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { result } = renderHook(() => { try { return useCompany(); } catch (e) { return e as Error; } }, { wrapper });
    expect(result.current).toBeInstanceOf(Error);
    expect((result.current as Error).message).toBe("No company selected");
    vi.restoreAllMocks();
  });
});
