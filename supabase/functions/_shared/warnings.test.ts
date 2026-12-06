// Run with: deno test --allow-env supabase/functions/_shared/
import assert from "node:assert/strict";
import { addWarning, attachWarnings, collectWarnings, retryOnce } from "./warnings.ts";

Deno.test("retryOnce: a call that works the first time runs once", async () => {
  let calls = 0;
  const r = await retryOnce(() => Promise.resolve((calls++, { error: null as unknown })), 1);
  assert.equal(calls, 1);
  assert.equal(r.error, null);
});

Deno.test("retryOnce: a short fault is cleared by the second try", async () => {
  let calls = 0;
  const r = await retryOnce(() => Promise.resolve({ error: ++calls === 1 ? new Error("dropped") : null }), 1);
  assert.equal(calls, 2);
  assert.equal(r.error, null);
});

Deno.test("retryOnce: a second failure is returned, not thrown, after exactly two tries", async () => {
  let calls = 0;
  const r = await retryOnce(() => Promise.resolve({ error: (calls++, new Error("down")) }), 1);
  assert.equal(calls, 2);
  assert.equal((r.error as Error).message, "down");
});

Deno.test("retryOnce: a call that throws counts as a failure", async () => {
  let calls = 0;
  const r = await retryOnce(() => (calls++, Promise.reject(new Error("boom"))) as Promise<{ error: unknown }>, 1);
  assert.equal(calls, 2);
  assert.equal((r.error as Error).message, "boom");
});

Deno.test("warnings: collected per request, repeats dropped, nothing outside a request", async () => {
  addWarning({ code: "x", message: "outside a request is ignored" });
  const { result, warnings } = await collectWarnings(async () => {
    addWarning({ code: "a", message: "one" });
    addWarning({ code: "a", message: "one" });
    await Promise.resolve();
    addWarning({ code: "b", message: "two" });
    return 7;
  });
  assert.equal(result, 7);
  assert.deepEqual(warnings.map((w) => w.code), ["a", "b"]);
  const other = await collectWarnings(() => Promise.resolve(1));
  assert.deepEqual(other.warnings, []);
});

Deno.test("attachWarnings: adds a warnings list to a successful JSON object only", async () => {
  const w = [{ code: "a", message: "one" }];
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  assert.deepEqual(await (await attachWarnings(json({ ok: true }), w)).json(), { ok: true, warnings: w });
  assert.deepEqual(await (await attachWarnings(json({ ok: true }), [])).json(), { ok: true });
  assert.deepEqual(await (await attachWarnings(json({ error: "x" }, 400), w)).json(), { error: "x" });
  assert.deepEqual(await (await attachWarnings(json([1, 2]), w)).json(), [1, 2]);
  assert.equal(await (await attachWarnings(new Response("ok"), w)).text(), "ok");
});
