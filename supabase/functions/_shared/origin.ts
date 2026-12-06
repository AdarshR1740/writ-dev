// Which browser origins may call the edge functions.

export const DEFAULT_ALLOWED_ORIGINS = [
  "https://writ-v1.duckdns.org",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
];

/** Read the allow-list from a comma-separated value (the ALLOWED_ORIGINS setting), else the defaults. */
export function parseAllowedOrigins(value: string | undefined | null): string[] {
  const list = (value ?? "").split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
  return list.length ? list : DEFAULT_ALLOWED_ORIGINS;
}

/** The origin to echo back, or null when the request's origin is not allowed (or there is none). */
export function allowedOrigin(origin: string | null, allowed: string[]): string | null {
  if (!origin) return null;
  return allowed.includes(origin) ? origin : null;
}
