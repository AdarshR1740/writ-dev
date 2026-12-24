import { describe, expect, it } from "vitest";
import { outlineSig, savable, saveProblem } from "./outlineDraft";
import type { Draft } from "./outlineRows";

const row = (over: Partial<Draft> = {}): Draft => ({ key: "k1", level: 2, depth: "standard", heading: " Why ", purpose: " Because ", expectation_ids: ["e1"], structure: [{ type: "answer", note: " Short " }, { type: "bullets", note: "  " }], ...over });

describe("outlineDraft", () => {
  it("saves only sections with a heading, trimmed, with empty blocks dropped", () => {
    expect(savable([row(), row({ key: "k2", heading: "  " })])).toEqual([
      { id: "k1", level: 2, depth: "standard", heading: "Why", purpose: "Because", expectation_ids: ["e1"], structure: [{ type: "answer", note: "Short" }] },
    ]);
  });
  it("gives equal strings for the same outline however it is spaced, and different ones for a real change", () => {
    const a = outlineSig([row()]);
    expect(outlineSig([row({ heading: "Why", purpose: "Because" })])).toBe(a);
    expect(outlineSig([row({ purpose: "Other" })])).not.toBe(a);
    expect(outlineSig([row({ level: 3 })])).not.toBe(a);
  });
  it("saves a row under the id the database gave it", () => {
    expect(savable([row({ key: "new1" })], (k) => (k === "new1" ? "saved-id" : k))[0].id).toBe("saved-id");
  });
  it("stops a save that would delete a saved section because its heading was emptied", () => {
    const saved = (k: string) => k === "k1";
    expect(saveProblem([row({ heading: "  " })], saved)).toContain("Give every section a heading");
    // A new row with no heading was never saved: the rest can be.
    expect(saveProblem([row(), row({ key: "k2", heading: "" })], saved)).toBeNull();
    expect(saveProblem([row({ key: "k2", heading: "" }), row({ key: "k3", level: 3 })], () => false)).toContain("above the sub-headings");
    expect(saveProblem([row()], saved)).toBeNull();
  });
});
