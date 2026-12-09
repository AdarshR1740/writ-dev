// One JSON line per event. Never log user text, emails, tokens or whole error objects.

/** What stands in for a database error's message, which can quote the value that was refused (a bad id, a duplicate email). */
export const DB_MESSAGE_HIDDEN = "(database error: message not logged)";

/** A Postgres error code (such as 23505 or 22P02) or a PostgREST one (PGRST116). P0001, raised by our own functions, is not one. */
const DATABASE_CODE = /^(PGRST\d+|[0-9][0-9A-Z]{4}|HV[0-9A-Z]{3}|F0[0-9A-Z]{3}|P0(?!001)[0-9A-Z]{3}|XX000)$/;

/** A short, safe description of an error: its kind, a code if it has one, and a cut-down message (none for a database error). */
export function errorInfo(err: unknown): { name: string; code?: string; message: string } {
  const e = (err && typeof err === "object" ? err : {}) as { code?: unknown; message?: unknown; name?: unknown };
  const code = typeof e.code === "string" || typeof e.code === "number" ? String(e.code) : undefined;
  const name = err instanceof Error ? err.name : "Error";
  // Only a text code can be a database code; a number (an exit code, an HTTP status) never is.
  const message = typeof e.code === "string" && DATABASE_CODE.test(e.code)
    ? DB_MESSAGE_HIDDEN
    : err instanceof Error ? err.message.slice(0, 200)
    : err && typeof err === "object" ? String(e.message ?? "").slice(0, 200)
    : String(err).slice(0, 200);
  return { name, ...(code ? { code } : {}), message };
}

export function logEvent(event: string, fields: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ t: new Date().toISOString(), event, ...fields }));
}

export function logError(event: string, err: unknown, fields: Record<string, unknown> = {}): void {
  console.error(JSON.stringify({ t: new Date().toISOString(), event, ...fields, error: errorInfo(err) }));
}
