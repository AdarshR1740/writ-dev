/** A small in-memory limiter: at most `limit` hits per `windowMs` for each key. It resets when the service restarts. */
export class RateLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>();
  private lastSweep = 0;
  constructor(private limit: number, private windowMs: number, private maxKeys = 5000) {}

  /** Count one hit for the key. `ok` is false once the key is over its limit; `retryAfterSec` says when to try again. */
  hit(key: string, now = Date.now()): { ok: boolean; retryAfterSec: number } {
    const cur = this.hits.get(key);
    if (!cur || cur.resetAt <= now) {
      if (!cur && this.hits.size >= this.maxKeys) this.makeRoom(now);
      this.hits.delete(key); // re-insert so Map order follows the newest window
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
      return { ok: true, retryAfterSec: 0 };
    }
    cur.count += 1;
    return { ok: cur.count <= this.limit, retryAfterSec: Math.max(1, Math.ceil((cur.resetAt - now) / 1000)) };
  }

  /** Called when the map is full. Drop expired keys (at most once per window), then the oldest key, so the map never grows past maxKeys. */
  private makeRoom(now: number) {
    if (now - this.lastSweep >= this.windowMs) {
      this.lastSweep = now;
      for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k);
    }
    while (this.hits.size >= this.maxKeys) {
      const oldest = this.hits.keys().next().value;
      if (oldest === undefined) break;
      this.hits.delete(oldest);
    }
  }
}

/**
 * The caller's address. Writ's server listens on 127.0.0.1 behind Caddy, which puts the real client address at the end of
 * X-Forwarded-For. Only the last entry is trusted: earlier ones can be set by the caller.
 */
export function clientIp(forwardedFor: string | string[] | undefined, socketAddress: string | undefined): string {
  const raw = Array.isArray(forwardedFor) ? forwardedFor.join(",") : forwardedFor;
  const last = raw?.split(",").map((s) => s.trim()).filter(Boolean).pop();
  return last || socketAddress || "unknown";
}
