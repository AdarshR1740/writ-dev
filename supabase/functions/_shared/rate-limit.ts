// A per-person limit on calls to the functions. Every function checks who is calling first (requireUser), and the limit is
// counted on that checked id, never on a header the caller could change. The count is kept in memory by each running copy of
// the function, so it is a brake on a loop or a runaway script, not an exact meter. (When many different people are counted at
// once the map drops the oldest, so a heavy user's count can restart early.) (The same class is in mcp-server/src/rate-limit.ts,
// because the two run in different places and cannot share a file.)

/** A small in-memory limiter: at most `limit` hits per `windowMs` for each key. It resets when the function restarts. */
export class RateLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>();
  private lastSweep = 0;
  constructor(private limit: number, private windowMs: number, private maxKeys = 5000) {}

  /** Count one hit for the key. `ok` is false once the key is over its limit; `retryAfterSec` says when to try again. */
  hit(key: string, now = Date.now()): { ok: boolean; retryAfterSec: number } {
    const cur = this.hits.get(key);
    if (!cur || cur.resetAt <= now) {
      if (!cur && this.hits.size >= this.maxKeys) this.makeRoom(now);
      this.hits.delete(key);
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
      return { ok: true, retryAfterSec: 0 };
    }
    cur.count += 1;
    return { ok: cur.count <= this.limit, retryAfterSec: Math.max(1, Math.ceil((cur.resetAt - now) / 1000)) };
  }

  /** Called when the map is full: drop expired keys (at most once per window), then the oldest key. */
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

/** Calls a person may make in a minute. Far above normal use (a step is a few calls). USER_CALLS_PER_MINUTE=0 turns it off. */
const DEFAULT_PER_MINUTE = 120;

function perMinute(): number {
  const raw = Deno.env.get("USER_CALLS_PER_MINUTE");
  const n = raw === undefined || raw === "" ? DEFAULT_PER_MINUTE : Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : DEFAULT_PER_MINUTE;
}

let shared: { limit: number; limiter: RateLimiter } | null = null;

/** Counts one call for this checked user id. Returns how many seconds to wait when the person is over the limit, else 0. */
export function checkUserLimit(userId: string, now = Date.now()): number {
  const limit = perMinute();
  if (limit === 0) return 0;
  if (!shared || shared.limit !== limit) shared = { limit, limiter: new RateLimiter(limit, 60_000) };
  const r = shared.limiter.hit(userId, now);
  return r.ok ? 0 : r.retryAfterSec;
}
