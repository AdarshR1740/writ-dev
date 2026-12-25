// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LONG_FORM } from "../../lib/recipes";
import { type ProseFlag, type Section } from "../../lib/types";

vi.mock("../../lib/showCosts", () => ({ useShowCosts: () => false }));
vi.mock("../WriteLike", () => ({ WriteLikeRow: () => null }));
vi.mock("../ui", () => ({
  AiAction: ({ label, payload }: { label: string; payload: { task: string } }) => <button type="button">{`${label} ${payload.task}`}</button>,
}));

import { openProseFlags, proseKey } from "../../lib/checkFlags";
import { SectionChecks } from "./SectionChecks";

const FLAGS: ProseFlag[] = [
  { kind: "fragment", original: "Adoption: early.", issue: "Not a full sentence.", replacement: "Adoption costs $& less early on." },
  { kind: "unexplained", original: "Costs fell.", issue: "Why did they fall?", replacement: "" },
];
const TEXT = "Adoption: early. Costs fell.";
const section = (over: Partial<Section> = {}): Section => ({
  id: "s1", piece_id: "p1", position: 1, level: 2, depth: "standard", heading: "H", purpose: "", expectation_ids: [], status: "writing",
  brief: null, content: TEXT, ai_draft: null, written_by: null, contract_check: null, fact_check: null, grammar_check: null,
  prose_check: { checked_at: "2026-03-01T00:00:00Z", rev: 1, flags: FLAGS }, content_rev: 1, structure: null, points: null, updated_at: "2026-03-01T00:00:00Z", ...over,
});

function Host({ s = section(), prose = true }: { s?: Section; prose?: boolean }) {
  const [text, setText] = useState(s.content);
  const [ignored, setIgnored] = useState<string[]>([]);
  return (
    <>
      <output>{text}</output>
      <SectionChecks section={s} recipe={{ ...LONG_FORM, checks: { ...LONG_FORM.checks, prose } }} allSections={[s]} text={text} setText={setText}
        unsaved={false} unchanged={text === s.content} lockedOut={false} fixes={null} setFixes={() => {}} proseFlags={openProseFlags(s, text, ignored)}
        ignoreProse={(f) => setIgnored((all) => [...all, proseKey(s, f)])} setNote={() => {}} onChanged={() => {}} number={() => 0} onSource={() => {}} />
    </>
  );
}

afterEach(cleanup);

describe("Reads well check", () => {
  it("lists the passages; one with no replacement can only be ignored", () => {
    render(<Host />);
    expect(screen.getByText(/2 passages to look at/)).toBeTruthy();
    expect(screen.getByText("Why did they fall?")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Accept" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Ignore" })).toHaveLength(2);
    expect(screen.queryByText(/score/i)).toBeNull();
  });

  it("accept puts the replacement in as written, and the check then shows as out of date", () => {
    render(<Host />);
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(screen.getByRole("status").textContent).toBe("Adoption costs $& less early on. Costs fell.");
    expect(screen.getByText("Edited since the last check. Check again.")).toBeTruthy();
    expect(screen.queryByText("Not a full sentence.")).toBeNull();
  });

  it("a replacement that keeps the passage is applied once, and stays hidden after a reload", () => {
    const flag: ProseFlag = { kind: "unexplained", original: "Costs fell.", issue: "No reason.", replacement: "Costs fell. That freed budget." };
    const s = section({ prose_check: { checked_at: "t", rev: 1, flags: [flag] } });
    render(<Host s={s} />);
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    expect(openProseFlags(s, "Costs fell. That freed budget.", [])).toEqual([]);
  });

  it("a passage ignored in one run shows again when a later run flags it", () => {
    const s = section();
    const later = section({ prose_check: { ...s.prose_check!, checked_at: "2026-03-02T00:00:00Z" } });
    const ignored = FLAGS.map((f) => proseKey(s, f));
    expect(openProseFlags(s, TEXT, ignored)).toEqual([]);
    expect(openProseFlags(later, TEXT, ignored)).toHaveLength(2);
  });

  it("ignore hides the passage and leaves the text alone", () => {
    render(<Host />);
    for (const b of screen.getAllByRole("button", { name: "Ignore" })) fireEvent.click(b);
    expect(screen.getByText(/nothing to look at/)).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe(TEXT);
  });

  it("is not shown when the format switches it off, and starts as not checked", () => {
    render(<Host prose={false} />);
    expect(screen.queryByText("Reads well")).toBeNull();
    cleanup();
    render(<Host s={section({ prose_check: null })} />);
    expect(screen.getByRole("button", { name: "Run prose_check" })).toBeTruthy();
  });
});
