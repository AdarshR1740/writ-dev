// Run with: deno test --allow-env supabase/functions/_shared/
import assert from "node:assert/strict";
import { checkUserLimit, RateLimiter } from "./rate-limit.ts";

function withLimit(value: string | undefined, fn: () => void) {
  const before = Deno.env.get("USER_CALLS_PER_MINUTE");
  value === undefined ? Deno.env.delete("USER_CALLS_PER_MINUTE") : Deno.env.set("USER_CALLS_PER_MINUTE", value);
  try { fn(); } finally { before === undefined ? Deno.env.delete("USER_CALLS_PER_MINUTE") : Deno.env.set("USER_CALLS_PER_MINUTE", before); }
}

Deno.test("RateLimiter: allows the limit, then refuses until the window ends", () => {
  const l = new RateLimiter(2, 1000);
  assert.equal(l.hit("a", 0).ok, true);
  assert.equal(l.hit("a", 10).ok, true);
  const third = l.hit("a", 20);
  assert.equal(third.ok, false);
  assert.equal(third.retryAfterSec, 1);
  assert.equal(l.hit("a", 1000).ok, true);
});

Deno.test("RateLimiter: each key counts alone, and the map stays under its cap", () => {
  const l = new RateLimiter(1, 1000, 3);
  assert.equal(l.hit("a", 0).ok, true);
  assert.equal(l.hit("b", 0).ok, true);
  for (const k of ["c", "d", "e", "f"]) l.hit(k, 1);
  // @ts-ignore reading the private map to check the cap
  assert.ok(l.hits.size <= 3);
});

Deno.test("checkUserLimit: a person over the limit gets a wait time, another person does not", () => {
  withLimit("3", () => {
    for (let i = 0; i < 3; i++) assert.equal(checkUserLimit("user-1", 5000), 0);
    assert.ok(checkUserLimit("user-1", 5001) > 0);
    assert.equal(checkUserLimit("user-2", 5001), 0);
  });
});

Deno.test("checkUserLimit: USER_CALLS_PER_MINUTE=0 turns it off, and a bad value falls back to the default", () => {
  withLimit("0", () => { for (let i = 0; i < 500; i++) assert.equal(checkUserLimit("user-3", 9000), 0); });
  withLimit("abc", () => { for (let i = 0; i < 100; i++) assert.equal(checkUserLimit("user-4", 9000), 0); });
});
