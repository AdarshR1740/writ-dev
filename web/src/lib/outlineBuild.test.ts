import { describe, expect, it } from "vitest";
import { claimKeys, mergeSuggested, draftFromBuilt, draftFromFix, readyNote, seoFixedNote, seoFailedNote, withStructure } from "./outlineBuild";
import type { Draft } from "./outlineRows";

const row = (key: string, heading: string, level: 2 | 3 = 2): Draft => ({ key, level, depth: "standard", heading, purpose: "", expectation_ids: [], structure: [] });
const expectations = [{ id: "e1" }, { id: "e2" }] as Parameters<typeof draftFromBuilt>[1];

describe("claimKeys", () => {
  it("keeps the key of a section with the same heading, ignoring case and spaces", () => {
    const keyFor = claimKeys([row("a", "Why it matters")], () => "new");
    expect(keyFor("  why IT matters ")).toBe("a");
  });
  it("matches each existing section once, so two equal headings stay two sections", () => {
    const keyFor = claimKeys([row("a", "Same")], () => "new");
    expect([keyFor("Same"), keyFor("Same")]).toEqual(["a", "new"]);
  });
  it("makes a new key for a heading that did not exist", () => {
    expect(claimKeys([row("a", "One")], () => "fresh")("Two")).toBe("fresh");
  });
});

describe("draftFromBuilt", () => {
  const built = { sections: [
    { heading: "A", purpose: "pa", expectations: [2, 9], sub_headings: [{ heading: "A1", purpose: "p1", depth: "deep" }] },
    { heading: "B", purpose: "pb", expectations: [1] },
  ] };
  const keys = () => { let n = 0; return () => `k${++n}`; };
  it("puts sub-headings right after their section and maps expectation numbers to ids, dropping unknown ones", () => {
    const out = draftFromBuilt(built, expectations, true, keys());
    expect(out.map((s) => [s.key, s.level, s.heading, s.depth])).toEqual([["k1", 2, "A", "standard"], ["k2", 3, "A1", "deep"], ["k3", 2, "B", "standard"]]);
    expect(out[0].expectation_ids).toEqual(["e2"]);
  });
  it("leaves out sub-headings when the outline cannot nest", () => {
    expect(draftFromBuilt(built, expectations, false, keys()).map((s) => s.heading)).toEqual(["A", "B"]);
  });
});

describe("draftFromFix", () => {
  it("turns the fix into rows with level 2 unless it says 3, and a default depth", () => {
    const out = draftFromFix({ reply: "", sections: [
      { heading: "H", purpose: "p", expectations: [1], blocks: [{ type: "answer", note: "n" }], level: 3, depth: "nope" },
      { heading: "I", purpose: "q", expectations: [], blocks: [] },
    ] }, expectations, (h) => `k-${h}`);
    expect(out.map((s) => [s.key, s.level, s.depth, s.expectation_ids])).toEqual([["k-H", 3, "standard", ["e1"]], ["k-I", 2, "standard", []]]);
    expect(out[0].structure).toEqual([{ type: "answer", note: "n" }]);
  });
});

describe("withStructure", () => {
  it("matches blocks by position from 1 and gives none to a row the AI skipped", () => {
    const out = withStructure([row("a", "A"), row("b", "B")], [{ position: 2, blocks: [{ type: "answer", note: "x" }] }]);
    expect(out[0].structure).toEqual([]);
    expect(out[1].structure).toEqual([{ type: "answer", note: "x" }]);
  });
});

describe("notes", () => {
  it("says nothing about sub-headings when there are none", () => {
    expect(readyNote([row("a", "A")])).toBe("The outline is ready. Edit it as you like, then confirm it.");
  });
  it("counts sub-headings and the sections that have them", () => {
    const text = readyNote([row("a", "A"), row("b", "A1", 3), row("c", "A2", 3), row("d", "B")]);
    expect(text).toContain("with 2 sub-headings under 1 of its sections");
    expect(readyNote([row("a", "A"), row("b", "A1", 3)])).toContain("with 1 sub-heading under");
  });
  it("words the fixed and failed notes by count", () => {
    expect(seoFixedNote(1, { closed: 1, open: 0 })).toContain("flagged 1 issue;");
    expect(seoFixedNote(2, { closed: 1, open: 1 })).toContain("flagged 2 issues;");
    expect(seoFixedNote(2, { closed: 1, open: 1 })).toContain("1 is now fixed, 1 still open");
    expect(seoFailedNote(0, new Error("boom"))).toContain("checks didn't finish (boom)");
    expect(seoFailedNote(2, new Error("boom"))).toContain("changes for 2 things");
  });
});

describe("mergeSuggested", () => {
  const old = { ...row("a", "Intro"), purpose: "Hook", expectation_ids: ["e1"], structure: [{ type: "answer" as const, note: "plan" }] };
  it("leaves a section the AI did not change exactly as it was, content plan included", () => {
    const r = mergeSuggested([old], [{ heading: " intro ", purpose: "Hook", expectations: [1] }], expectations, true, () => "new");
    expect(r.merged[0]).toBe(old);
    expect(r.note).toBe("Updated 0 of 1 sections. The others are untouched.");
  });
  it("keeps the key and content plan of a changed section, and gives a new one a new key", () => {
    const r = mergeSuggested([old], [{ heading: "Intro", purpose: "New", expectations: [1] }, { heading: "Extra", purpose: "x", expectations: [] }], expectations, true, () => "new");
    expect(r.merged[0]).toMatchObject({ key: "a", purpose: "New", structure: old.structure });
    expect(r.merged[1]).toMatchObject({ key: "new", structure: [] });
    expect(r.changed).toBe(2);
  });
  it("counts dropped sections, and never makes the first row or a non-free outline a sub-heading", () => {
    const r = mergeSuggested([old, row("b", "Gone")], [{ heading: "Intro", purpose: "Hook", expectations: [1], level: 3 }], expectations, false, () => "new");
    expect(r.dropped).toBe(1);
    expect(r.merged[0].level).toBe(2);
    expect(r.note).toContain("and removed 1");
  });
  it("gives a sub-heading no expectations", () => {
    const r = mergeSuggested([], [{ heading: "A", purpose: "", expectations: [1] }, { heading: "B", purpose: "", expectations: [1], level: 3 }], expectations, true, () => "k");
    expect(r.merged.map((s) => [s.level, s.expectation_ids])).toEqual([[2, ["e1"]], [3, []]]);
  });
});
