import assert from "node:assert/strict";
import { readReviseRequest, usableEdits } from "./section.ts";
import { type AiBody } from "../../_shared/schemas.ts";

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
