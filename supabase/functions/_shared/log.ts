// One JSON line per event. Never log user text, emails, tokens or whole error objects.

/** A short, safe description of an error: its kind, a code if it has one, and a cut-down message. */
export function errorInfo(err: unknown): { name: string; code?: string; message: string } {
  if (err instanceof Error) {
    const code = (err as { code?: unknown }).code;
    return {
      name: err.name,
      ...(typeof code === "string" || typeof code === "number" ? { code: String(code) } : {}),
      message: err.message.slice(0, 200),
    };
  }
  if (err && typeof err === "object") {
    const e = err as { code?: unknown; message?: unknown };
    return {
      name: "Error",
      ...(typeof e.code === "string" || typeof e.code === "number" ? { code: String(e.code) } : {}),
      message: String(e.message ?? "").slice(0, 200),
    };
  }
  return { name: "Error", message: String(err).slice(0, 200) };
}

export function logEvent(event: string, fields: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ t: new Date().toISOString(), event, ...fields }));
}

export function logError(event: string, err: unknown, fields: Record<string, unknown> = {}): void {
  console.error(JSON.stringify({ t: new Date().toISOString(), event, ...fields, error: errorInfo(err) }));
}
