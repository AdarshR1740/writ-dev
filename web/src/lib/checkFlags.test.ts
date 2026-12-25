import { describe, expect, it } from "vitest";
import { checkLabel, checksNow, needsRun, openProseFlags, proseKey, toLookAt, type CheckNow } from "./checkFlags";
import { LONG_FORM } from "./recipes";
import { type Section } from "./types";

const TEXT = "Costs fell. We won.";
const section = (over: Partial<Section> = {}): Section => ({
  id: "s1", piece_id: "p1", position: 1, level: 2, depth: "standard", heading: "H", purpose: "", expectation_ids: ["e1", "e2", "e3"], status: "writing", brief: null, content: TEXT, ai_draft: null, written_by: null,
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
    expect(toLookAt(section(), TEXT, only("grammar"), { fixes: [{ original: "fell", replacement: "dropped", reason: "" }, { original: "gone", replacement: "left", reason: "" }] })).toBe(1);
  });

  it("leaves out a Reads well passage that is gone from the text, or in it twice", () => {
    expect(toLookAt(section(), "We won.", only("prose"))).toBe(0);
    expect(toLookAt(section(), `${TEXT} Costs fell.`, only("prose"))).toBe(0);
  });

  it("does not count scope results for a format with no scope", () => {
    expect(toLookAt(section(), TEXT, { ...only("contract"), contract: { ...LONG_FORM.contract, mode: "off" } })).toBe(0);
  });

  it("does not count scope results for points the section no longer covers", () => {
    expect(toLookAt(section({ expectation_ids: ["e1", "e3"] }), TEXT, only("contract"))).toBe(1);
  });
});

describe("openProseFlags", () => {
  it("hides a flag once its replacement is in the text, also when that keeps the passage", () => {
    const s = section({ prose_check: { checked_at: "t", rev: 1, flags: [{ kind: "unexplained", original: "Costs fell.", issue: "", replacement: "Costs fell. That freed budget." }] } });
    expect(openProseFlags(s, TEXT)).toHaveLength(1);
    expect(openProseFlags(s, "Costs fell. That freed budget.")).toEqual([]);
  });

  it("shows an ignored passage again when a later run flags it", () => {
    const s = section();
    const ignored = s.prose_check!.flags.map((f) => proseKey(s, f));
    expect(openProseFlags(s, TEXT, ignored)).toEqual([]);
    expect(openProseFlags(section({ prose_check: { ...s.prose_check!, checked_at: "later" } }), TEXT, ignored)).toHaveLength(1);
  });
});

describe("checksNow", () => {
  const one = (over: Partial<Section>, check: keyof typeof LONG_FORM.checks, text = TEXT) => checksNow(section(over), text, only(check), {})[0];

  it("is current only while the text is exactly what the check ran on", () => {
    expect(one({}, "fact").state).toBe("current");
    expect(one({}, "fact", `${TEXT} More.`).state).toBe("stale");
    expect(one({ content_rev: 2 }, "fact").state).toBe("stale");
    expect(one({ fact_check: null }, "fact").state).toBe("never");
    const rev = { ...section().contract_check!, rev: 1 };
    expect(one({ contract_check: rev }, "contract").state).toBe("current");
    expect(one({ contract_check: rev, expectation_ids: ["e1", "e9"] }, "contract").state).toBe("stale");
  });

  it("says how many grammar suggestions are gone, but not once they are here again", () => {
    expect(one({}, "grammar").lost).toBe(4);
    expect(checksNow(section(), TEXT, only("grammar"), { fixes: [] })[0].lost).toBe(0);
  });

  it("leaves out the checks that the format has off", () => {
    expect(checksNow(section(), TEXT, only("prose"), {}).map((c) => c.name)).toEqual(["prose"]);
  });
});

describe("checkLabel and needsRun", () => {
  const check = (over: Partial<CheckNow> = {}): CheckNow => ({ name: "fact", state: "current", open: 0, lost: 0, noPoints: false, ...over });
  it.each<[string, Partial<CheckNow>, boolean, boolean, boolean]>([
    ["Facts · not run", { state: "never" }, false, false, true],
    ["✓ Facts", {}, false, false, false],
    ["! Facts · 1", { open: 1 }, false, false, false],
    ["Facts · out of date", { state: "stale" }, false, false, true],
    ["! Facts · 1 · out of date", { state: "stale", open: 1 }, false, false, true],
    ["Facts · running…", { open: 1 }, true, false, false],
    ["Facts · failed", { open: 1 }, false, true, true],
    ["Scope · no points", { name: "contract", state: "never", noPoints: true }, false, false, false],
    ["Grammar · run again", { name: "grammar", lost: 3 }, false, false, true],
    ["Grammar · run again", { name: "grammar", lost: 3, state: "stale" }, false, false, true],
  ])("%s", (label, over, running, failed, runs) => {
    expect(checkLabel(check(over), running, failed)).toBe(label);
    expect(needsRun(check(over), failed)).toBe(runs);
  });
});
