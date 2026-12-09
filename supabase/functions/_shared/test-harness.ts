// Shared helpers for the handler tests (not a test itself). A handler file calls `Deno.serve` when it loads and exports nothing, so
// `loadHandler` stands in for `Deno.serve`, loads the file and hands back the function the file would have served. The database is a
// fake: `useFakeDb` answers every query from a function the test gives, and records what was asked.
//
// Import this file FIRST in a test, before anything that loads `supabase.ts`: it sets the settings that file reads on load.

Deno.env.set("SUPABASE_URL", "http://127.0.0.1:1");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
Deno.env.set("KEY_ENCRYPTION_SECRET", btoa(String.fromCharCode(...new Uint8Array(32).fill(9))));

// Loaded after the settings above (a static import would run first).
const { admin } = await import("./supabase.ts");

export const USER = { id: "11111111-1111-4111-8111-111111111111", email: "writer@example.com" };
export const COMPANY = "22222222-2222-4222-8222-222222222222";
export const PIECE = "33333333-3333-4333-8333-333333333333";
export const SECTION = "44444444-4444-4444-8444-444444444444";

export type Handler = (req: Request) => Promise<Response>;

/** Load a handler file and return the function it would have served. Pass `new URL("./index.ts", import.meta.url).href`. */
export async function loadHandler(path: string): Promise<Handler> {
  const real = Deno.serve;
  let captured: Handler | null = null;
  // deno-lint-ignore no-explicit-any
  (Deno as any).serve = (...args: unknown[]) => {
    captured = args.find((a) => typeof a === "function") as Handler;
    return { finished: Promise.resolve(), shutdown: () => Promise.resolve() };
  };
  try {
    await import(path);
  } finally {
    // deno-lint-ignore no-explicit-any
    (Deno as any).serve = real;
  }
  if (!captured) throw new Error(`${path} did not call Deno.serve`);
  return captured;
}

/** One database question: the table, the calls chained on it (in order) and whether one row was asked for. */
export interface Query {
  table: string;
  calls: { name: string; args: unknown[] }[];
  single: boolean;
}
export type Reply = { data?: unknown; count?: number | null; error?: { code?: string; message: string } | null };

/** True when the query chained `name(...args)`. */
export const asked = (q: Query, name: string, ...args: unknown[]) =>
  q.calls.some((c) => c.name === name && args.every((a, i) => JSON.stringify(c.args[i]) === JSON.stringify(a)));
/** The arguments of the first `name(...)` call, or undefined. */
export const arg = (q: Query, name: string) => q.calls.find((c) => c.name === name)?.args;

/**
 * Replace `admin.from` and `admin.rpc`. `answer` gets each query and returns its reply; a query it returns nothing for gets
 * `{ data: null, error: null }`. Returns the list of queries asked, in order.
 */
export function useFakeDb(
  answer: (q: Query) => Reply | void,
  rpc: (fn: string, args: Record<string, unknown>) => Reply | void = () => undefined,
): Query[] {
  const log: Query[] = [];
  // deno-lint-ignore no-explicit-any
  (admin as any).from = (table: string) => {
    const q: Query = { table, calls: [], single: false };
    const finish = () => {
      log.push(q);
      const r = answer(q) ?? {};
      return Promise.resolve({ data: r.data ?? null, count: r.count ?? null, error: r.error ?? null });
    };
    const proxy: unknown = new Proxy({}, {
      get: (_t, name: string) => {
        if (name === "then") {
          return (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => finish().then(ok, bad);
        }
        return (...args: unknown[]) => {
          q.calls.push({ name, args });
          if (name === "maybeSingle" || name === "single") {
            q.single = true;
            return finish();
          }
          return proxy;
        };
      },
    });
    return proxy;
  };
  // deno-lint-ignore no-explicit-any
  (admin as any).rpc = (fn: string, args: Record<string, unknown>) => {
    log.push({ table: `rpc:${fn}`, calls: [{ name: "rpc", args: [args] }], single: false });
    const r = rpc(fn, args) ?? {};
    return Promise.resolve({ data: r.data ?? null, error: r.error ?? null });
  };
  return log;
}

/** Make `admin.auth.getUser` accept this token (or reject every token with `null`). */
export function signIn(user: { id: string; email: string } | null = USER, token = "good-token") {
  // deno-lint-ignore no-explicit-any
  (admin as any).auth.getUser = (t: string) =>
    Promise.resolve(user && t === token ? { data: { user }, error: null } : { data: { user: null }, error: { message: "bad token" } });
}

/** A POST with a JSON body, signed in unless `token` is null. */
export function post(body: unknown, opts: { token?: string | null; method?: string; headers?: Record<string, string> } = {}): Request {
  const headers: Record<string, string> = { "Content-Type": "application/json", ...(opts.headers ?? {}) };
  if (opts.token !== null) headers.Authorization = `Bearer ${opts.token ?? "good-token"}`;
  const method = opts.method ?? "POST";
  return new Request("http://localhost/fn", { method, headers, body: method === "POST" ? JSON.stringify(body) : undefined });
}

/** Run the handler and read the JSON answer. */
export async function call(h: Handler, req: Request): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await h(req);
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

/** Where outside calls (the AI providers, web pages) go during a test. Returns a way to put the real `fetch` back. */
export function stubFetch(route: (url: string, init?: RequestInit) => Response | Promise<Response>): { calls: { url: string; init?: RequestInit }[]; restore: () => void } {
  const real = globalThis.fetch;
  const calls: { url: string; init?: RequestInit }[] = [];
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    // A throw becomes a rejected promise, as a failed network call would be.
    return Promise.resolve().then(() => route(url, init));
  }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = real; } };
}

export const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/**
 * Pretend every host name is a public site and answer its requests from `route`. It turns the address pinning off (PINNED_FETCH=off, so
 * the plain `fetch` is used after the name check) and answers the name check from a fixed public address. `private` names hosts that
 * should look private. Returns a way to put everything back.
 */
export function stubPublicNet(
  route: (url: string, init?: RequestInit) => Response | Promise<Response>,
  opts: { private?: string[] } = {},
): { calls: { url: string; init?: RequestInit }[]; restore: () => void } {
  const before = Deno.env.get("PINNED_FETCH");
  const beforeTest = Deno.env.get("WRIT_TEST");
  Deno.env.set("PINNED_FETCH", "off");
  Deno.env.set("WRIT_TEST", "1"); // "off" is honoured only in tests or on a local stack (see pinningOffAllowed)
  const realDns = Deno.resolveDns;
  // deno-lint-ignore no-explicit-any
  (Deno as any).resolveDns = (host: string, type: string) =>
    Promise.resolve(type === "A" ? [opts.private?.includes(host) ? "10.0.0.5" : "93.184.216.34"] : []);
  const net = stubFetch(route);
  return {
    calls: net.calls,
    restore: () => {
      net.restore();
      // deno-lint-ignore no-explicit-any
      (Deno as any).resolveDns = realDns;
      before === undefined ? Deno.env.delete("PINNED_FETCH") : Deno.env.set("PINNED_FETCH", before);
      beforeTest === undefined ? Deno.env.delete("WRIT_TEST") : Deno.env.set("WRIT_TEST", beforeTest);
    },
  };
}
