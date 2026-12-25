import assert from "node:assert/strict";
import { readReviseRequest, usableEdits } from "./section.ts";
import { type AiBody } from "../../_shared/schemas.ts";
import { asked, call, loadHandler, PIECE, post, type Query, SECTION, signIn, stubPublicNet, useFakeDb, USER } from "../../_shared/test-harness.ts";
import { openaiReply, world, writeOf } from "../../_shared/test-world.ts";

const handler = await loadHandler(new URL("../index.ts", import.meta.url).href);

const body = (b: Record<string, unknown>) => b as unknown as AiBody;
const TEXT = "Weekly planning cut stock-outs. Weekly planning also sped up reorders.";

Deno.test("revise request: needs text and feedback, and a passage that is in the text exactly once", () => {
  assert.throws(() => readReviseRequest(body({ text: " ", feedback: "x" })), /no text to revise/);
  assert.throws(() => readReviseRequest(body({ text: TEXT, feedback: " " })), /Say what should change/);
  assert.throws(() => readReviseRequest(body({ text: TEXT, feedback: "x", scope: "part", excerpt: "" })), /Select the passage/);
  assert.throws(() => readReviseRequest(body({ text: TEXT, feedback: "x", scope: "part", excerpt: "not here" })), /changed/);
  assert.throws(() => readReviseRequest(body({ text: TEXT, feedback: "x", scope: "selection", excerpt: "Weekly planning" })), /more than once/);
  assert.throws(() => readReviseRequest(body({ text: "a".repeat(60_001), feedback: "x" })), /too long/);
});

Deno.test("revise request: an unknown scope means the whole section, which ignores any excerpt", () => {
  const r = readReviseRequest(body({ text: TEXT, feedback: " shorter ", scope: "weird", excerpt: "ignored" }));
  assert.deepEqual(r, { text: TEXT, feedback: "shorter", scope: "section", excerpt: "" });
});

Deno.test("revise edits: drops edits whose passage is missing, repeated, unchanged or empty", () => {
  const req = { text: TEXT, scope: "section" as const, excerpt: "" };
  const out = usableEdits([
    { original: "not in the text", replacement: "x", reason: "r" },
    { original: "Weekly planning", replacement: "Planning", reason: "twice in the text" },
    { original: "cut stock-outs", replacement: "cut stock-outs", reason: "same" },
    { original: " ", replacement: "x", reason: "blank" },
    { original: "cut stock-outs", replacement: "reduced stock-outs", reason: " ok " },
  ], req);
  assert.deepEqual(out, [{ original: "cut stock-outs", replacement: "reduced stock-outs", reason: "ok" }]);
});

Deno.test("revise edits: sorted by position, overlaps dropped, and a part keeps edits inside the passage", () => {
  const req = { text: TEXT, scope: "section" as const, excerpt: "" };
  const out = usableEdits([
    { original: "also sped up reorders", replacement: "sped up reorders", reason: "b" },
    { original: "cut stock-outs. Weekly", replacement: "x", reason: "overlap start" },
    { original: "Weekly planning cut", replacement: "Planning cut", reason: "a" },
  ], req);
  assert.deepEqual(out.map((e) => e.reason), ["a", "b"]);
  const part = usableEdits([
    { original: "cut stock-outs", replacement: "reduced stock-outs", reason: "inside" },
    { original: "sped up reorders", replacement: "quickened reorders", reason: "outside" },
  ], { text: TEXT, scope: "part", excerpt: "Weekly planning cut stock-outs." });
  assert.deepEqual(part.map((e) => e.reason), ["inside"]);
});

async function writing(task: string, section: Record<string, unknown>, reply: unknown, opts: { mode?: string; under?: boolean; override?: string; item?: Record<string, unknown> } = {}) {
  signIn(USER);
  const w = await world({
    provider: "openai", section: { status: "writing", ...section },
    piece: { stage: "writing", format_id: "f1", recipe: { outline: { mode: opts.mode ?? "free" }, writing: { ai_draft: true } } },
    tables: {
      formats: { name: "Video script", description: "" },
      ...(opts.item ? { research_items: (q: Query) => (writeOf(q) ? undefined : { data: q.single ? opts.item : asked(q, "eq", "scope", "section") ? [] : [opts.item] }) } : {}),
      prompt_overrides: opts.override ? [{ prompt_key: "draft", text: opts.override }] : [],
      piece_sections: (q) => (writeOf(q) || q.single ? undefined : { data: [{ position: 1, level: 2, heading: "Why weekly" }, ...(opts.under ? [{ position: 2, level: 3, heading: "Under it" }] : [])] }),
    },
  });
  useFakeDb(w.answer, w.rpc);
  const net = stubPublicNet(() => openaiReply(JSON.stringify(reply)));
  try {
    const r = await call(handler, post({ task, piece_id: PIECE, section_id: SECTION, client: "tab-1" }));
    return { r, w, system: String(JSON.parse(String(net.calls[0]?.init?.body ?? "{}")).input?.[0]?.content ?? "") };
  } finally {
    net.restore();
  }
}
const PLAN = [{ type: "table", note: "Weekly against monthly" }];
const FORM = /you choose its form/;

Deno.test("section_draft: with no content plan the AI chooses the form, and is told the format; a company's own prompt gets it too", async () => {
  const plain = await writing("section_draft", {}, { text: "Text." });
  assert.equal(plain.r.status, 200, JSON.stringify(plain.r.body));
  assert.match(plain.system, FORM);
  assert.match(plain.system, /This piece's format: Video script\./);
  const own = await writing("section_draft", {}, { text: "Text." }, { override: "Our own draft prompt." });
  assert.match(own.system, /^Our own draft prompt\./);
  assert.match(own.system, FORM);
});

Deno.test("section_draft: a plan, sub-headings under it, or a one-section piece keep their own rules", async () => {
  assert.doesNotMatch((await writing("section_draft", { structure: PLAN }, { text: "T" })).system, FORM);
  assert.doesNotMatch((await writing("section_draft", {}, { text: "T" }, { under: true })).system, FORM);
  for (const mode of ["off", "beats"]) assert.doesNotMatch((await writing("section_draft", {}, { text: "T" }, { mode })).system, FORM, mode);
});

Deno.test("section_points: parts and extra parts are kept only when the section has a plan", async () => {
  const reply = { titles: [], points: [{ point: "P", direction: "D", evidence: "", refs: [], sub_section: "table" }], extra_sub_sections: [{ heading: "More", why: "x" }], thin: [] };
  const saved = async (section: Record<string, unknown>, answer: unknown = reply) => {
    const x = await writing("section_points", section, answer);
    assert.equal(x.r.status, 200, JSON.stringify(x.r.body));
    return (x.w.wrote("piece_sections", "update")[0].row as { points: { points: { sub_section: string }[]; extra_sub_sections: unknown[] } }).points;
  };
  const planned = await saved({ structure: PLAN });
  assert.equal(planned.points[0].sub_section, "table");
  assert.equal(planned.extra_sub_sections.length, 1);
  const plain = await saved({ structure: null });
  assert.equal(plain.points[0].sub_section, "");
  assert.equal(plain.extra_sub_sections.length, 0);
  // What the AI returns when the two fields are not asked for.
  const bare = await saved({ structure: null }, { titles: [], points: [{ point: "P", direction: "D", evidence: "", refs: [] }], thin: [] });
  assert.equal(bare.points[0].sub_section, "");
});

Deno.test("section_points: research that is copied into the section keeps what is known about its quote", async () => {
  const item = { id: "r1", piece_id: PIECE, scope: "piece", statement: "Fact", quote: "invented words", source_type: "web", secondary: false, status: "approved", sources: { title: "S", url: "https://a.example/" },
    quote_status: "unverified", quote_check: "not_found", quote_checked_at: "2026-12-25T00:00:00Z" };
  const x = await writing("section_points", { structure: null }, { titles: [], points: [{ point: "P", direction: "D", evidence: "", refs: [1] }], thin: [] }, { item });
  assert.equal(x.r.status, 200, JSON.stringify(x.r.body));
  const copy = x.w.wrote("research_items", "insert")[0].row as Record<string, unknown>;
  assert.deepEqual([copy.scope, copy.quote_status, copy.quote_check, copy.quote_checked_at], ["section", "unverified", "not_found", "2026-12-25T00:00:00Z"]);
});
