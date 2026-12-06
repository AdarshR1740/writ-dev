import { errorBody, unexpectedFaultMessage, UserError } from "./errors.ts";
import { logError } from "./log.ts";
import { allowedOrigin, parseAllowedOrigins } from "./origin.ts";
import { attachWarnings, collectWarnings } from "./warnings.ts";

// Only the app's own origins may call these functions from a browser (see origin.ts).
// Set ALLOWED_ORIGINS (comma-separated) to change the list.
const ALLOWED = parseAllowedOrigins(Deno.env.get("ALLOWED_ORIGINS"));

function corsFor(req: Request): Record<string, string> {
  const origin = allowedOrigin(req.headers.get("Origin"), ALLOWED);
  return {
    ...(origin ? { "Access-Control-Allow-Origin": origin } : {}),
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

// Kept here so the functions keep importing it from one place; the definition and the error format are in errors.ts.
export { UserError };

function withCors(res: Response, req: Request): Response {
  for (const [k, v] of Object.entries(corsFor(req))) res.headers.set(k, v);
  return res;
}

export function handle(fn: (req: Request) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") return withCors(new Response("ok"), req);
    if (req.method !== "POST") return withCors(json({ error: "Use POST.", code: "method_not_allowed" }, 405), req);
    try {
      // Warnings (see warnings.ts) are collected during the request and added to a successful JSON answer. If the step then
      // fails, the error answer is sent as it is: the writer is already told the step failed, and the log keeps the details.
      const { result, warnings } = await collectWarnings(() => fn(req));
      return withCors(await attachWarnings(result, warnings), req);
    } catch (err) {
      if (err instanceof UserError) {
        return withCors(json(errorBody(err), err.status), req);
      }
      // The reference ties what the writer sees to this log line, so a report can be traced without logging any user text.
      const ref = crypto.randomUUID().slice(0, 8);
      logError("unhandled_error", err, { ref });
      return withCors(json({ error: unexpectedFaultMessage(ref), code: "server_error", ref }, 500), req);
    }
  };
}
