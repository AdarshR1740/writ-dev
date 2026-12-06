import { describe, expect, it } from "vitest";
import { clientIp, RateLimiter } from "./rate-limit.js";

describe("RateLimiter", () => {
  it("allows the limit, blocks after it, and says when to retry", () => {
    const rl = new RateLimiter(3, 60_000);
    for (let i = 0; i < 3; i++) expect(rl.hit("a", 1000).ok).toBe(true);
    const blocked = rl.hit("a", 1000);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSec).toBe(60);
    expect(rl.hit("a", 31_000).retryAfterSec).toBe(30);
  });

  it("keeps keys apart and starts a new window after the old one ends", () => {
    const rl = new RateLimiter(1, 1000);
    expect(rl.hit("a", 0).ok).toBe(true);
    expect(rl.hit("a", 500).ok).toBe(false);
    expect(rl.hit("b", 500).ok).toBe(true);
    expect(rl.hit("a", 1000).ok).toBe(true);
  });

  it("forgets old keys when the table grows", () => {
    const rl = new RateLimiter(1, 1000);
    for (let i = 0; i < 5001; i++) rl.hit(`k${i}`, 0);
    expect(rl.hit("new", 5000).ok).toBe(true);
    expect(rl.hit("k0", 5000).ok).toBe(true); // its window ended, so it started fresh
  });
});

describe("clientIp", () => {
  it("trusts only the last X-Forwarded-For entry", () => {
    expect(clientIp("6.6.6.6, 203.0.113.9", "172.17.0.1")).toBe("203.0.113.9");
    expect(clientIp(["6.6.6.6", "203.0.113.9"], undefined)).toBe("203.0.113.9");
  });
  it("falls back to the socket address, then unknown", () => {
    expect(clientIp(undefined, "10.0.0.5")).toBe("10.0.0.5");
    expect(clientIp(undefined, undefined)).toBe("unknown");
    expect(clientIp(" , ", "10.0.0.5")).toBe("10.0.0.5");
  });
});

describe("RateLimiter map size", () => {
  it("never holds more than maxKeys keys, and still limits a key it keeps", () => {
    const rl = new RateLimiter(2, 60_000, 3);
    for (let i = 0; i < 20; i++) rl.hit(`ip-${i}`, 1000 + i);
    expect((rl as unknown as { hits: Map<string, unknown> }).hits.size).toBeLessThanOrEqual(3);
    expect(rl.hit("ip-19", 1100).ok).toBe(true);
    expect(rl.hit("ip-19", 1101).ok).toBe(false);
  });
});
