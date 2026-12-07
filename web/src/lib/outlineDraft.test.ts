import { describe, expect, it } from "vitest";
import { outlineSig, savable } from "./outlineDraft";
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
});
