// Run with: deno test --allow-env --allow-net=127.0.0.1 --allow-read=supabase/functions supabase/functions/ai/
import assert from "node:assert/strict";
import { arg, asked, call, COMPANY, jsonResponse, loadHandler, PIECE, post, SECTION, signIn, stubPublicNet, useFakeDb, USER } from "../_shared/test-harness.ts";
import { openaiReply, RECIPE, type WorldOptions, world } from "../_shared/test-world.ts";

const handler = await loadHandler(new URL("./index.ts", import.meta.url).href);
type Route = (url: string, init?: RequestInit) => Response | Promise<Response>;

async function run(body: Record<string, unknown>, opts: WorldOptions = {}, route: Route = () => jsonResponse({}, 500)) {
  signIn(USER);
  const w = await world({ provider: "openai", ...opts });
  const log = useFakeDb(w.answer, w.rpc);
  const net = stubPublicNet(route);
  try {
    return { r: await call(handler, post(body)), w, log, net };
  } finally {
    net.restore();
  }
}
const modelCalls = (net: { calls: { url: string; init?: RequestInit }[] }) => net.calls.filter((c) => /api\.openai\.com/.test(c.url));
const locksTaken = (log: { table: string }[]) => log.filter((q) => q.table === "rpc:call_lock_acquire").length;
const TRANSCRIPT = "We moved from monthly to weekly planning in 2024, and stock-outs fell by 18%. ".repeat(5);

Deno.test("ai: needs a signed-in person", async () => {
  signIn(USER);
  assert.equal((await handler(new Request("http://localhost/fn", { method: "POST", body: JSON.stringify({ task: "extract_cards" }) }))).status, 401);
});

Deno.test("ai: an unknown task answers unknown_task with a reload message, including names that exist on every object", async () => {
  for (const task of ["no_such_task", "constructor", "toString", "__proto__", "hasOwnProperty"]) {
    const x = await run({ task, company_id: COMPANY });
    assert.equal(x.r.status, 400, task);
    assert.equal(x.r.body.code, "unknown_task", task);
    assert.match(String(x.r.body.error), /Reload the page/);
    assert.equal(modelCalls(x.net).length, 0);
  }
});

Deno.test("ai: a request with a missing or wrongly typed task is refused naming the field", async () => {
  const x = await run({ company_id: COMPANY });
  assert.equal(x.r.status, 400);
  assert.equal(x.r.body.field, "task");
  assert.equal((await run({ task: 5 })).r.body.field, "task");
  assert.equal((await run({ task: "extract_cards", mode: "run" })).r.body.field, "mode");
});

Deno.test("ai prompts: lists the prompts for a member, with no model call", async () => {
  const x = await run({ task: "prompts", company_id: COMPANY });
  assert.equal(x.r.status, 200);
  assert.ok(Array.isArray(x.r.body.prompts) && (x.r.body.prompts as unknown[]).length > 5);
  assert.equal(modelCalls(x.net).length, 0);
  assert.equal(x.w.writes.length, 0);
  assert.equal((await run({ task: "prompts", company_id: COMPANY }, { tables: { memberships: null } })).r.status, 403);
});

// --- extract_cards ---

const extract = (extra: Record<string, unknown> = {}) => ({ task: "extract_cards", company_id: COMPANY, text: TRANSCRIPT, source_who: "Priya", ...extra });

Deno.test("ai extract_cards: refuses a transcript that is too short or too long, and someone outside the company", async () => {
  assert.match(String((await run(extract({ text: "short" }))).r.body.error), /too short/);
  assert.match(String((await run(extract({ text: "x".repeat(400_001) }))).r.body.error), /too long|too large/);
  assert.equal((await run(extract(), { tables: { memberships: null } })).r.status, 403);
});

Deno.test("ai extract_cards: an estimate names the model and cost, asks no model and takes no lock", async () => {
  const x = await run(extract({ mode: "estimate" }));
  assert.equal(x.r.status, 200);
  assert.equal(x.r.body.model, "gpt-5-nano");
  assert.equal(x.r.body.output_tokens, 3000);
  assert.ok(Number(x.r.body.input_tokens) > 100);
  assert.ok(Number(x.r.body.cost_usd) > 0);
  assert.equal(modelCalls(x.net).length, 0);
  assert.equal(x.w.writes.length, 0);
  assert.equal(locksTaken(x.log), 0);
});

Deno.test("ai extract_cards: runs the model with the saved key, returns the cards and records the usage", async () => {
  const cards = [{ type: "data_point", claim: "Stock-outs fell 18%." }];
  const x = await run(extract(), {}, () => openaiReply(JSON.stringify({ cards }), { input: 2000, output: 300 }));
  assert.equal(x.r.status, 200, JSON.stringify(x.r.body));
  assert.deepEqual(x.r.body.cards, cards);
  assert.equal(x.r.body.model, "gpt-5-nano");
  assert.equal(modelCalls(x.net).length, 1);
  const sent = modelCalls(x.net)[0];
  assert.equal((sent.init?.headers as Record<string, string>).Authorization, "Bearer sk-test-key-0123456789abcdef");
  const payload = JSON.parse(String(sent.init?.body));
  assert.equal(payload.model, "gpt-5-nano");
  assert.ok(JSON.stringify(payload.input).includes("Priya")); // who said it, from the request
  const usage = x.w.wrote("usage_events", "upsert")[0].row as Record<string, unknown>;
  assert.equal(usage.task, "extract_cards");
  assert.equal(usage.input_tokens, 2000);
  assert.equal(usage.output_tokens, 300);
  assert.equal(usage.company_id, COMPANY);
  // The cards are drafts for review: nothing about them is saved here.
  assert.equal(x.w.wrote("insight_cards").length, 0);
});

Deno.test("ai extract_cards: a company's own prompt replaces the built-in one", async () => {
  const x = await run(extract(), { tables: { prompt_overrides: [{ prompt_key: "extract_cards", text: "MY OWN SYSTEM PROMPT" }] } }, () => openaiReply(JSON.stringify({ cards: [] })));
  const payload = JSON.parse(String(modelCalls(x.net)[0].init?.body));
  assert.equal(payload.input[0].content, "MY OWN SYSTEM PROMPT");
});

Deno.test("ai extract_cards: when the prompt lookup fails, the built-in prompt is used and the writer is warned", async () => {
  const x = await run(extract(), { tables: { prompt_overrides: () => ({ error: { message: "db down" } }) } }, () => openaiReply(JSON.stringify({ cards: [] })));
  assert.equal(x.r.status, 200);
  assert.ok((x.r.body.warnings as { code: string }[]).some((w) => w.code === "prompts_default_used"));
});

Deno.test("ai extract_cards: a provider error or unreadable answer is reported and no usage is recorded", async () => {
  const bad = await run(extract(), {}, () => openaiReply("not json"));
  assert.equal(bad.r.status, 502);
  assert.match(String(bad.r.body.error), /unreadable answer/);
  assert.equal(bad.w.wrote("usage_events").length, 0);
  const denied = await run(extract(), {}, () => jsonResponse({ error: { message: "bad key" } }, 401));
  assert.equal(denied.r.status, 401);
  assert.match(String(denied.r.body.error), /rejected the API key/);
  const down = await run(extract(), {}, () => jsonResponse({ error: { message: "overloaded" } }, 503));
  assert.equal(down.r.status, 502);
});

Deno.test("ai: no AI key, or a used-up hard budget, stops a run before the model", async () => {
  const none = await run(extract(), { provider: null });
  assert.match(String(none.r.body.error), /Add an AI provider key/);
  const broke = await run(extract(), { budget: { monthly_budget_usd: 2, budget_hard_limit: true }, spent: 2.5 });
  assert.equal(broke.r.status, 403);
  assert.equal(modelCalls(broke.net).length + modelCalls(none.net).length, 0);
  // A soft limit does not stop the run.
  const soft = await run(extract(), { budget: { monthly_budget_usd: 2, budget_hard_limit: false }, spent: 2.5 }, () => openaiReply(JSON.stringify({ cards: [] })));
  assert.equal(soft.r.status, 200);
});

Deno.test("ai: an estimate reports where the month stands against the budget", async () => {
  const x = await run(extract({ mode: "estimate" }), { budget: { monthly_budget_usd: 10, budget_hard_limit: true }, spent: 4 });
  assert.equal(x.r.body.month_spent, 4);
  assert.equal(x.r.body.month_budget, 10);
  assert.equal(x.r.body.budget_hard_limit, true);
  assert.ok(Number(x.r.body.month_after) > 4);
});

// --- consolidate ---

const DOC_ID = "66666666-6666-4666-8666-666666666666";
const doc = { id: DOC_ID, company_id: COMPANY, kind: "icp", content: "Current ICP text.", version: 3, format_id: null, formats: null };
const inputs = [{ id: "i1", label: "Sales call", origin: "paste", content: "We sell to ops leads." }, { id: "i2", label: "Deck", origin: "upload", content: "Mid-market." }];
const consolidate = { task: "consolidate", document_id: DOC_ID };

Deno.test("ai consolidate: an unknown document is a 404, and with nothing to merge the writer is told", async () => {
  assert.equal((await run(consolidate)).r.status, 404);
  const empty = await run(consolidate, { tables: { context_documents: doc, context_inputs: [] } });
  assert.match(String(empty.r.body.error), /Add some material first/);
});

Deno.test("ai consolidate: saves a proposal against the version it was based on, and does not touch the document", async () => {
  const merged = { document: "New merged ICP.", summary: "Merged two inputs.", conflicts: ["Ops leads vs mid-market"] };
  const x = await run(consolidate, { tables: { context_documents: doc, context_inputs: inputs } }, () => openaiReply(JSON.stringify(merged)));
  assert.equal(x.r.status, 200, JSON.stringify(x.r.body));
  const proposal = x.w.wrote("document_proposals", "insert")[0].row as Record<string, unknown>;
  assert.equal(proposal.document_id, DOC_ID);
  assert.equal(proposal.base_version, 3);
  assert.equal(proposal.proposed_content, "New merged ICP.");
  assert.equal(proposal.summary, "Merged two inputs.\nConflict: Ops leads vs mid-market");
  assert.deepEqual(proposal.input_ids, ["i1", "i2"]);
  assert.equal(proposal.created_by, USER.id);
  assert.equal(x.w.wrote("context_documents").length, 0);
  assert.equal((x.w.wrote("usage_events", "upsert")[0].row as Record<string, unknown>).task, "consolidate");
});

Deno.test("ai consolidate: a format profile is reasoned, other documents are written, so they use different models", async () => {
  const icp = await run({ ...consolidate, mode: "estimate" }, { tables: { context_documents: doc, context_inputs: inputs } });
  const fmt = await run({ ...consolidate, mode: "estimate" }, { tables: { context_documents: { ...doc, kind: "format_profile", formats: { name: "Case study", description: "A customer story" } }, context_inputs: inputs } });
  assert.equal(icp.r.body.model, "gpt-5");
  assert.equal(fmt.r.body.model, "gpt-5-mini");
});

// --- contract_suggest ---

const contractRecipe = { ...RECIPE, contract: { mode: "full", ai_thread: true } };
const contract = (extra: Record<string, unknown> = {}) => ({ task: "contract_suggest", piece_id: PIECE, ...extra });
const thread = (messages: unknown[] = []) => ({ threads: { id: "th1" }, thread_messages: messages });
const reply = { reply: "Here is a first contract.", core_question: "Why weekly?", expectations: ["E1", "E2"] };

Deno.test("ai contract_suggest: refused when the workflow switches the conversation off", async () => {
  const x = await run(contract(), { piece: { recipe: { ...RECIPE, contract: { mode: "off", ai_thread: true } } }, tables: thread() });
  assert.match(String(x.r.body.error), /contract conversation is switched off/);
});

Deno.test("ai contract_suggest: saves the writer's message and the AI's reply, with the proposed contract in the reply's payload", async () => {
  const x = await run(contract({ message: "  Make it about retail.  " }), { piece: { recipe: contractRecipe }, tables: thread() }, () => openaiReply(JSON.stringify(reply)));
  assert.equal(x.r.status, 200, JSON.stringify(x.r.body));
  const rows = x.w.wrote("thread_messages", "insert").map((w) => w.row as Record<string, unknown>);
  assert.equal(rows[0].role, "writer");
  assert.equal(rows[0].content, "Make it about retail.");
  assert.equal(rows[0].created_by, USER.id);
  assert.equal(rows[1].role, "ai");
  assert.deepEqual(rows[1].payload, { core_question: "Why weekly?", expectations: ["E1", "E2"] });
  assert.equal((x.w.wrote("piece_events", "upsert")[0].row as Record<string, unknown>).action, "contract_suggested");
  // The contract itself is only changed when the writer confirms it, not by this step.
  assert.equal(x.w.wrote("piece_contracts").length, 0);
});

Deno.test("ai contract_suggest: a retry drops the last AI reply and answers the writer's last message again", async () => {
  const history = [{ id: "m1", role: "writer", content: "Make it about retail.", payload: null }, { id: "m2", role: "ai", content: "Old reply", payload: {} }];
  const x = await run(contract({ retry: true, message: "ignored on retry" }), { piece: { recipe: contractRecipe }, tables: thread(history) }, () => openaiReply(JSON.stringify(reply)));
  assert.equal(x.r.status, 200, JSON.stringify(x.r.body));
  const deleted = x.w.wrote("thread_messages", "delete");
  assert.equal(deleted.length, 1);
  assert.ok(asked(deleted[0].query, "eq", "id", "m2"));
  // No new writer message is stored; only the new AI reply.
  assert.deepEqual(x.w.wrote("thread_messages", "insert").map((w) => (w.row as Record<string, unknown>).role), ["ai"]);
  const prompt = JSON.stringify(JSON.parse(String(modelCalls(x.net)[0].init?.body)).input);
  assert.ok(prompt.includes("Make it about retail."));
  assert.ok(!prompt.includes("Old reply"));
});

// --- edit locks ---

Deno.test("ai: tasks that write take the lock for the caller's tab; tasks that only propose take none", async () => {
  const cards = await run(extract({ client: "web-tab-9" }), {}, () => openaiReply(JSON.stringify({ cards: [] })));
  assert.equal(locksTaken(cards.log), 0);
  const draft = await run({ task: "section_draft", piece_id: PIECE, section_id: SECTION, client: "web-tab-9" }, { lockHeldBy: "Priya" });
  const acquire = arg(draft.log.find((q) => q.table === "rpc:call_lock_acquire")!, "rpc")![0] as Record<string, unknown>;
  assert.equal(acquire.client, "web-tab-9");
  assert.equal(acquire.lock_scope, "section");
  assert.equal(acquire.target_section, SECTION);
  assert.equal(acquire.for_user, USER.id);
});

Deno.test("ai: a task that writes is refused, before any model call, when someone else is editing", async () => {
  const bodies: Record<string, unknown>[] = [
    { task: "section_draft", piece_id: PIECE, section_id: SECTION },
    { task: "grammar_check", piece_id: PIECE, section_id: SECTION },
    { task: "fact_check", piece_id: PIECE, section_id: SECTION },
    { task: "prose_check", piece_id: PIECE, section_id: SECTION },
    { task: "section_points", piece_id: PIECE, section_id: SECTION },
    { task: "alignment_check", piece_id: PIECE },
    { task: "seo_geo_check", piece_id: PIECE, scope: "final" },
    { task: "contract_check", piece_id: PIECE },
  ];
  for (const body of bodies) {
    const x = await run(body, { lockHeldBy: "Priya" });
    assert.equal(x.r.status, 409, String(body.task));
    assert.equal(x.r.body.code, "edit_locked", String(body.task));
    assert.match(String(x.r.body.error), /Priya is editing/);
    assert.equal(modelCalls(x.net).length, 0);
    assert.equal(x.w.writes.length, 0, String(body.task));
  }
});

Deno.test("ai: an estimate of a writing task takes no lock", async () => {
  const x = await run({ task: "section_draft", piece_id: PIECE, section_id: SECTION, mode: "estimate" });
  assert.equal(locksTaken(x.log), 0);
  assert.equal(modelCalls(x.net).length, 0);
});

Deno.test("ai: the stale-page message names no internals", async () => {
  const x = await run({ task: "outline_suggest_v1", piece_id: PIECE });
  assert.ok(!/TASKS|hasOwn|prepare/.test(JSON.stringify(x.r.body)));
});

Deno.test("ai: a step that was removed says so to a page that is still open, before a lock or a model call (outline redesign, edge cases)", async () => {
  const bodies: Record<string, unknown>[] = [
    { task: "analysis" }, { task: "analysis_fix", include_gaps: true }, { task: "analysis_verify" }, { task: "outline_structure", only_missing: true },
    { task: "seo_geo_verify" }, { task: "seo_geo_check" }, { task: "seo_geo_check", scope: "outline" }, { task: "seo_fix", scope: "outline" },
  ];
  for (const body of bodies) {
    const x = await run({ piece_id: PIECE, ...body }, { piece: { stage: "outline" } });
    assert.equal(x.r.status, 400, JSON.stringify(body));
    assert.deepEqual([x.r.body.error, x.r.body.code], ["This step was removed. Reload the page.", "unknown_task"], JSON.stringify(body));
    assert.equal(modelCalls(x.net).length, 0);
    assert.equal(locksTaken(x.log), 0);
    assert.equal(x.w.writes.length, 0);
  }
});

Deno.test("ai: the prompt list has the alignment check, and none of the removed prompts (criterion 56)", async () => {
  const { ENTRIES } = await import("./catalog.ts");
  const keys = ENTRIES.flatMap((e) => e.units.map((u) => u.key));
  for (const gone of ["analysis", "analysis_fix", "analysis_verify", "structure", "seo.outline", "seo_fix.outline", "seo.verify"]) assert.ok(!keys.includes(gone), gone);
  assert.equal(ENTRIES.find((e) => e.id === "alignment_check")?.title, "Check the outline against the idea");
  for (const kept of ["seo.base", "seo.final", "seo_fix.final", "outline", "outline_build"]) assert.ok(keys.includes(kept), kept);
});
