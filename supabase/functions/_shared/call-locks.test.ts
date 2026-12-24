// Run with: deno test --allow-env supabase/functions/_shared/
import assert from "node:assert/strict";

// `supabase.ts` makes its client when it loads, so the settings are put in place first.
Deno.env.set("SUPABASE_URL", "http://127.0.0.1:1");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-key");
const { admin } = await import("./supabase.ts");
const { UserError } = await import("./cors.ts");
const { aiLockPlan, assertStillHeld, callLockScope, clientOf, takeCallLocks } = await import("./call-locks.ts");

type Call = { fn: string; args: Record<string, unknown> };
type Reply = { data?: unknown; error?: { code?: string; message?: string } | null };

/** Stands in for `admin.rpc`: records each call and answers from a table of replies by function name. */
function fakeRpc(replies: Record<string, Reply | ((args: Record<string, unknown>) => Reply)>) {
  const calls: Call[] = [];
  (admin as unknown as { rpc: unknown }).rpc = (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args });
    const r = replies[fn];
    const reply = typeof r === "function" ? r(args) : r ?? { data: null, error: null };
    return Promise.resolve({ data: reply.data ?? null, error: reply.error ?? null });
  };
  return calls;
}

Deno.test("clientOf: uses the client the page sent, trimmed and cut to 120 characters", () => {
  assert.equal(clientOf({ client: "  web-abc  " }), "web-abc");
  assert.equal(clientOf({ client: "x".repeat(200) }).length, 120);
});

Deno.test("clientOf: a caller with no client still gets one of its own each time", () => {
  const a = clientOf({});
  const b = clientOf({ client: 5 });
  assert.match(a, /^fn-/);
  assert.notEqual(a, b);
  assert.match(clientOf({ client: "   " }), /^fn-/);
});

Deno.test("takeCallLocks: must run inside callLockScope", async () => {
  fakeRpc({});
  await assert.rejects(takeCallLocks("u1", "c1", "p1", [{ scope: "outline" }]), /inside callLockScope/);
});

Deno.test("callLockScope: takes the lock, and lets it go when the work ends", async () => {
  const calls = fakeRpc({ call_lock_acquire: { data: { ok: true, token: "t1" } } });
  const out = await callLockScope(async () => {
    await takeCallLocks("u1", "c1", "p1", [{ scope: "section", sectionId: "s1" }]);
    return "done";
  });
  assert.equal(out, "done");
  assert.deepEqual(calls.map((c) => c.fn), ["call_lock_acquire", "call_lock_release"]);
  assert.deepEqual(calls[0].args, { target_piece: "p1", lock_scope: "section", target_section: "s1", client: "c1", for_user: "u1", lease_seconds: 300 });
  assert.deepEqual(calls[1].args, { target_piece: "p1", lock_scope: "section", target_section: "s1", client: "c1", lock_token: "t1" });
});

Deno.test("callLockScope: lets go of the lock when the work throws, and passes the error on", async () => {
  const calls = fakeRpc({ call_lock_acquire: { data: { ok: true, token: "t1" } } });
  await assert.rejects(
    callLockScope(async () => {
      await takeCallLocks("u1", "c1", "p1", [{ scope: "outline" }]);
      throw new Error("model failed");
    }),
    /model failed/,
  );
  assert.equal(calls.filter((c) => c.fn === "call_lock_release").length, 1);
});

Deno.test("callLockScope: a scope other than section sends no section id, and a section with none sends null", async () => {
  const calls = fakeRpc({ call_lock_acquire: { data: { ok: true, token: "t" } } });
  await callLockScope(() => takeCallLocks("u1", "c1", "p1", [{ scope: "outline", sectionId: "ignored" }, { scope: "section" }]));
  const acquires = calls.filter((c) => c.fn === "call_lock_acquire");
  assert.equal(acquires[0].args.target_section, null);
  assert.equal(acquires[1].args.target_section, null);
});

Deno.test("callLockScope: a lock the tab already held (no token) is counted but nothing is released for it", async () => {
  const calls = fakeRpc({ call_lock_acquire: { data: { ok: true } } });
  await callLockScope(() => takeCallLocks("u1", "c1", "p1", [{ scope: "outline" }]));
  assert.deepEqual(calls.map((c) => c.fn), ["call_lock_acquire"]);
});

Deno.test("callLockScope: a release that fails is logged, not thrown", async () => {
  fakeRpc({ call_lock_acquire: { data: { ok: true, token: "t" } }, call_lock_release: { error: { message: "db down" } } });
  const out = await callLockScope(async () => {
    await takeCallLocks("u1", "c1", "p1", [{ scope: "outline" }]);
    return 42;
  });
  assert.equal(out, 42);
});

Deno.test("takeCallLocks: another holder gives 409 edit_locked, naming who and the part", async () => {
  fakeRpc({ call_lock_acquire: { data: { ok: false, holder_label: "Priya", since: "2026-03-05T14:07:00Z" } } });
  await assert.rejects(
    callLockScope(() => takeCallLocks("u1", "c1", "p1", [{ scope: "research" }])),
    (e) => e instanceof UserError && e.status === 409 && e.extra?.code === "edit_locked" &&
      /Priya is editing the research in Writ \(since 14:07 UTC\)\. Nothing was changed/.test(e.message),
  );
});

Deno.test("takeCallLocks: a refusal with no name says 'Someone', and no time when it is unknown", async () => {
  fakeRpc({ call_lock_acquire: { data: { ok: false } } });
  await assert.rejects(
    callLockScope(() => takeCallLocks("u1", "c1", "p1", [{ scope: "final" }])),
    (e) => e instanceof Error && /^Someone is editing the final checks and sign-off in Writ\. Nothing/.test(e.message),
  );
});

Deno.test("takeCallLocks: stops at the first refusal, and releases what it already took", async () => {
  let n = 0;
  const calls = fakeRpc({ call_lock_acquire: () => (++n === 1 ? { data: { ok: true, token: "t1" } } : { data: { ok: false, holder_label: "Sam" } }) });
  await assert.rejects(callLockScope(() => takeCallLocks("u1", "c1", "p1", [{ scope: "outline" }, { scope: "research" }, { scope: "final" }])));
  assert.equal(calls.filter((c) => c.fn === "call_lock_acquire").length, 2);
  assert.equal(calls.filter((c) => c.fn === "call_lock_release").length, 1);
});

Deno.test("takeCallLocks: 'piece not found' is a 404 for the writer; any other error is thrown as it is", async () => {
  fakeRpc({ call_lock_acquire: { error: { message: "piece not found" } } });
  await assert.rejects(callLockScope(() => takeCallLocks("u1", "c1", "p1", [{ scope: "outline" }])), (e) => e instanceof UserError && e.status === 404);
  fakeRpc({ call_lock_acquire: { error: { code: "XX000", message: "boom" } } });
  await assert.rejects(callLockScope(() => takeCallLocks("u1", "c1", "p1", [{ scope: "outline" }])), (e) => !(e instanceof UserError) && /boom/.test((e as Error).message));
});

Deno.test("takeCallLocks: a database without the lock functions behaves as before (no lock, no error)", async () => {
  for (const error of [{ code: "PGRST202", message: "x" }, { code: "42883", message: "x" }, { message: "function call_lock_acquire does not exist" }]) {
    const calls = fakeRpc({ call_lock_acquire: { error } });
    await callLockScope(() => takeCallLocks("u1", "c1", "p1", [{ scope: "outline" }]));
    assert.deepEqual(calls.map((c) => c.fn), ["call_lock_acquire"]);
  }
});

Deno.test("assertStillHeld: outside a lock scope it does nothing", async () => {
  const calls = fakeRpc({});
  await assertStillHeld({ text: "x" });
  assert.equal(calls.length, 0);
});

Deno.test("assertStillHeld: passes while every lock is still held", async () => {
  const calls = fakeRpc({ call_lock_acquire: { data: { ok: true, token: "t" } }, call_lock_check: { data: { ok: true } } });
  await callLockScope(async () => {
    await takeCallLocks("u1", "c1", "p1", [{ scope: "outline" }]);
    await assertStillHeld({ text: "x" });
  });
  assert.equal(calls.filter((c) => c.fn === "call_lock_check").length, 1);
});

Deno.test("assertStillHeld: after a takeover it writes nothing and sends the AI's result back with the refusal", async () => {
  fakeRpc({
    call_lock_acquire: { data: { ok: true, token: "t" } },
    call_lock_check: { data: { ok: false, holder_label: "Priya", since: "2026-03-05T09:30:00Z" } },
  });
  await assert.rejects(
    callLockScope(async () => {
      await takeCallLocks("u1", "c1", "p1", [{ scope: "section", sectionId: "s1" }]);
      await assertStillHeld({ text: "The drafted section." });
    }),
    (e) => e instanceof UserError && e.status === 409 && e.extra?.code === "edit_locked" &&
      /Priya took over this section while this was running \(since 09:30 UTC\), so the result was not saved/.test(e.message) &&
      (e.extra?.unsaved as { text: string }).text === "The drafted section.",
  );
});

Deno.test("assertStillHeld: with nothing to return, `unsaved` is null; a failed check does not block the save", async () => {
  fakeRpc({ call_lock_acquire: { data: { ok: true, token: "t" } }, call_lock_check: { data: { ok: false } } });
  await assert.rejects(
    callLockScope(async () => {
      await takeCallLocks("u1", "c1", "p1", [{ scope: "outline" }]);
      await assertStillHeld();
    }),
    (e) => e instanceof UserError && e.extra?.unsaved === null,
  );
  fakeRpc({ call_lock_acquire: { data: { ok: true, token: "t" } }, call_lock_check: { error: { message: "db down" } } });
  await callLockScope(async () => {
    await takeCallLocks("u1", "c1", "p1", [{ scope: "outline" }]);
    await assertStillHeld({ text: "x" });
  });
});

/** Stands in for `admin.from("piece_sections").select().eq().maybeSingle()`. */
function fakeSections(rows: Record<string, string>) {
  (admin as unknown as { from: unknown }).from = () => {
    let id = "";
    const q = { select: () => q, eq: (_c: string, v: string) => ((id = v), q), maybeSingle: () => Promise.resolve({ data: rows[id] ? { piece_id: rows[id] } : null }) };
    return q;
  };
}

Deno.test("aiLockPlan: tasks that only propose need no lock", async () => {
  assert.equal(await aiLockPlan("suggest_outline", { piece_id: "p1" }), null);
  assert.equal(await aiLockPlan("", {}), null);
});

Deno.test("aiLockPlan: outline tasks lock the outline", async () => {
  for (const task of ["analysis", "analysis_verify", "alignment_check", "seo_geo_verify"]) {
    assert.deepEqual(await aiLockPlan(task, { piece_id: "p1" }), { pieceId: "p1", needs: [{ scope: "outline" }] }, task);
  }
});

Deno.test("aiLockPlan: seo_geo_check locks the final step when asked for it, the outline otherwise", async () => {
  assert.deepEqual((await aiLockPlan("seo_geo_check", { piece_id: "p1", scope: "final" }))?.needs, [{ scope: "final" }]);
  assert.deepEqual((await aiLockPlan("seo_geo_check", { piece_id: "p1" }))?.needs, [{ scope: "outline" }]);
});

Deno.test("aiLockPlan: section tasks lock the section; section_points also locks the research", async () => {
  for (const task of ["section_draft", "grammar_check", "fact_check", "prose_check", "seo_fix_apply"]) {
    assert.deepEqual((await aiLockPlan(task, { piece_id: "p1", section_id: "s1" }))?.needs, [{ scope: "section", sectionId: "s1" }], task);
  }
  assert.deepEqual((await aiLockPlan("section_points", { piece_id: "p1", section_id: "s1" }))?.needs, [{ scope: "section", sectionId: "s1" }, { scope: "research" }]);
});

Deno.test("aiLockPlan: a section task without a section id has no plan", async () => {
  assert.equal(await aiLockPlan("section_draft", { piece_id: "p1" }), null);
});

Deno.test("aiLockPlan: contract_check locks the section when one is given, else the final step", async () => {
  assert.deepEqual((await aiLockPlan("contract_check", { piece_id: "p1", section_id: "s1" }))?.needs, [{ scope: "section", sectionId: "s1" }]);
  assert.deepEqual((await aiLockPlan("contract_check", { piece_id: "p1" }))?.needs, [{ scope: "final" }]);
});

Deno.test("aiLockPlan: finds the piece from the section when the request names no piece, or none at all", async () => {
  fakeSections({ s1: "p9" });
  assert.equal((await aiLockPlan("section_draft", { section_id: "s1" }))?.pieceId, "p9");
  assert.equal(await aiLockPlan("section_draft", { section_id: "unknown" }), null);
  assert.equal(await aiLockPlan("analysis", {}), null);
});
