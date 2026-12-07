import { afterEach, describe, expect, it, vi } from "vitest";
import { CLIENT_ID } from "./clientId";
import { withClientId } from "./supabase";
import { must } from "./useLoad";

describe("withClientId", () => {
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response("{}"));
  afterEach(() => {
    fetchMock.mockClear();
    vi.unstubAllGlobals();
  });

  it("adds this tab's id to database requests", async () => {
    vi.stubGlobal("fetch", fetchMock);
    await withClientId("https://x.supabase.co/rest/v1/pieces?select=*", { headers: { apikey: "k" } });
    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    const headers = new Headers(init.headers);
    expect(headers.get("x-writ-client")).toBe(CLIENT_ID);
    expect(headers.get("apikey")).toBe("k");
  });
  it("keeps the headers of a Request object", async () => {
    vi.stubGlobal("fetch", fetchMock);
    await withClientId(new Request("https://x.supabase.co/rest/v1/pieces", { headers: { "x-keep": "1" } }));
    const headers = new Headers((fetchMock.mock.calls[0]![1] as RequestInit).headers);
    expect(headers.get("x-keep")).toBe("1");
    expect(headers.get("x-writ-client")).toBe(CLIENT_ID);
  });
  it("accepts a URL object", async () => {
    vi.stubGlobal("fetch", fetchMock);
    await withClientId(new URL("https://x.supabase.co/rest/v1/pieces"));
    expect(new Headers((fetchMock.mock.calls[0]![1] as RequestInit).headers).get("x-writ-client")).toBe(CLIENT_ID);
  });
  it("leaves edge function and auth requests alone, since those have their own allowed headers", async () => {
    vi.stubGlobal("fetch", fetchMock);
    const init = { headers: { a: "b" } };
    await withClientId("https://x.supabase.co/functions/v1/ai", init);
    await withClientId("https://x.supabase.co/auth/v1/user", init);
    expect(fetchMock.mock.calls[0]![1]).toBe(init);
    expect(fetchMock.mock.calls[1]![1]).toBe(init);
  });
});

describe("must", () => {
  it("returns the data when there is no error", () => {
    expect(must<number[]>({ data: [1], error: null })).toEqual([1]);
  });
  it("throws the error message", () => {
    expect(() => must({ data: null, error: { message: "boom" } })).toThrow("boom");
  });
});
