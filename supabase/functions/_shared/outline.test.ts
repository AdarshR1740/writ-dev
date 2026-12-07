// Run with: deno test --allow-env supabase/functions/_shared/
import assert from "node:assert/strict";
import { applyOutlineChanges, cleanBlocks, familyNote, normaliseLevels, sectionFamily, type OutlineChange } from "./outline.ts";

const sec = (position: number, heading: string, level = 2, extra: Record<string, unknown> = {}) => ({
  position, heading, purpose: `${heading} purpose`, expectations: [] as number[], blocks: [] as { type: string; note: string }[], level, ...extra,
});
const change = (c: Partial<OutlineChange>): OutlineChange => ({
  kind: "", position: 0, after: 0, index: 0, heading: "", purpose: "", expectations: [], blocks: [], check: "", ...c,
});
const headings = (r: { rows: { heading: string }[] }) => r.rows.map((x) => x.heading);

Deno.test("cleanBlocks: keeps known types with a note, trims, and stops at 8", () => {
  const many = Array.from({ length: 10 }, (_, i) => ({ type: "paragraph", note: `n${i}` }));
  assert.equal(cleanBlocks(many).length, 8);
  assert.deepEqual(cleanBlocks([{ type: "bullets", note: "  keep  " }, { type: "nope", note: "x" }, { type: "table", note: "   " }]), [
    { type: "bullets", note: "keep" },
  ]);
});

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

Deno.test("applyOutlineChanges: no changes returns the outline as it was", () => {
  const r = applyOutlineChanges([sec(1, "A"), sec(2, "B")], 3, []);
  assert.deepEqual(headings(r), ["A", "B"]);
  assert.equal(r.title, null);
  assert.deepEqual(r.summary, { edited: 0, added: 0, moved: 0, blocks: 0 });
});

Deno.test("applyOutlineChanges: edit_title needs a different, short, non-empty title", () => {
  const run = (heading: string) => applyOutlineChanges([sec(1, "A")], 3, [change({ kind: "edit_title", heading })], "Old title").title;
  assert.equal(run("  New   title "), "New title");
  assert.equal(run("Old title"), null);
  assert.equal(run("   "), null);
  assert.equal(run("x".repeat(121)), null);
});

Deno.test("applyOutlineChanges: edit_section changes heading and purpose, and counts one edit", () => {
  const r = applyOutlineChanges([sec(1, "A"), sec(2, "B")], 3, [change({ kind: "edit_section", position: 1, heading: "A2", purpose: "new purpose" })]);
  assert.equal(r.rows[0].heading, "A2");
  assert.equal(r.rows[0].purpose, "new purpose");
  assert.equal(r.summary.edited, 1);
});

Deno.test("applyOutlineChanges: refuses a heading that already exists, in any case", () => {
  const r = applyOutlineChanges([sec(1, "A"), sec(2, "B")], 3, [change({ kind: "edit_section", position: 1, heading: " b " })]);
  assert.equal(r.rows[0].heading, "A");
  assert.equal(r.summary.edited, 0);
});

Deno.test("applyOutlineChanges: expectations are added only for main headings, in range, once", () => {
  const r = applyOutlineChanges(
    [sec(1, "A", 2, { expectations: [1] }), sec(2, "B", 3)],
    3,
    [
      change({ kind: "edit_section", position: 1, expectations: [1, 2, 2, 9, 0, 1.5] }),
      change({ kind: "edit_section", position: 2, expectations: [1, 2] }),
    ],
  );
  assert.deepEqual(r.rows[0].expectations, [1, 2]);
  assert.deepEqual(r.rows[1].expectations, []);
});

Deno.test("applyOutlineChanges: an unknown section is ignored", () => {
  const r = applyOutlineChanges([sec(1, "A")], 3, [change({ kind: "edit_section", position: 7, heading: "Z" }), change({ kind: "add_block", position: 7, blocks: [{ type: "bullets", note: "n" }] })]);
  assert.deepEqual(r.summary, { edited: 0, added: 0, moved: 0, blocks: 0 });
});

Deno.test("applyOutlineChanges: add_section places a new main heading after the given section, or first", () => {
  const after = applyOutlineChanges([sec(1, "A"), sec(2, "B")], 3, [change({ kind: "add_section", after: 1, heading: "New" })]);
  assert.deepEqual(headings(after), ["A", "New", "B"]);
  assert.equal(after.summary.added, 1);
  assert.equal(after.rows[1].origin, null);
  const first = applyOutlineChanges([sec(1, "A")], 3, [change({ kind: "add_section", after: 0, heading: "New" })]);
  assert.deepEqual(headings(first), ["New", "A"]);
});

Deno.test("applyOutlineChanges: add_section goes after the sub-headings of the section it follows", () => {
  const r = applyOutlineChanges([sec(1, "A"), sec(2, "a1", 3), sec(3, "B")], 3, [change({ kind: "add_section", after: 1, heading: "New" })]);
  assert.deepEqual(headings(r), ["A", "a1", "New", "B"]);
});

Deno.test("applyOutlineChanges: sections added after the same place keep their order", () => {
  const r = applyOutlineChanges([sec(1, "A"), sec(2, "B")], 3, [
    change({ kind: "add_section", after: 1, heading: "N1" }),
    change({ kind: "add_section", after: 1, heading: "N2" }),
  ]);
  assert.deepEqual(headings(r), ["A", "N1", "N2", "B"]);
});

Deno.test("applyOutlineChanges: add_section ignores an empty or repeated heading and an unknown place", () => {
  const r = applyOutlineChanges([sec(1, "A")], 3, [
    change({ kind: "add_section", after: 1, heading: "  " }),
    change({ kind: "add_section", after: 1, heading: "a" }),
    change({ kind: "add_section", after: 5, heading: "Nowhere" }),
    change({ kind: "add_section", after: 1.5, heading: "Half" }),
  ]);
  assert.deepEqual(headings(r), ["A"]);
  assert.equal(r.summary.added, 0);
});

Deno.test("applyOutlineChanges: a new section gets only valid, unique expectations", () => {
  const r = applyOutlineChanges([sec(1, "A")], 3, [change({ kind: "add_section", after: 1, heading: "N", expectations: [3, 3, 4, 0] })]);
  assert.deepEqual(r.rows[1].expectations, [3]);
});

Deno.test("applyOutlineChanges: move_section moves a main heading together with its sub-headings", () => {
  const r = applyOutlineChanges([sec(1, "A"), sec(2, "a1", 3), sec(3, "B"), sec(4, "C")], 3, [change({ kind: "move_section", position: 1, after: 3 })]);
  assert.deepEqual(headings(r), ["B", "A", "a1", "C"]);
  assert.equal(r.summary.moved, 1);
});

Deno.test("applyOutlineChanges: move_section can put a section first", () => {
  const r = applyOutlineChanges([sec(1, "A"), sec(2, "B")], 3, [change({ kind: "move_section", position: 2, after: 0 })]);
  assert.deepEqual(headings(r), ["B", "A"]);
});

Deno.test("applyOutlineChanges: move_section refuses a sub-heading, itself, its own group and an unknown place", () => {
  const rows = [sec(1, "A"), sec(2, "a1", 3), sec(3, "B")];
  for (const c of [
    change({ kind: "move_section", position: 2, after: 3 }),
    change({ kind: "move_section", position: 1, after: 1 }),
    change({ kind: "move_section", position: 1, after: 2 }),
    change({ kind: "move_section", position: 1, after: 9 }),
  ]) {
    const r = applyOutlineChanges(rows, 3, [c]);
    assert.deepEqual(headings(r), ["A", "a1", "B"], JSON.stringify(c));
    assert.equal(r.summary.moved, 0);
  }
});

Deno.test("applyOutlineChanges: nothing is removed by any change", () => {
  const rows = [sec(1, "A"), sec(2, "a1", 3), sec(3, "B"), sec(4, "C")];
  const r = applyOutlineChanges(rows, 3, [
    change({ kind: "move_section", position: 3, after: 0 }),
    change({ kind: "move_section", position: 1, after: 4 }),
    change({ kind: "edit_section", position: 4, heading: "C2" }),
  ]);
  assert.equal(r.rows.length, 4);
  assert.deepEqual([...headings(r)].sort(), ["A", "B", "C2", "a1"]);
});

Deno.test("applyOutlineChanges: add_block inserts at an index, or appends, and stops at 8 blocks", () => {
  const base = sec(1, "A", 2, { blocks: [{ type: "paragraph", note: "p1" }, { type: "paragraph", note: "p2" }] });
  const at = applyOutlineChanges([base], 3, [change({ kind: "add_block", position: 1, index: 2, blocks: [{ type: "bullets", note: "b" }] })]);
  assert.deepEqual(at.rows[0].blocks.map((b) => b.note), ["p1", "b", "p2"]);
  assert.equal(at.summary.blocks, 1);
  const end = applyOutlineChanges([base], 3, [change({ kind: "add_block", position: 1, index: 0, blocks: [{ type: "bullets", note: "b" }] })]);
  assert.deepEqual(end.rows[0].blocks.map((b) => b.note), ["p1", "p2", "b"]);
  const full = sec(1, "A", 2, { blocks: Array.from({ length: 8 }, (_, i) => ({ type: "paragraph", note: `p${i}` })) });
  const over = applyOutlineChanges([full], 3, [change({ kind: "add_block", position: 1, blocks: [{ type: "bullets", note: "b" }] })]);
  assert.equal(over.rows[0].blocks.length, 8);
  assert.equal(over.summary.blocks, 0);
});

Deno.test("applyOutlineChanges: add_block with only invalid blocks does nothing", () => {
  const r = applyOutlineChanges([sec(1, "A")], 3, [change({ kind: "add_block", position: 1, blocks: [{ type: "nope", note: "x" }] })]);
  assert.equal(r.rows[0].blocks.length, 0);
});

Deno.test("applyOutlineChanges: edit_block replaces one block, and ignores an index out of range", () => {
  const base = sec(1, "A", 2, { blocks: [{ type: "paragraph", note: "p1" }] });
  const ok = applyOutlineChanges([base], 3, [change({ kind: "edit_block", position: 1, index: 1, blocks: [{ type: "table", note: "t" }] })]);
  assert.deepEqual(ok.rows[0].blocks, [{ type: "table", note: "t" }]);
  assert.equal(ok.summary.edited, 1);
  for (const index of [0, 2]) {
    const r = applyOutlineChanges([base], 3, [change({ kind: "edit_block", position: 1, index, blocks: [{ type: "table", note: "t" }] })]);
    assert.deepEqual(r.rows[0].blocks, [{ type: "paragraph", note: "p1" }]);
  }
});

Deno.test("applyOutlineChanges: only the first 12 changes are read", () => {
  const changes = Array.from({ length: 14 }, (_, i) => change({ kind: "add_section", after: 0, heading: `N${i}` }));
  assert.equal(applyOutlineChanges([sec(1, "A")], 3, changes).summary.added, 12);
});

Deno.test("applyOutlineChanges: does not change the rows it was given", () => {
  const rows = [sec(1, "A", 2, { expectations: [1] })];
  applyOutlineChanges(rows, 3, [change({ kind: "edit_section", position: 1, expectations: [2] })]);
  assert.deepEqual(rows[0].expectations, [1]);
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
