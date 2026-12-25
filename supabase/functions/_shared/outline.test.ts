// Run with: deno test --allow-env supabase/functions/_shared/
import assert from "node:assert/strict";
import { familyNote, normaliseLevels, sectionFamily } from "./outline.ts";

Deno.test("normaliseLevels: the first row is a main heading and a sub-heading owes no expectations", () => {
  const out = normaliseLevels([
    { level: 3, depth: "deep", expectations: [1] },
    { level: 3, depth: "deep", expectations: [2] },
    { level: 2, depth: "weird", expectations: [3] },
    { level: 9, expectations: [4] },
  ]);
  assert.deepEqual(out.map((r) => r.level), [2, 3, 2, 2]);
  assert.deepEqual(out.map((r) => r.depth), ["standard", "deep", "standard", "standard"]);
  assert.deepEqual(out.map((r) => r.expectations), [[1], [], [3], [4]]);
});

Deno.test("normaliseLevels: a sub-heading with an unknown depth gets standard", () => {
  assert.equal(normaliseLevels([{ level: 2, expectations: [] }, { level: 3, depth: "huge", expectations: [] }])[1].depth, "standard");
});

Deno.test("sectionFamily and familyNote: a main heading lists its sub-headings; a sub-heading names its parent", () => {
  const rows = [
    { position: 1, heading: "A", level: 2 },
    { position: 2, heading: "a1", purpose: "first", level: 3 },
    { position: 3, heading: "a2", level: 3 },
    { position: 4, heading: "B", level: 2 },
  ];
  assert.deepEqual(sectionFamily(rows, 1).children.map((r) => r.heading), ["a1", "a2"]);
  const sub = sectionFamily(rows, 2);
  assert.equal(sub.parent?.heading, "A");
  assert.deepEqual(sub.siblings.map((r) => r.heading), ["a2"]);
  assert.equal(familyNote(sectionFamily(rows, 4)), "");
  assert.equal(familyNote(sectionFamily(rows, 99)), "");
});
