// Warnings: things that went wrong in a step that still worked (a lost history entry, a prompt lookup that fell back to the
// built-in text). Each request has its own list. `handle()` (cors.ts) opens it and adds whatever was collected to the JSON
// response as `warnings: [{ code, message, detail? }]`, so the web app can tell the writer.

import { AsyncLocalStorage } from "node:async_hooks";

export interface Warning {
  /** Stable name the web app can match on. */
  code: string;
  /** Plain text for the writer. */
  message: string;
  /** Extra facts for the owner (for example the tokens and cost of a call that was not recorded). */
  detail?: Record<string, unknown>;
}

const MAX_WARNINGS = 5;
const store = new AsyncLocalStorage<Warning[]>();

/** Runs one request's work with its own warnings list. Returns the work's result and what was collected. */
export async function collectWarnings<T>(fn: () => Promise<T>): Promise<{ result: T; warnings: Warning[] }> {
  const warnings: Warning[] = [];
  const result = await store.run(warnings, fn);
  return { result, warnings };
}

/** Adds a warning to the current request. Outside a request (tests, scripts) it does nothing. Repeats are dropped. */
export function addWarning(w: Warning): void {
  const list = store.getStore();
  if (!list || list.length >= MAX_WARNINGS) return;
  if (list.some((x) => x.code === w.code && x.message === w.message)) return;
  list.push(w);
}

/** Puts the warnings into a successful JSON object response. Any other response is returned as it is. */
export async function attachWarnings(res: Response, warnings: Warning[]): Promise<Response> {
  if (!warnings.length || !res.ok || !(res.headers.get("Content-Type") ?? "").includes("application/json")) return res;
  const body = await res.clone().json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return res;
  return new Response(JSON.stringify({ ...body, warnings }), { status: res.status, headers: res.headers });
}

type Result = { error: unknown };

/**
 * Runs a database call; if it fails, waits a moment and runs it once more. Most failures here are short faults (a dropped
 * connection, a timeout), so one more try clears most of them. The call must be safe to repeat.
 */
export async function retryOnce<T extends Result>(op: () => PromiseLike<T>, waitMs = 300): Promise<T> {
  const attempt = async (): Promise<T> => {
    try {
      return await op();
    } catch (error) {
      return { error } as unknown as T;
    }
  };
  const first = await attempt();
  if (!first.error) return first;
  await new Promise((resolve) => setTimeout(resolve, waitMs));
  return await attempt();
}
