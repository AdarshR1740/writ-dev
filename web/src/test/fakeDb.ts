// Stand-ins for the Supabase client, for component tests. A query chain can be built with any method names and ends when it is
// awaited (or `.then`-ed): it answers what the test gave for that table.
import { vi } from "vitest";
import { supabase } from "../lib/supabase";

export type Answer = { data?: unknown; error?: { message: string } | null };
export interface Asked { table: string; calls: { name: string; args: unknown[] }[] }

/** Replace `supabase.from` and `supabase.rpc`. `table` answers a query; `rpc` answers a database function. Returns what was asked. */
export function fakeDb(
  table: (q: Asked) => Answer | undefined,
  rpc: (name: string, args: unknown) => Answer | undefined = () => undefined,
) {
  const queries: Asked[] = [];
  const rpcs: { name: string; args: unknown }[] = [];
  vi.spyOn(supabase, "from").mockImplementation(((name: string) => {
    const q: Asked = { table: name, calls: [] };
    const proxy: unknown = new Proxy({}, {
      get: (_t, prop: string) => {
        if (prop === "then") {
          queries.push(q);
          const a = table(q) ?? {};
          const result = { data: a.data ?? null, error: a.error ?? null };
          return (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(result).then(ok, bad);
        }
        return (...args: unknown[]) => { q.calls.push({ name: prop, args }); return proxy; };
      },
    });
    return proxy;
  }) as never);
  vi.spyOn(supabase, "rpc").mockImplementation(((name: string, args: unknown) => {
    rpcs.push({ name, args });
    const a = rpc(name, args) ?? {};
    return Promise.resolve({ data: a.data ?? null, error: a.error ?? null });
  }) as never);
  return { queries, rpcs };
}
