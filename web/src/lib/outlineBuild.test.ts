import { describe, expect, it } from "vitest";
import { claimKeys, mergeSuggested, draftFromBuilt, draftFromTemplate } from "./outlineBuild";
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
    { heading: "A", purpose: "pa", expectations: [2, 9], sub_headings: [{ heading: "A1", purpose: "p1" }] },
    { heading: "B", purpose: "pb", expectations: [1] },
  ] };
  const keys = () => { let n = 0; return () => `k${++n}`; };
  it("puts sub-headings right after their section and maps expectation numbers to ids, dropping unknown ones", () => {
    const out = draftFromBuilt(built, expectations, true, keys());
    expect(out.map((s) => [s.key, s.level, s.heading, s.depth])).toEqual([["k1", 2, "A", "standard"], ["k2", 3, "A1", "standard"], ["k3", 2, "B", "standard"]]);
    expect(out[0].expectation_ids).toEqual(["e2"]);
  });
  it("leaves out sub-headings when the outline cannot nest", () => {
    expect(draftFromBuilt(built, expectations, false, keys()).map((s) => s.heading)).toEqual(["A", "B"]);
  });
});

describe("draftFromTemplate", () => {
  const plan = [{ type: "answer" as const, note: "plan" }];
  it("puts each direction on its own row by id, keeps the headings and order, and removes the content plan", () => {
    const draft = [{ ...row("new1", "One"), structure: plan }, row("s2", "Two")];
    const out = draftFromTemplate({ sections: [
      { id: "s2", heading: "Two", purpose: "second", expectations: [2] },
      { id: "s1", heading: "One", purpose: "first", expectations: [1, 9] },
    ] }, draft, expectations, (k) => (k === "new1" ? "s1" : k));
    expect(out).toMatchObject([
      { key: "new1", heading: "One", purpose: "first", expectation_ids: ["e1"], structure: [] },
      { key: "s2", heading: "Two", purpose: "second", expectation_ids: ["e2"] },
    ]);
  });
  it("leaves a row alone when nothing in it changed, or when it was not in the answer", () => {
    const draft = [{ ...row("s1", "One"), purpose: "same", structure: plan }, row("s2", "Two")];
    const out = draftFromTemplate({ sections: [{ id: "s1", heading: "One", purpose: "same", expectations: [] }] }, draft, expectations);
    expect(out[0]).toBe(draft[0]);
    expect(out[1]).toBe(draft[1]);
  });
  it("gives a sub-heading no points", () => {
    const out = draftFromTemplate({ sections: [{ id: "s1", heading: "Sub", purpose: "p", expectations: [1] }] }, [row("s1", "Sub", 3)], expectations);
    expect(out[0]).toMatchObject({ purpose: "p", expectation_ids: [] });
  });
  it("fills an empty outline with the template's headings", () => {
    const out = draftFromTemplate({ sections: [{ id: null, heading: "The challenge", purpose: "p", expectations: [2] }] }, [], expectations, (k) => k, () => "k1");
    expect(out).toEqual([{ key: "k1", level: 2, depth: "standard", heading: "The challenge", purpose: "p", expectation_ids: ["e2"], structure: [] }]);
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
