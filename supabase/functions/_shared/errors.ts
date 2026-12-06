/**
 * The one error format every edge function answers with: `{ error, code, field? }`.
 * `error` is the text the writer reads (it stays under this name so older readers keep working). `code` is a short fixed word a
 * program can act on. `field` names the request field that was wrong, when there is one. See docs/reference/ for the full list.
 */

export type ErrorCode =
  | "invalid_input"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "method_not_allowed"
  | "conflict"
  | "too_large"
  | "rate_limited"
  | "model_failed"
  | "upstream_failed"
  | "server_error"
  | "edit_locked"
  | "unknown_task";

/** The code to use when the thrower did not name one: it follows from the HTTP status. */
export function codeForStatus(status: number): ErrorCode {
  switch (status) {
    case 401: return "unauthorized";
    case 403: return "forbidden";
    case 404: return "not_found";
    case 405: return "method_not_allowed";
    case 409: return "conflict";
    case 413: return "too_large";
    case 422: return "model_failed";
    case 429: return "rate_limited";
    case 502: return "upstream_failed";
    default: return status >= 500 ? "server_error" : "invalid_input";
  }
}

/** An error whose message is safe to show the user. */
export class UserError extends Error {
  /**
   * `extra` is sent back beside the message. It may carry `code` (to be more exact than the status gives, for example
   * `edit_locked`), `field`, and anything else the caller needs (an edit-lock refusal carries the AI's unsaved result).
   */
  constructor(message: string, public status = 400, public extra?: Record<string, unknown>) {
    super(message);
  }
}

/** What the writer reads when the server hit a fault nobody planned for: what happened, what to do, and what to quote. */
export const unexpectedFaultMessage = (ref: string) =>
  `This step stopped on an unexpected fault in Writ, so nothing more was done. Wait a minute and run it again. If it keeps failing, tell your admin and quote reference ${ref}.`;

/** The JSON body for an error answer. A `code` in `extra` wins over the one the status gives. */
export function errorBody(err: UserError): Record<string, unknown> {
  const { code, ...rest } = err.extra ?? {};
  return { error: err.message, code: typeof code === "string" ? code : codeForStatus(err.status), ...rest };
}
