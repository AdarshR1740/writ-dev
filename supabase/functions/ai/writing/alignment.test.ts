// The outline's alignment check. Spec: docs/specs/outline-redesign.md, criteria 28 to 39.
// Run with: deno test --allow-env --allow-net=127.0.0.1,192.0.2.1 --allow-read=supabase/functions supabase/functions/ai/writing/
import assert from "node:assert/strict";
import { arg, asked, call, jsonResponse, loadHandler, PIECE, post, signIn, stubPublicNet, useFakeDb, USER } from "../../_shared/test-harness.ts";
import { openaiReply, type WorldOptions, world } from "../../_shared/test-world.ts";
import { alignmentResult, type RawAlignment } from "./alignment.ts";

const handler = await loadHandler(new URL("../index.ts", import.meta.url).href);

const BASIS = { outline: "outline-1", scope: "scope-1" };
const SECTIONS = [
  { id: "s1", position: 1, level: 2, heading: "Why monthly plans fail", purpose: "Shows the cost of waiting", expectation_ids: ["e1"] },
  { id: "s1a", position: 2, level: 3, heading: "Late orders", purpose: "", expectation_ids: [] },
  { id: "s2", position: 3, level: 2, heading: "Run a weekly cycle", purpose: "", expectation_ids: [] },
];
const CONTRACT = { core_question: "Why plan weekly?", expectations: [{ id: "e1", text: "What waiting costs" }, { id: "e2", text: "Who should own it" }] };
const FULL = { stage: "outline", goal: "Book demos", audience_notes: "Ops leads", recipe: { outline: { mode: "free" }, contract: { mode: "full" } } };
const RAW: RawAlignment = {
  core_question: { status: "answered", text: "\"Why monthly plans fail\" answers it." },
  problems: [], verdict: "matches",
};
const problem = (section: number, title = "Title", text = "Text.") => ({ section, title, text });

async function run(opts: WorldOptions & { sections?: unknown[]; contract?: unknown; reply?: unknown; body?: Record<string, unknown> } = {}) {
  signIn(USER);
  const { sections = SECTIONS, contract = CONTRACT, reply = RAW, body = {}, ...rest } = opts;
  const w = await world({
    provider: "openai", ...rest, piece: { ...FULL, ...(rest.piece ?? {}) },
    rpc: { outline_basis: { data: BASIS }, ...(rest.rpc ?? {}) },
    tables: { piece_sections: sections, piece_contracts: contract as object, ...(rest.tables ?? {}) },
  });
  const log = useFakeDb(w.answer, w.rpc);
  let queriesBeforeModel = 0;
  const net = stubPublicNet(() => {
    queriesBeforeModel = log.length;
    return openaiReply(JSON.stringify(reply));
  });
  try {
    const r = await call(handler, post({ task: "alignment_check", piece_id: PIECE, client: "tab-1", ...body }));
    const sent = net.calls.map((c) => JSON.parse(String(c.init?.body ?? "{}")));
    const user = String(sent[0]?.input?.[1]?.content ?? "");
    return { r, w, log, user, system: String(sent[0]?.input?.[0]?.content ?? ""), sent, before: log.slice(0, queriesBeforeModel), calls: net.calls.length };
  } finally {
    net.restore();
  }
}
const saved = (x: Awaited<ReturnType<typeof run>>) => x.w.wrote("pieces", "update").map((u) => u.row as Record<string, unknown>);

// --- the rule for the verdict (criterion 30) ---

const build = (raw: Partial<RawAlignment>, question = true) =>
  alignmentResult({ ...RAW, ...raw }, { sectionIds: ["s1", "s2"], question, skipped: [], basis: BASIS });

Deno.test("alignment: no problems and an answered core question is always 'matches', whatever the AI said", () => {
  for (const verdict of ["matches", "mostly", "pulls_away"] as const) assert.equal(build({ verdict }).verdict, "matches", verdict);
});

Deno.test("alignment: with a problem, or a core question that is not answered, it is never 'matches'", () => {
  assert.equal(build({ problems: [problem(1)] }).verdict, "mostly");
  assert.equal(build({ problems: [problem(1)], verdict: "pulls_away" }).verdict, "pulls_away");
  for (const status of ["partly", "not_answered"] as const) {
    assert.equal(build({ core_question: { status, text: "x" } }).verdict, "mostly", status);
  }
});

Deno.test("alignment: with no core question, only the problems count, and an answer the AI gave anyway is dropped", () => {
  const r = build({ core_question: { status: "not_answered", text: "x" } }, false);
  assert.equal(r.core_question, null);
  assert.equal(r.verdict, "matches");
});

Deno.test("alignment: a core question the AI did not judge is an error, not a pass", () => {
  assert.throws(() => build({ core_question: undefined }), /incomplete answer/);
  assert.throws(() => build({ core_question: { status: "maybe" as "partly", text: "x" } }), /incomplete answer/);
  assert.throws(() => build({ core_question: { status: "partly", text: " " } }), /incomplete answer/);
});

// --- the problems (criteria 32 and 39) ---

Deno.test("alignment: problems keep the section's id, not its number; unknown sections and empty entries are dropped", () => {
  const r = build({ problems: [problem(2, " Off topic ", " It moves away. "), problem(3), problem(0), problem(1.5), problem(1, "", "x"), problem(1, "x", " ")] });
  assert.deepEqual(r.problems, [{ section_id: "s2", title: "Off topic", text: "It moves away." }]);
});

Deno.test("alignment: an entry that is not in the asked shape is dropped, not a crash", () => {
  const odd = [null, "x", { section: 1 }, { section: 1, title: 7, text: "Text." }] as unknown as RawAlignment["problems"];
  assert.deepEqual(build({ problems: [...odd, problem(1)] }).problems, [{ section_id: "s1", title: "Title", text: "Text." }]);
  for (const raw of [null, "text", {}, { problems: "none" }]) {
    assert.throws(() => alignmentResult(raw as unknown as RawAlignment, { sectionIds: ["s1"], question: false, skipped: [], basis: BASIS }), /incomplete answer/);
  }
});

Deno.test("alignment: at most 6 problems, counted after the unknown ones are dropped", () => {
  const r = build({ problems: [problem(9), ...Array.from({ length: 8 }, (_, i) => problem(1, `T${i}`))] });
  assert.deepEqual(r.problems.map((p) => p.title), ["T0", "T1", "T2", "T3", "T4", "T5"]);
});

Deno.test("alignment: when every problem was about an unknown section, nothing is left to look at", () => {
  assert.equal(build({ problems: [problem(9)], verdict: "pulls_away" }).verdict, "matches");
});

// --- what is saved (criteria 36, 38) ---

Deno.test("alignment: saves only its own column, with the fingerprints, and returns the same result", async () => {
  const x = await run({ reply: { ...RAW, problems: [problem(2)], verdict: "mostly" } });
  assert.equal(x.r.status, 200, JSON.stringify(x.r.body));
  assert.deepEqual(saved(x).map((row) => Object.keys(row)), [["outline_alignment"]]);
  const row = saved(x)[0].outline_alignment as Record<string, unknown>;
  assert.deepEqual({ ...row, checked_at: null }, {
    checked_at: null, verdict: "mostly", core_question: RAW.core_question,
    problems: [{ section_id: "s2", title: "Title", text: "Text." }], skipped: [], basis: BASIS,
  });
  assert.ok(!Number.isNaN(Date.parse(String(row.checked_at))));
  assert.deepEqual(x.r.body.alignment, row);
  // The outline, the scope and the research are never written.
  assert.deepEqual([...new Set(x.w.writes.map((w) => w.table))].sort(), ["piece_events", "pieces", "usage_events"]);
  assert.ok(asked(x.w.wrote("pieces", "update")[0].query, "eq", "id", PIECE));
});

Deno.test("alignment: the fingerprints are taken before the piece, the scope and the sections are read, and before the AI starts", async () => {
  const x = await run();
  const at = (table: string, from = 0) => x.before.findIndex((q, i) => i >= from && q.table === table);
  const basis = at("rpc:outline_basis");
  assert.ok(basis >= 0);
  assert.deepEqual(arg(x.before[basis], "rpc"), [{ target_piece: PIECE }]);
  assert.ok(at("pieces", basis) > basis, "the piece is read again after the fingerprints");
  assert.equal(at("piece_contracts"), at("piece_contracts", basis));
  assert.equal(at("piece_sections"), at("piece_sections", basis));
  assert.equal(x.log.filter((q) => q.table === "rpc:outline_basis").length, 1);
});

Deno.test("alignment: when the fingerprints cannot be read, the check stops before the AI", async () => {
  const x = await run({ rpc: { outline_basis: { error: { message: "down" } } } });
  assert.notEqual(x.r.status, 200);
  assert.equal(x.calls, 0);
});

Deno.test("alignment: an AI failure keeps the last result", async () => {
  const x = await run({ reply: "not an object" });
  assert.notEqual(x.r.status, 200);
  assert.equal(saved(x).length, 0);
});

// --- who may run it, and when (criterion 28) ---

Deno.test("alignment: takes the outline lock before the AI, from the caller's tab", async () => {
  const x = await run();
  const lock = x.before.find((q) => q.table === "rpc:call_lock_acquire");
  const args = arg(lock!, "rpc")![0] as Record<string, unknown>;
  assert.equal(args.lock_scope, "outline");
  assert.equal(args.client, "tab-1");
  assert.equal(args.for_user, USER.id);
});

Deno.test("alignment: when someone takes over while it runs, nothing is saved and the result is handed back", async () => {
  const x = await run({ rpc: { call_lock_check: { data: { ok: false, holder_label: "Priya" } } } });
  assert.equal(x.r.status, 409);
  assert.equal(x.r.body.code, "edit_locked");
  assert.deepEqual(x.r.body.unsaved, RAW);
  assert.equal(saved(x).length, 0);
});

for (const [what, opts, message] of [
  ["a confirmed outline", { piece: { outline_confirmed_at: "2026-03-01T00:00:00Z" } }, /^The outline is confirmed\. Reopen it to check it again\.$/],
  ["an outline with no sections", { sections: [] }, /Add a section first/],
  ["a post planned in beats", { piece: { recipe: { outline: { mode: "beats" } } } }, /switched off/],
  ["a format with no outline", { piece: { recipe: { outline: { mode: "off" } } } }, /switched off/],
] as [string, Parameters<typeof run>[0], RegExp][]) {
  Deno.test(`alignment: refused for ${what}, before the AI`, async () => {
    const x = await run(opts);
    assert.equal(x.r.status, 400);
    assert.match(String(x.r.body.error), message);
    assert.equal(x.calls, 0);
    assert.equal(saved(x).length, 0);
  });
}

Deno.test("alignment: someone outside the company is refused before anything about the piece is read", async () => {
  const x = await run({ tables: { memberships: null } });
  assert.equal(x.r.status, 403);
  assert.equal(x.calls, 0);
  assert.equal(x.log.filter((q) => ["rpc:outline_basis", "piece_sections", "piece_contracts"].includes(q.table)).length, 0);
});

Deno.test("alignment: needs no format setting, and works in a template format", async () => {
  assert.equal((await run({ piece: { recipe: { outline: { mode: "fixed" }, analysis: { enabled: false } } } })).r.status, 200);
});

// --- what the AI reads (criteria 29, 33, 34) ---

Deno.test("alignment: the AI reads the idea, question, points and outline, and nothing else", async () => {
  const x = await run();
  for (const t of ["Title: Weekly planning", "Topic: weekly demand planning", "Primary keyword: demand planning", "Goal: Book demos", "Audience: Ops leads", "Why plan weekly?", "What waiting costs"]) {
    assert.ok(x.user.includes(t), t);
  }
  assert.deepEqual([...x.user.matchAll(/^<(\w+)>$/gm)].map((m) => m[1]), ["idea", "core_question", "scope_points", "outline"]);
  // Not the research, the company's documents, or earlier checks.
  assert.equal(x.log.filter((q) => ["research_items", "context_documents", "voice_memory", "insight_cards", "sources"].includes(q.table)).length, 0);
  assert.equal(x.calls, 1);
  assert.ok(!JSON.stringify(x.sent[0].tools ?? []).includes("web_search"));
});

Deno.test("alignment: main sections are numbered as on the page, and a sub-heading has no number", async () => {
  const { user } = await run();
  assert.match(user, /^1\. Why monthly plans fail\n {3}Direction: Shows the cost of waiting\n {3}Linked points: 1\n {3}- Sub-heading: Late orders$/m);
  assert.match(user, /^2\. Run a weekly cycle$/m);
  assert.doesNotMatch(user, /^3\. Run/m);
});

Deno.test("alignment: a point that no section covers is marked, so the AI leaves it to the coverage bar", async () => {
  const x = await run();
  assert.match(x.user, /^1\. What waiting costs$/m);
  assert.match(x.user, /^2\. Who should own it \(no section covers this yet; the writer can already see that\)$/m);
  assert.match(x.system, /no section covers/);
});

Deno.test("alignment: what the piece does not have is left out of the prompt; goal, core question and points are named as skipped", async () => {
  const x = await run({
    piece: { goal: " ", audience_notes: "", primary_keyword: "", topic: "" }, contract: { core_question: "", expectations: [] },
    reply: { problems: [], verdict: "mostly" },
  });
  assert.equal(x.r.status, 200, JSON.stringify(x.r.body));
  assert.deepEqual([...x.user.matchAll(/^<(\w+)>$/gm)].map((m) => m[1]), ["idea", "outline"]);
  assert.doesNotMatch(x.user, /Goal|Audience|keyword|Topic|not given|Linked points/);
  const a = x.r.body.alignment as Record<string, unknown>;
  assert.deepEqual(a.skipped, ["goal", "core_question", "points"]);
  assert.equal(a.core_question, null);
  assert.equal(a.verdict, "matches");
  assert.ok(!Object.hasOwn(x.sent[0].text.format.schema.properties, "core_question"));
});

Deno.test("alignment: a missing audience or keyword is not named as skipped", async () => {
  const x = await run({ piece: { audience_notes: "", primary_keyword: "" } });
  assert.deepEqual((x.r.body.alignment as Record<string, unknown>).skipped, []);
});

Deno.test("alignment: a piece with no scope row at all is checked too", async () => {
  const x = await run({ contract: null, reply: { problems: [], verdict: "matches" } });
  assert.equal(x.r.status, 200, JSON.stringify(x.r.body));
});

Deno.test("alignment: an estimate calls no model, takes no lock and saves nothing", async () => {
  const x = await run({ body: { mode: "estimate" } });
  assert.equal(x.r.status, 200, JSON.stringify(x.r.body));
  assert.equal(x.calls, 0);
  assert.equal(x.w.writes.length, 0);
  assert.equal(x.log.filter((q) => q.table === "rpc:call_lock_acquire").length, 0);
});
