import assert from "node:assert/strict";
import { type ProseFlag, usableProseFlags } from "./checks.ts";

const TEXT = "Adoption: early. Teams run pilots. Teams run pilots at one site. Costs fell.";
const flag = (original: string, replacement: string, over: Partial<ProseFlag> = {}): ProseFlag => ({ kind: "fragment", original, issue: "clipped", replacement, ...over });

Deno.test("prose flags: keeps passages found exactly once, in text order", () => {
  const out = usableProseFlags([flag("Costs fell.", "Costs fell, which freed budget."), flag("Adoption: early.", "Adoption is still early.")], TEXT);
  assert.deepEqual(out.map((f) => f.original), ["Adoption: early.", "Costs fell."]);
});

Deno.test("prose flags: drops a passage that is missing, repeated, blank, unchanged or has no issue", () => {
  assert.deepEqual(usableProseFlags([
    flag("not there", "x"), flag("Teams run pilots", "x"), flag("  ", "x"), flag("Costs fell.", "Costs fell."), flag("Costs fell.", "x", { issue: " " }),
  ], TEXT), []);
});

Deno.test("prose flags: keeps a question to the writer, with an empty replacement", () => {
  const [f] = usableProseFlags([flag("Costs fell.", " ", { kind: "unexplained", issue: " Why did they fall? " })], TEXT);
  assert.deepEqual(f, { kind: "unexplained", original: "Costs fell.", issue: "Why did they fall?", replacement: "" });
});

Deno.test("prose flags: the first of two overlapping flags wins, and at most 8 are kept", () => {
  assert.deepEqual(usableProseFlags([flag("early. Teams", "a"), flag("Adoption: early.", "b")], TEXT).map((f) => f.replacement), ["a"]);
  const words = Array.from({ length: 12 }, (_, i) => `word${String.fromCharCode(97 + i)}`);
  assert.equal(usableProseFlags(words.map((w) => flag(w, "x")), words.join(" ")).length, 8);
});
