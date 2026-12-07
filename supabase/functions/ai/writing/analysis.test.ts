// Run with: deno test --allow-env --allow-net=127.0.0.1,192.0.2.1 --allow-read=supabase/functions supabase/functions/ai/writing/
import assert from "node:assert/strict";
import { buildFixProposals, type FixContext, type RawFix } from "./analysis.ts";

const ctx = (over: Partial<FixContext> = {}): FixContext => ({
  items: [{ id: "i1", statement: "Off topic" }, { id: "i2", statement: "On topic" }],
  points: [{ id: "p1", text: "First" }, { id: "p2", text: "Second" }],
  validRefs: new Set(["gap-0", "drift-0"]),
  openGaps: new Map([["gap-0", "No proof for point 2"]]),
  gapPointIds: new Set(["p2"]),
  canEditScope: true,
  canAddSections: true,
  maxPoints: 7,
  withGaps: false,
  nothingToFix: false,
  ...over,
});
const fix = (over: Partial<RawFix>): RawFix => ({ type: "reject_item", why: " Why ", item: 0, point: 0, text: "", heading: "", purpose: "", points: [], resolves: [], ...over });

Deno.test("analysis fix: rejects an item once, and never settles a gap", () => {
  const out = buildFixProposals([fix({ item: 1, resolves: ["drift-0", "gap-0", "nope"] }), fix({ item: 1 })], ctx());
  assert.equal(out.length, 1);
  assert.deepEqual(out[0], { id: "reject_item-1", type: "reject_item", why: "Why", item_id: "i1", item_text: "Off topic", resolves: ["drift-0"] });
});

Deno.test("analysis fix: keeps at least one scope point, and skips an edit that changes nothing", () => {
  const out = buildFixProposals([
    fix({ type: "remove_point", point: 1 }),
    fix({ type: "remove_point", point: 2 }),
    fix({ type: "edit_point", point: 1, text: "First" }),
  ], ctx());
  assert.deepEqual(out.map((o) => `${o.type}:${o.point_id}`), ["remove_point:p1"]);
});

Deno.test("analysis fix: a format without scope or sections gets neither", () => {
  const out = buildFixProposals([
    fix({ type: "edit_point", point: 1, text: "New" }),
    fix({ type: "add_point", text: "Extra" }),
    fix({ type: "add_section", points: [2], heading: "H", purpose: "P" }),
  ], ctx({ canEditScope: false, canAddSections: false }));
  assert.equal(out.length, 0);
});

Deno.test("analysis fix: a section covers only gap points, once", () => {
  const out = buildFixProposals([
    fix({ type: "add_section", points: [1, 2, 2], heading: "H", purpose: "P" }),
    fix({ type: "add_section", points: [2], heading: "H2", purpose: "P" }),
  ], ctx());
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].point_ids, ["p2"]);
});

Deno.test("analysis fix: a search needs the writer's ask and an open gap, and is not repeated", () => {
  const search = fix({ type: "research_gap", text: "how weekly planning works", resolves: ["gap-0"] });
  assert.equal(buildFixProposals([search], ctx()).length, 0);
  const out = buildFixProposals([search, search], ctx({ withGaps: true }));
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].resolves, ["gap-0"]);
  assert.equal(out[0].gap_text, "No proof for point 2");
});

Deno.test("analysis fix: an aligned check proposes nothing, and no more than the point limit is added", () => {
  assert.equal(buildFixProposals([fix({ item: 1 })], ctx({ nothingToFix: true })).length, 0);
  const out = buildFixProposals([fix({ type: "add_point", text: "A" }), fix({ type: "add_point", text: "B" })], ctx({ maxPoints: 3 }));
  assert.equal(out.length, 1);
});
