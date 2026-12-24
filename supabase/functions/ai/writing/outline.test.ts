// "Create outline" and "Ask AI" on the Outline step. Spec: docs/specs/outline-redesign.md, criteria 10, 21 and 40.
import assert from "node:assert/strict";
import { call, jsonResponse, loadHandler, PIECE, post, signIn, stubPublicNet, useFakeDb, USER } from "../../_shared/test-harness.ts";
import { openaiReply, world, writeOf } from "../../_shared/test-world.ts";
import { fillTemplate, type TemplateRow } from "./outline.ts";

const handler = await loadHandler(new URL("../index.ts", import.meta.url).href);

const TEMPLATE = ["The customer", "The problem", "The result"];
const SAVED = [
  { id: "s1", position: 1, level: 2, heading: "The customer", purpose: "Old one", expectation_ids: ["e1"] },
  { id: "s2", position: 2, level: 2, heading: "My own heading", purpose: "Old two", expectation_ids: ["e2", "gone"] },
];

async function run(task: string, outline: Record<string, unknown>, sections: unknown[], reply: unknown) {
  signIn(USER);
  const w = await world({
    provider: "openai", piece: { stage: "outline", recipe: { outline } },
    tables: {
      piece_sections: (q) => (writeOf(q) ? undefined : { data: sections }),
      piece_contracts: { core_question: "Why?", expectations: [{ id: "e1", text: "Cost" }, { id: "e2", text: "Owner" }] },
      threads: { id: "t1" },
    },
  });
  useFakeDb(w.answer, w.rpc);
  const net = stubPublicNet(() => (reply === null ? jsonResponse({}, 500) : openaiReply(JSON.stringify(reply))));
  try {
    const r = await call(handler, post({ task, piece_id: PIECE, client: "tab-1" }));
    const sent = net.calls.map((c) => JSON.parse(String(c.init?.body ?? "{}")));
    return { r, w, sent, text: JSON.stringify(sent[0]?.input ?? "") };
  } finally {
    net.restore();
  }
}

const rows: TemplateRow[] = TEMPLATE.map((heading, i) => ({ id: `s${i + 1}`, heading, purpose: `old ${i + 1}`, expectations: [1] }));

Deno.test("template outline: directions go on the headings by number, and the headings and their order never change", () => {
  const out = fillTemplate(rows, [{ number: 3, purpose: " Third ", expectations: [2, 2, 9, 0] }, { number: 1, purpose: "First", expectations: [] }], 2);
  assert.deepEqual(out.map((r) => r.heading), TEMPLATE);
  assert.deepEqual(out[0], { id: "s1", heading: "The customer", purpose: "First", expectations: [] });
  assert.deepEqual(out[2], { id: "s3", heading: "The result", purpose: "Third", expectations: [2] });
  // The one the AI left out keeps what it had.
  assert.equal(out[1], rows[1]);
});

Deno.test("template outline: an unknown number or an empty direction changes nothing", () => {
  assert.deepEqual(fillTemplate(rows, [{ number: 4, purpose: "x", expectations: [] }, { number: 1, purpose: "  ", expectations: [] }], 2), rows);
});

Deno.test("outline_build in a template format: uses the headings the outline has now", async () => {
  const x = await run("outline_build", { mode: "fixed", template: TEMPLATE }, SAVED, { sections: [{ number: 1, purpose: "New one", expectations: [2] }] });
  assert.equal(x.r.status, 200, JSON.stringify(x.r.body));
  assert.match(x.text, /1\. The customer\\n2\. My own heading/);
  assert.deepEqual(x.r.body.sections, [
    { id: "s1", heading: "The customer", purpose: "New one", expectations: [2] },
    { id: "s2", heading: "My own heading", purpose: "Old two", expectations: [2] },
  ]);
  assert.ok(!JSON.stringify(x.sent[0].text ?? {}).includes("sub_headings"));
});

Deno.test("outline_build in a template format: an empty outline gets the format's headings", async () => {
  const x = await run("outline_build", { mode: "fixed", template: TEMPLATE }, [], { sections: TEMPLATE.map((_h, i) => ({ number: i + 1, purpose: `Does ${i + 1}`, expectations: [] })) });
  assert.equal(x.r.status, 200, JSON.stringify(x.r.body));
  assert.deepEqual((x.r.body.sections as TemplateRow[]).map((s) => [s.id, s.heading, s.purpose]), TEMPLATE.map((h, i) => [null, h, `Does ${i + 1}`]));
});

Deno.test("outline_build in a template format: no usable direction is an error, not an empty success", async () => {
  const x = await run("outline_build", { mode: "fixed", template: TEMPLATE }, SAVED, { sections: [] });
  assert.equal(x.r.status, 400);
  assert.match(String(x.r.body.error), /didn't return an outline/);
});

Deno.test("outline_build in a free outline: sections and sub-headings, with no depth", async () => {
  const x = await run("outline_build", { mode: "free" }, [], { sections: [{ heading: " A ", purpose: "p", expectations: [1, 1], sub_headings: [{ heading: "A1", purpose: "q" }, { heading: " ", purpose: "" }] }] });
  assert.deepEqual(x.r.body.sections, [{ heading: "A", purpose: "p", expectations: [1], sub_headings: [{ heading: "A1", purpose: "q" }] }]);
});

Deno.test("outline_suggest: works in every format with sections, and a template format never gets a sub-heading", async () => {
  const reply = { reply: "Done.", sections: [{ heading: "The customer", purpose: "p", expectations: [1] }, { heading: "The problem", purpose: "q", expectations: [], level: 3 }] };
  const x = await run("outline_suggest", { mode: "fixed", template: TEMPLATE, ai_thread: false }, [], reply);
  assert.equal(x.r.status, 200, JSON.stringify(x.r.body));
  assert.match(x.text, /usual headings: The customer; The problem; The result/);
  const saved = x.w.wrote("thread_messages", "insert").at(-1)!.row as { payload: { sections: { level: number }[] } };
  assert.deepEqual(saved.payload.sections.map((s) => s.level), [2, 2]);
  for (const mode of ["off", "beats"]) assert.equal((await run("outline_suggest", { mode }, [], reply)).r.status, 400, mode);
});
