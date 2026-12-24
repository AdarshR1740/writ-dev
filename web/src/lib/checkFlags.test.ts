import { describe, expect, it } from "vitest";
import { toLookAt } from "./checkFlags";
import { LONG_FORM } from "./recipes";
import { type Section } from "./types";

const TEXT = "Costs fell. We won.";
const section = (over: Partial<Section> = {}): Section => ({
  id: "s1", piece_id: "p1", position: 1, level: 2, depth: "standard", heading: "H", purpose: "", expectation_ids: [], status: "writing", brief: null, content: TEXT, ai_draft: null, written_by: null,
  contract_check: { checked_at: "t", results: [
    { expectation_id: "e1", text: "A", status: "met", evidence: "", gap: "" }, { expectation_id: "e2", text: "B", status: "partly", evidence: "", gap: "" }, { expectation_id: "e3", text: "C", status: "missing", evidence: "", gap: "" },
  ] },
  fact_check: { checked_at: "t", rev: 1, flags: [{ sentence: "We won.", kind: "unsupported", issue: "", item_id: null }] },
  grammar_check: { checked_at: "t", rev: 1, found: 4 },
  prose_check: { checked_at: "t", rev: 1, flags: [{ kind: "unexplained", original: "Costs fell.", issue: "", replacement: "" }] },
  content_rev: 1, structure: null, points: null, updated_at: "t", ...over,
});
const only = (check: keyof typeof LONG_FORM.checks) => ({ ...LONG_FORM, checks: { ...LONG_FORM.checks, grammar: false, fact: false, prose: false, contract: false, [check]: true } });

describe("toLookAt", () => {
  it("counts the open flags of facts, Reads well and scope, and grammar only from the open section", () => {
    expect(toLookAt(section(), TEXT, only("fact"))).toBe(1);
    expect(toLookAt(section(), TEXT, only("prose"))).toBe(1);
    expect(toLookAt(section(), TEXT, only("contract"))).toBe(2);
    expect(toLookAt(section(), TEXT, only("grammar"))).toBe(0);
    expect(toLookAt(section(), TEXT, only("grammar"), { fixes: [{ original: "fell", replacement: "dropped", reason: "" }] })).toBe(1);
  });

  it("leaves out a Reads well passage that is gone from the text, or in it twice", () => {
    expect(toLookAt(section(), "We won.", only("prose"))).toBe(0);
    expect(toLookAt(section(), `${TEXT} Costs fell.`, only("prose"))).toBe(0);
  });

  it("does not count scope results for a format with no scope", () => {
    expect(toLookAt(section(), TEXT, { ...only("contract"), contract: { ...LONG_FORM.contract, mode: "off" } })).toBe(0);
  });
});
