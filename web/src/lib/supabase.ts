import { createClient } from "@supabase/supabase-js";
import { CLIENT_ID } from "./clientId";

/** Set by /config.js on a hosted server; empty in development, where the values come from the build environment. */
const runtime = (typeof window !== "undefined" ? (window as { __WRIT_CONFIG__?: { supabaseUrl?: string; supabaseAnonKey?: string } }).__WRIT_CONFIG__ : undefined) ?? {};
const url = runtime.supabaseUrl || (import.meta.env.VITE_SUPABASE_URL as string | undefined);
const anonKey = runtime.supabaseAnonKey || (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined);

export const configured = Boolean(url && anonKey);

/**
 * Says which tab is asking, on database requests only (not on edge function calls, which have their own allowed headers), so the
 * database can tell this tab from another one and from Claude when it checks edit locks.
 */
export const withClientId: typeof fetch = (input, init) => {
  const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!href.includes("/rest/v1/")) return fetch(input, init);
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  headers.set("x-writ-client", CLIENT_ID);
  return fetch(input, { ...init, headers });
};

export const supabase = createClient(url ?? "http://localhost", anonKey ?? "missing", {
  auth: { persistSession: true, autoRefreshToken: true },
  global: { fetch: withClientId },
});

/**
 * A server function failed. `message` is the text for the writer. `code` is the server's short error word (see
 * docs/reference/), or "unreachable" when no answer came back at all. `field` names the request field that was wrong, if any.
 */
/** The writer pressed Stop. Not a failure: callers show a stop notice, not an error. */
export class StoppedError extends Error {
  constructor() {
    super("Stopped.");
  }
}

export class CallError extends Error {
  constructor(message: string, public code?: string, public field?: string) {
    super(message);
  }
}

/**
 * A server function refused because someone else holds the edit lock (they took it over while the AI was running), and sent back
 * what the AI had produced so the writer does not lose it.
 */
export class UnsavedResultError extends CallError {
  constructor(message: string, public unsaved: unknown, public task: string) {
    super(message, "edit_locked");
  }
}

/** Tells the page to show an AI result that could not be saved (see UnsavedResult). */
export const UNSAVED_EVENT = "writ:unsaved";

/**
 * Call one of our edge functions; throws an Error with the server's message. The body carries this tab's client id: the
 * function takes the edit lock as this tab, so it can tell this tab from another one and from Claude.
 */
/**
 * Calls a server function. Pass `signal` to let the writer stop the wait: the call then throws StoppedError. Stopping only
 * ends the wait on screen; the server may still finish the step and save its result, so a stop notice must say that.
 */
export async function callFunction<T>(name: string, body: Record<string, unknown>, opts: { signal?: AbortSignal } = {}): Promise<T> {
  const { signal } = opts;
  if (signal?.aborted) throw new StoppedError();
  const { data, error } = await supabase.functions.invoke(name, { body: { ...body, client: CLIENT_ID }, signal });
  if (signal?.aborted) throw new StoppedError();
  if (error) {
    let message = error.message;
    let code: string | undefined;
    let field: string | undefined;
    // The browser got no response at all: offline, the function was being redeployed, or the run took too long.
    if (/failed to send a request|failed to fetch/i.test(message)) {
      message = "Couldn't reach the server. Nothing was saved by this step. Wait a few seconds and try again.";
      code = "unreachable";
    }
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      const payload = await ctx.json().catch(() => null);
      if (payload?.error) message = payload.error;
      if (typeof payload?.code === "string") code = payload.code;
      if (typeof payload?.field === "string") field = payload.field;
      if (payload && payload.code === "edit_locked" && payload.unsaved != null) {
        const task = String(body.task ?? body.action ?? name);
        if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(UNSAVED_EVENT, { detail: { message, unsaved: payload.unsaved, task } }));
        throw new UnsavedResultError(message, payload.unsaved, task);
      }
    }
    throw new CallError(message, code, field);
  }
  // The prompts warning gets a way to run this same step again (see WarningNotice); the others are for information only.
  const step = String(body.task ?? body.action ?? name).replace(/_/g, " ");
  const warnings = serverWarnings(data).map((w): ServerWarning =>
    w.code === PROMPTS_WARNING ? { ...w, step, retry: () => callFunction(name, body) } : w);
  if (warnings.length && typeof window !== "undefined") window.dispatchEvent(new CustomEvent(WARNINGS_EVENT, { detail: warnings }));
  return data as T;
}

/** The code the server uses when the company's own prompts could not be loaded and the built-in ones were used. */
export const PROMPTS_WARNING = "prompts_default_used";

/** Tells the page to show what went wrong in a step that still worked (see WarningNotice). */
export const WARNINGS_EVENT = "writ:warnings";

export type ServerWarning = {
  code: string;
  message: string;
  /** Which step it came from (for example "outline suggest"), so two steps with the same fault stay apart. Set with `retry`. */
  step?: string;
  /** Runs the step that produced this warning again, with the same input. Only some warnings have it. */
  retry?: () => Promise<unknown>;
};

/** The `warnings` a function added to a successful answer: only entries with a text message, cut down to code and message. */
export function serverWarnings(data: unknown): ServerWarning[] {
  const list = data && typeof data === "object" ? (data as { warnings?: unknown }).warnings : null;
  if (!Array.isArray(list)) return [];
  return list.flatMap((w) => {
    const { code, message } = (w ?? {}) as { code?: unknown; message?: unknown };
    return typeof message === "string" && message ? [{ code: typeof code === "string" ? code : "warning", message }] : [];
  });
}

export function errorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message
    : err && typeof err === "object" && "message" in err ? String((err as { message: unknown }).message)
    : "The step stopped for a reason Writ could not read. Reload the page and try again.";
  // A change refused because someone else holds the edit lock: say it plainly.
  if (raw.startsWith("edit_locked:")) return `${raw.replace(/^edit_locked:\s*/, "")}. Use "Take over" in the banner to continue, or wait until they finish.`;
  // Raw database errors that a writer can act on: say what it means and what to do.
  if (/user is banned|user_banned/i.test(raw)) return "This account is scheduled for deletion. Ask your owner to cancel it.";
  if (/jwt expired|invalid jwt/i.test(raw)) return "Your sign-in has expired. Reload the page and sign in again.";
  if (/row-level security|permission denied/i.test(raw)) return "You don't have permission to do that. Ask an editor or admin of your company.";
  if (/duplicate key|unique constraint/i.test(raw)) return "That already exists. Open the existing one, or use a different name.";
  return raw;
}
