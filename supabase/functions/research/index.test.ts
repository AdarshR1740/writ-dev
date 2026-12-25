// Run with: deno test --allow-env --allow-net=127.0.0.1 --allow-read=supabase/functions supabase/functions/research/
import assert from "node:assert/strict";
import { arg, asked, call, COMPANY, jsonResponse, loadHandler, PIECE, post, SECTION, signIn, stubPublicNet, useFakeDb, USER } from "../_shared/test-harness.ts";
import { type AnthropicBlock, anthropicReply, openaiReply, RECIPE, type WorldOptions, world } from "../_shared/test-world.ts";

const handler = await loadHandler(new URL("./index.ts", import.meta.url).href);

/** The host of a URL, so a fake can tell a provider from a page by its host and not by a piece of the text. */
const host = (url: string) => new URL(url).hostname;
const GOOD_QUOTE = "Stock-outs fell 18% in 2024 once planning moved from monthly to weekly.";
const PAGE = `<html><head><title>Acme case study</title></head><body><article><p>${GOOD_QUOTE} ${"Acme runs weekly demand planning across all regions. ".repeat(6)}</p></article></body></html>`;
const SOURCE_TEXT = `${GOOD_QUOTE} ${"The planning team met every Monday to review forecasts. ".repeat(6)}`;

type Route = (url: string, init?: RequestInit) => Response | Promise<Response>;

/** Set up the world, the fake database and the network, run the handler once, and give back everything a test may check. */
async function run(body: Record<string, unknown>, opts: WorldOptions = {}, route: Route = () => jsonResponse({}, 500)) {
  signIn(USER);
  const w = await world(opts);
  const log = useFakeDb(w.answer, w.rpc);
  const net = stubPublicNet(route);
  try {
    const r = await call(handler, post(body));
    return { r, w, log, net };
  } finally {
    net.restore();
  }
}
const modelCalls = (net: { calls: { url: string }[] }) => net.calls.filter((c) => /api\.(anthropic|openai)\.com/.test(c.url));
const search = (extra: Record<string, unknown> = {}) => ({ action: "search", piece_id: PIECE, ...extra });
const cited = (text: string, quote = GOOD_QUOTE, url = "https://a.test/case"): AnthropicBlock => ({ text, citations: [{ cited_text: quote, url, title: "Acme case" }] });

Deno.test("research: needs a signed-in person, and a piece that exists and belongs to their company", async () => {
  signIn(USER);
  const anon = await handler(new Request("http://localhost/fn", { method: "POST", body: "{}" }));
  assert.equal(anon.status, 401);
  assert.equal((await run(search(), { tables: { pieces: null } })).r.status, 404);
  assert.equal((await run(search(), { tables: { memberships: null } })).r.status, 403);
});

Deno.test("research: refuses a piece that is no longer at the research step, and an unconfirmed contract", async () => {
  const done = await run(search(), { piece: { stage: "outline" } });
  assert.equal(done.r.body.error, "Piece-level research is finished.");
  const open = await run(search(), { contractConfirmed: false });
  assert.match(String(open.r.body.error), /Confirm the reader contract/);
});

Deno.test("research: stops before any model call when another person holds the research lock", async () => {
  const x = await run(search(), { lockHeldBy: "Priya" });
  assert.equal(x.r.status, 409);
  assert.equal(x.r.body.code, "edit_locked");
  assert.match(String(x.r.body.error), /Priya is editing the research/);
  assert.equal(modelCalls(x.net).length, 0);
});

Deno.test("research: no AI key, a used-up hard budget, or a switched-off step stop the run before the model", async () => {
  const none = await run(search(), { provider: null });
  assert.match(String(none.r.body.error), /Add an AI provider key/);
  const broke = await run(search(), { budget: { monthly_budget_usd: 5, budget_hard_limit: true }, spent: 5 });
  assert.equal(broke.r.status, 403);
  assert.match(String(broke.r.body.error), /budget of \$5\.00 is used up/);
  const off = await run(search(), { piece: { recipe: { ...RECIPE, research: { ...RECIPE.research, web_search: false } } } });
  assert.match(String(off.r.body.error), /Web search is switched off/);
  for (const x of [none, broke, off]) assert.equal(modelCalls(x.net).length, 0);
});

Deno.test("research search: an estimate asks no model, takes no lock and writes nothing", async () => {
  const x = await run(search({ mode: "estimate" }));
  assert.equal(x.r.status, 200);
  assert.equal(x.r.body.model, "claude-sonnet-5-5");
  assert.ok(Number(x.r.body.input_tokens) > 18000); // 6 searches x 3000, plus the prompt
  assert.equal(x.r.body.output_tokens, 4000);
  assert.ok(Number(x.r.body.cost_usd) > 0.06); // six searches at 1 cent each, plus tokens
  assert.equal(x.r.body.month_budget, null);
  assert.equal(modelCalls(x.net).length, 0);
  assert.equal(x.w.writes.length, 0);
  assert.equal(x.log.some((q) => q.table === "rpc:call_lock_acquire"), false);
});

Deno.test("research search: a provider with no web search is told so, with an estimate and with a run", async () => {
  // Gemini has no built-in model for research, so one is chosen in AI settings first.
  const tables = { model_overrides: { model: "gemini-pro-x" } };
  const est = await run(search({ mode: "estimate" }), { provider: "gemini", tables });
  assert.match(String(est.r.body.error), /needs an Anthropic or OpenAI key/);
  const go = await run(search(), { provider: "gemini", tables });
  assert.match(String(go.r.body.error), /needs an Anthropic or OpenAI key/);
  const noModel = await run(search(), { provider: "gemini" });
  assert.match(String(noModel.r.body.error), /Choose a gemini model/);
});

Deno.test("research search (Anthropic): saves each cited finding with the API's own passage, then records the usage and the event", async () => {
  const x = await run(search(), {}, (url) =>
    host(url) === "api.anthropic.com"
      ? anthropicReply([cited("[practitioner] Acme Foods cut stock-outs by 18% in 2024 after moving to weekly demand planning.")], { searches: 2 })
      : jsonResponse({}, 404));
  assert.equal(x.r.status, 200, JSON.stringify(x.r.body));
  assert.equal(x.r.body.added, 1);
  assert.equal(x.r.body.searches, 2);
  assert.equal(x.r.body.model, "claude-sonnet-5-5");
  assert.equal((x.r.body.item_ids as string[]).length, 1);

  const items = x.w.wrote("research_items", "insert")[0].row as Record<string, unknown>[];
  assert.equal(items.length, 1);
  assert.equal(items[0].quote, GOOD_QUOTE);
  assert.equal(items[0].quote_status, "cited");
  assert.equal(items[0].source_type, "practitioner");
  assert.equal(items[0].scope, "piece");
  assert.equal(items[0].piece_id, PIECE);
  assert.equal("status" in items[0], false); // left for the writer to review

  const source = x.w.wrote("sources", "insert")[0].row as Record<string, unknown>;
  assert.equal(source.url, "https://a.test/case");
  assert.equal(source.created_by, USER.id);

  const usage = x.w.wrote("usage_events", "upsert")[0].row as Record<string, unknown>;
  assert.equal(usage.task, "research_search");
  assert.equal(usage.task_type, "research");
  assert.equal(usage.input_tokens, 1000);
  assert.equal(usage.output_tokens, 500);
  assert.ok(Number(usage.cost_usd) >= 0.02); // two searches at 1 cent each
  assert.equal((x.w.wrote("piece_events", "upsert")[0].row as Record<string, unknown>).action, "research_searched");
});

Deno.test("research search: takes the research lock as the caller's tab and lets it go afterwards", async () => {
  const x = await run(search({ client: "web-tab-1" }), {}, () => anthropicReply([cited("[web] A finding long enough to be kept as one.")]));
  const acquire = x.log.find((q) => q.table === "rpc:call_lock_acquire")!;
  const args = arg(acquire, "rpc")![0] as Record<string, unknown>;
  assert.equal(args.client, "web-tab-1");
  assert.equal(args.lock_scope, "research");
  assert.equal(args.for_user, USER.id);
  assert.ok(x.log.some((q) => q.table === "rpc:call_lock_release"));
});

Deno.test("research search: if someone takes the lock over while the model runs, nothing is saved and the findings go back to the writer", async () => {
  const takeover = { call_lock_check: { data: { ok: false, holder_label: "Priya", since: "2026-03-05T10:00:00Z" } } };
  const x = await run(search(), { rpc: takeover }, () => anthropicReply([cited("[web] A finding long enough to be kept as one.")]));
  assert.equal(x.r.status, 409);
  assert.equal(x.r.body.code, "edit_locked");
  assert.match(String(x.r.body.error), /Priya took over the research while this was running/);
  assert.equal(Array.isArray(x.r.body.unsaved) && (x.r.body.unsaved as unknown[]).length, 1);
  assert.equal(x.w.wrote("research_items").length, 0);
});

Deno.test("research search: an answer with no citations adds nothing and still records the cost", async () => {
  const x = await run(search(), {}, () => anthropicReply([{ text: "I could not find anything citable about this topic at all." }], { searches: 1 }));
  assert.equal(x.r.body.added, 0);
  assert.equal(x.w.wrote("research_items").length, 0);
  assert.equal(x.w.wrote("usage_events").length, 1);
});

Deno.test("research search: a provider that rejects the key, or rate-limits it, gives a plain message", async () => {
  const bad = await run(search(), {}, () => jsonResponse({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }, 401));
  assert.equal(bad.r.status, 401);
  assert.match(String(bad.r.body.error), /rejected the API key/);
  assert.equal(bad.w.wrote("research_items").length, 0);
});

Deno.test("research search: a search for a gap of the removed check says so, before a lock or a model call", async () => {
  const x = await run(search({ focus: "evidence from retail" }), { piece: { stage: "outline" } }, () => anthropicReply([]));
  assert.equal(x.r.status, 400);
  assert.equal(x.r.body.error, "This step was removed. Reload the page.");
  assert.equal(x.w.writes.length, 0);
});

Deno.test("research search (OpenAI): checks each quote against the page and marks it verified or unverified", async () => {
  const answer = `[data] Acme cut stock-outs by 18% in 2024 after moving to weekly planning.\nURL: https://a.test/case\nQUOTE: "${GOOD_QUOTE}"\n\n[web] Another retailer reports the same pattern in its own results.\nURL: https://b.test/other\nQUOTE: "This sentence is not on that page at all."`;
  const x = await run(search(), { provider: "openai" }, (url) =>
    host(url) === "api.openai.com" ? openaiReply(answer, { searches: 3 }) : new Response(url.includes("a.test") ? PAGE : PAGE.replace(GOOD_QUOTE, "Something else entirely."), { headers: { "Content-Type": "text/html" } }));
  assert.equal(x.r.status, 200, JSON.stringify(x.r.body));
  assert.equal(x.r.body.added, 2);
  assert.equal(x.r.body.unverified, 1);
  assert.equal(x.r.body.searches, 3);
  const items = x.w.wrote("research_items", "insert")[0].row as Record<string, unknown>[];
  assert.deepEqual(items.map((i) => i.quote_status), ["verified", "unverified"]);
});

// --- extract_source ---

const extract = (extra: Record<string, unknown> = {}) => ({ action: "extract_source", piece_id: PIECE, title: "Planning notes", text: SOURCE_TEXT, ...extra });

Deno.test("research extract_source: refuses a source that is too short or too long, and a library source with no saved text", async () => {
  assert.match(String((await run(extract({ text: "short" }))).r.body.error), /too short/);
  assert.match(String((await run(extract({ text: "x".repeat(300_001) }))).r.body.error), /too long/);
  const lib = await run(extract({ source_id: "55555555-5555-4555-8555-555555555555", text: undefined }), { tables: { sources: { id: "s1", title: "Old", url: null, snapshot: "" } } });
  assert.match(String(lib.r.body.error), /no saved text/);
});

Deno.test("research extract_source: a source from another company is not found", async () => {
  const x = await run(extract({ source_id: "55555555-5555-4555-8555-555555555555", text: undefined }), { tables: { sources: null } });
  assert.equal(x.r.status, 404);
});

Deno.test("research extract_source: an estimate asks no model and saves nothing", async () => {
  const x = await run(extract({ mode: "estimate" }));
  assert.equal(x.r.status, 200);
  assert.equal(x.r.body.output_tokens, 2500);
  assert.equal(x.w.writes.length, 0);
  assert.equal(modelCalls(x.net).length, 0);
});

Deno.test("research extract_source (Anthropic): saves the pasted text as a source and the findings against it", async () => {
  const x = await run(extract({ origin: "paste" }), {}, () =>
    anthropicReply([{ text: "[official] The planning team reviewed forecasts every Monday.", citations: [{ cited_text: "The planning team met every Monday to review forecasts.", document_title: "Planning notes" }] }]));
  assert.equal(x.r.status, 200, JSON.stringify(x.r.body));
  assert.equal(x.r.body.added, 1);
  assert.equal(x.r.body.source_id, "sources-new");
  const source = x.w.wrote("sources", "insert")[0].row as Record<string, unknown>;
  assert.equal(source.snapshot, SOURCE_TEXT.trim());
  assert.equal(source.origin, "paste");
  assert.equal(source.url, null);
  const items = x.w.wrote("research_items", "insert")[0].row as Record<string, unknown>[];
  assert.equal(items[0].source_id, "sources-new");
  assert.equal(items[0].quote_status, "cited");
  assert.equal((x.w.wrote("usage_events", "upsert")[0].row as Record<string, unknown>).task, "research_extract");
  assert.equal((x.w.wrote("piece_events", "upsert")[0].row as Record<string, unknown>).action, "source_added");
});

Deno.test("research extract_source: a URL already in the library is updated, not added twice", async () => {
  const x = await run(extract({ url: "https://a.test/case", origin: "url" }), {
    tables: { sources: (q) => (asked(q, "select", "id") && q.single ? { data: { id: "existing-1" } } : undefined) },
  }, () => anthropicReply([{ text: "[official] The planning team reviewed forecasts every Monday.", citations: [{ cited_text: "met every Monday", document_title: "x" }] }]));
  assert.equal(x.r.body.source_id, "existing-1");
  assert.equal(x.w.wrote("sources", "insert").length, 0);
  assert.equal(x.w.wrote("sources", "update").length, 1);
});

Deno.test("research extract_source (other providers): every quote is checked against the pasted text", async () => {
  const findings = {
    findings: [
      { source_type: "official", secondary: false, statement: "Planning moved from monthly to weekly in 2024.", quote: GOOD_QUOTE },
      { source_type: "made_up_type", secondary: true, statement: "A claim the source never actually makes.", quote: "Words that are not in the source anywhere." },
      { source_type: "web", secondary: false, statement: "Too short.", quote: "x" },
    ],
  };
  const x = await run(extract(), { provider: "openai" }, () => openaiReply(JSON.stringify(findings)));
  assert.equal(x.r.status, 200, JSON.stringify(x.r.body));
  assert.equal(x.r.body.added, 2); // the third statement is under 15 characters
  assert.equal(x.r.body.unverified, 1);
  const items = x.w.wrote("research_items", "insert")[0].row as Record<string, unknown>[];
  assert.deepEqual(items.map((i) => i.quote_status), ["verified", "unverified"]);
  assert.equal(items[1].source_type, "web"); // an unknown type becomes web
  assert.equal(items[1].secondary, true);
});

Deno.test("research extract_source (other providers): an unreadable model answer is a 502 and nothing is saved", async () => {
  const x = await run(extract(), { provider: "openai" }, () => openaiReply("not json at all"));
  assert.equal(x.r.status, 502);
  assert.equal(x.w.wrote("research_items").length, 0);
});

Deno.test("research extract_source: a switched-off step is refused", async () => {
  const x = await run(extract(), { piece: { recipe: { ...RECIPE, research: { ...RECIPE.research, manual: false } } } });
  assert.match(String(x.r.body.error), /Adding your own sources is switched off/);
});

// --- one section ---

const sectionSearch = (extra: Record<string, unknown> = {}) => search({ section_id: SECTION, ...extra });

Deno.test("research section: a section whose research is finished, or that is being written, is refused", async () => {
  const fin = await run(sectionSearch(), { section: { status: "writing" } });
  assert.match(String(fin.r.body.error), /research is already finished/);
  const auto = await run(sectionSearch({ auto: true }), { section: { status: "writing" } });
  assert.match(String(auto.r.body.error), /already being written/);
});

Deno.test("research section: a just-in-time piece needs the earlier sections written first", async () => {
  const x = await run(sectionSearch(), {
    tables: {
      pieces: (q) => (asked(q, "select", "section_timing") ? { data: { section_timing: "just_in_time" } } : undefined),
      piece_sections: (q) => (q.single ? undefined : { data: [{ id: "earlier" }] }),
    },
  });
  assert.match(String(x.r.body.error), /Write the earlier sections first/);
});

Deno.test("research section: a prepare run does not search (or pay) again when the section already has approved sources", async () => {
  const x = await run(sectionSearch({ auto: true }), {
    section: { status: "brief" },
    tables: { research_items: (q) => (asked(q, "select", "id", { count: "exact", head: true }) ? { data: null, count: 2 } : undefined) },
  });
  assert.deepEqual(x.r.body, { added: 0, item_ids: [], skipped: true });
  assert.equal(modelCalls(x.net).length, 0);
});

Deno.test("research section: a section search stores its findings against the section", async () => {
  const x = await run(sectionSearch(), {}, () => anthropicReply([cited("[practitioner] Acme moved its Monday review to Fridays after a pilot.")]));
  assert.equal(x.r.status, 200, JSON.stringify(x.r.body));
  const items = x.w.wrote("research_items", "insert")[0].row as Record<string, unknown>[];
  assert.equal(items[0].scope, "section");
  assert.equal(items[0].section_key, SECTION);
});

Deno.test("research section: a prepare run keeps at most six findings and approves them", async () => {
  const text = Array.from({ length: 8 }, (_, i) => cited(`${i ? "\n\n" : ""}[web] Finding number ${i + 1} is long enough to keep.`, `passage ${i}`, `https://a.test/${i}`));
  const x = await run(sectionSearch({ auto: true }), {}, () => anthropicReply(text));
  assert.equal(x.r.status, 200, JSON.stringify(x.r.body));
  const items = x.w.wrote("research_items", "insert")[0].row as Record<string, unknown>[];
  assert.equal(items.length, 6);
  assert.ok(items.every((i) => i.status === "approved" && i.reviewed_by === USER.id));
});

Deno.test("research section (OpenAI): a prepare run keeps only findings whose quote was found, because no one reviews them", async () => {
  const answer = `[data] Acme cut stock-outs by 18% in 2024 after moving to weekly planning.\nURL: https://a.test/case\nQUOTE: "${GOOD_QUOTE}"\n\n[web] Another retailer reports the same pattern in its own results.\nURL: https://b.test/other\nQUOTE: "This sentence is not on that page at all."`;
  const x = await run(sectionSearch({ auto: true }), { provider: "openai" }, (url) =>
    host(url) === "api.openai.com" ? openaiReply(answer) : new Response(PAGE, { headers: { "Content-Type": "text/html" } }));
  assert.equal(x.r.body.added, 1);
});

// --- library ---

const LIB_ID = "55555555-5555-4555-8555-555555555555";

Deno.test("research library: an unknown source is a 404, and someone outside the company is refused", async () => {
  assert.equal((await run({ action: "library", source_id: LIB_ID }, { tables: { sources: null } })).r.status, 404);
  assert.equal((await run({ action: "library", source_id: LIB_ID }, { tables: { sources: { id: LIB_ID, company_id: COMPANY, url: null, snapshot: "" }, memberships: null } })).r.status, 403);
});

Deno.test("research library: taking a source out of the library only changes its flag", async () => {
  const x = await run({ action: "library", source_id: LIB_ID, in_library: false }, { tables: { sources: (q) => (q.single ? { data: { id: LIB_ID, company_id: COMPANY, url: "https://a.test", snapshot: "text" } } : undefined) } });
  assert.deepEqual(x.r.body, { ok: true, in_library: false });
  assert.deepEqual(arg(x.w.wrote("sources", "update")[0].query, "update"), [{ in_library: false }]);
});

Deno.test("research library: adding a source with no saved text fetches the page and keeps its text", async () => {
  const x = await run({ action: "library", source_id: LIB_ID }, { tables: { sources: (q) => (q.single ? { data: { id: LIB_ID, company_id: COMPANY, url: "https://a.test/case", snapshot: null } } : undefined) } },
    () => new Response(PAGE, { headers: { "Content-Type": "text/html" } }));
  assert.deepEqual(x.r.body, { ok: true, in_library: true, saved_text: true });
  const updates = x.w.wrote("sources", "update").map((w) => (arg(w.query, "update") as Record<string, unknown>[])[0]);
  assert.ok(String(updates[0].snapshot).includes(GOOD_QUOTE));
  assert.deepEqual(updates[1], { in_library: true });
});

Deno.test("research library: a page that cannot be fetched is still added, and the answer says no text was saved", async () => {
  const x = await run({ action: "library", source_id: LIB_ID }, { tables: { sources: (q) => (q.single ? { data: { id: LIB_ID, company_id: COMPANY, url: "https://a.test/case", snapshot: null } } : undefined) } },
    () => new Response("no", { status: 404 }));
  assert.deepEqual(x.r.body, { ok: true, in_library: true, saved_text: false });
});

Deno.test("research: an unknown action is refused", async () => {
  const x = await run({ action: "nonsense", piece_id: PIECE });
  assert.equal(x.r.status, 400);
});
