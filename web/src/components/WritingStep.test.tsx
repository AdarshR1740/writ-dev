// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, type Answer, type Asked } from "../test/fakeDb";
import { markDeleting, unmarkDeleting } from "../lib/deleting";
import type { Contract, Piece, Section } from "../lib/types";

// The editor, the panels and the AI buttons have their own tests; here they are plain stand-ins.
vi.mock("./RichEditor", () => ({
  RichEditor: ({ value, onChange, label, readOnly }: { value: string; onChange: (v: string) => void; label: string; readOnly?: boolean }) => (
    <textarea aria-label={label} value={value} readOnly={readOnly} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock("./ResearchStep", () => ({ ResearchStep: () => <div data-testid="research-step" /> }));
vi.mock("./Revise", () => ({ RevisePanel: () => null }));
vi.mock("./WriteLike", () => ({ WriteLikeRow: () => null }));
vi.mock("./Links", () => ({ SourceLinks: () => null }));
vi.mock("./SectionPrep", async (orig) => {
  const real = await orig<typeof import("./SectionPrep")>();
  return {
    ...real,
    AiWritePanel: ({ onFinished }: { onFinished: () => void }) => <button type="button" onClick={onFinished}>finish AI run</button>,
    DraftOverview: () => <div data-testid="overview" />,
    FullDraft: () => <div data-testid="full-draft" />,
    PointsList: () => null,
    PreparePanel: () => <div data-testid="prepare" />,
    StartChoice: ({ onAi }: { onAi: () => void }) => <div data-testid="start-choice"><button type="button" onClick={onAi}>use AI</button></div>,
  };
});
vi.mock("./LockBanner", () => ({
  LockBanner: ({ holder }: { holder: { label: string } }) => <div role="status">{holder.label} is editing this section</div>,
}));
vi.mock("../lib/showCosts", () => ({ useShowCosts: () => false }));
const ctx = vi.hoisted(() => ({
  lock: { other: null as null | { label: string; kind: "person"; since: string }, problem: null, takeOver: async () => {}, ensure: async () => true },
}));
vi.mock("../lib/locks", () => ({ useEditLock: () => ctx.lock, withShortLock: (_p: string, _s: string, fn: () => Promise<unknown>) => fn() }));
vi.mock("./ui", async (orig) => {
  const real = await orig<typeof import("./ui")>();
  return {
    ...real,
    AiAction: ({ label, disabled }: { label: string; disabled?: boolean }) => <button type="button" disabled={disabled}>{label}</button>,
    ClearButton: ({ label, disabledReason }: { label: string; disabledReason: string | null }) => <button type="button" disabled={disabledReason !== null}>{label}</button>,
    CopyButton: ({ label }: { label: string }) => <button type="button">{label}</button>,
  };
});

import { WritingStep } from "./WritingStep";

const section = (over: Partial<Section> = {}): Section => ({
  id: "s1", piece_id: "p1", position: 1, level: 2, depth: "standard", heading: "Why plans fail", purpose: "", expectation_ids: [], status: "writing",
  brief: null, content: "", ai_draft: null, written_by: null, contract_check: null, fact_check: null, grammar_check: null, prose_check: null, content_rev: 1,
  structure: null, points: null, updated_at: "2026-03-01T00:00:00Z", ...over,
});
const contract: Contract = { piece_id: "p1", core_question: "Why?", expectations: [], confirmed_at: "2026-03-01T00:00:00Z" };
const piece = (over: Partial<Piece> = {}): Piece => ({
  id: "p1", company_id: "c1", code: "SI-1", version: 1, lineage_id: "l1", revised_by: null, review_due_at: null, last_reviewed_at: null, origin_notes: "",
  title: "Weekly planning", topic: "weekly planning", primary_keyword: "", format_id: null, goal: "", audience_notes: "", section_timing: "just_in_time", stage: "writing",
  recipe: { outline: { mode: "off" }, sections: { research: false } }, brief_extra: {}, customer_approval: null, outline_confirmed_at: null,
  final_check: null, final_text: null, seo_geo_final: null, memory_check: null, signed_off_by: null, signed_off_at: null,
  created_at: "2026-03-01T00:00:00Z", updated_at: "2026-03-01T00:00:00Z", ...over,
});

/** `serverText` is what a read of one section's content returns; `rows` are the sections of the piece. */
function setup(rows: Section[], opts: { serverText?: (q: Asked) => string; updateError?: string; rpc?: (n: string) => Answer | undefined } = {}, scope: Contract = contract) {
  const db = fakeDb((q) => {
    if (q.table === "piece_sections") {
      const names = q.calls.map((c) => c.name);
      if (names.includes("update")) return opts.updateError ? { error: { message: opts.updateError } } : { data: [{ id: "s1" }] };
      if (names.includes("single")) return { data: { content: opts.serverText ? opts.serverText(q) : rows[0].content, content_rev: 1 } };
      return { data: [...rows] }; // a copy, so a later change here reaches the page only when it loads again
    }
    if (q.table === "pieces") return { data: [{ id: "p1" }] };
    if (q.table === "piece_contracts") return { data: scope };
    return { data: [] };
  }, (n) => opts.rpc?.(n));
  return db;
}
const updates = (db: ReturnType<typeof fakeDb>) =>
  db.queries.filter((q) => q.table === "piece_sections" && q.calls.some((c) => c.name === "update"))
    .map((q) => q.calls.find((c) => c.name === "update")!.args[0] as Record<string, unknown>);
const editor = () => screen.getByLabelText("Section text") as HTMLTextAreaElement;
const type = (text: string) => fireEvent.change(editor(), { target: { value: text } });

beforeEach(() => {
  ctx.lock.other = null;
  ctx.lock.ensure = async () => true;
  Element.prototype.scrollIntoView = () => {};
  localStorage.clear();
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); unmarkDeleting("p1"); });

/** The heading box, once the page has settled: on mount it is set to the saved heading, which would undo typing done before that. */
async function settled(label: string) {
  const box = (await screen.findByLabelText(label)) as HTMLInputElement;
  await act(async () => {});
  return box;
}

describe("WritingStep", () => {
  it("says so when the piece has no sections", async () => {
    setup([]);
    render(<WritingStep piece={piece()} onChanged={() => {}} />);
    expect(await screen.findByText(/This piece has no sections/)).toBeTruthy();
  });

  it("opens the first section not yet written and shows the progress", async () => {
    setup([section({ id: "a", position: 1, heading: "First", status: "written", content: "Done text" }), section({ id: "b", position: 2, heading: "Second", content: "" })]);
    render(<WritingStep piece={piece({ recipe: { outline: { mode: "free" }, sections: { research: false } } })} onChanged={() => {}} />);
    expect(await screen.findByText("Section 2 of 2")).toBeTruthy();
    expect(screen.getByText("1 of 2 written")).toBeTruthy();
    expect((screen.getByLabelText("Section heading (H2)") as HTMLInputElement).value).toBe("Second");
  });

  it("shows the count in the finish bar and sends the writer on", async () => {
    setup([section({ id: "a", status: "written", content: "x" }), section({ id: "b", position: 2 })]);
    const onContinue = vi.fn();
    render(<WritingStep piece={piece()} onChanged={() => {}} onContinue={onContinue} />);
    expect(await screen.findByText("1 of 2 sections written")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Send to/ }));
    await waitFor(() => expect(onContinue).toHaveBeenCalledTimes(1));
  });

  describe("a piece with one section and an outline step", () => {
    const withOutline = () => piece({ recipe: { outline: { mode: "free" }, sections: { research: false } } });
    const two = [section({ content: "x" }), section({ id: "b", position: 2, heading: "Second" })];

    it("has no section list and no card above the editor", async () => {
      setup([section({ content: "Text", purpose: "Shows the cause" })]);
      render(<WritingStep piece={withOutline()} onChanged={() => {}} onContinue={() => {}} />);
      await screen.findByLabelText("Section text");
      expect(screen.queryByRole("navigation", { name: "Sections" })).toBeNull();
      expect(screen.queryByText("Section 1 of 1")).toBeNull();
      expect(screen.getByText("Not marked as written yet")).toBeTruthy();
    });

    it("keeps the list, the card and the old button words for two sections", async () => {
      setup(two);
      render(<WritingStep piece={withOutline()} onChanged={() => {}} />);
      await screen.findByLabelText("Section text");
      expect(screen.getByRole("navigation", { name: "Sections" })).toBeTruthy();
      expect(screen.getByText("Section 1 of 2")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Mark section written" })).toBeTruthy();
    });

    it("shows the purpose and what it owes the reader in the points panel", async () => {
      setup([section({ content: "Text", purpose: "Shows the cause", expectation_ids: ["e1"] })], {}, { ...contract, expectations: [{ id: "e1", text: "Explain the cause" }] });
      render(<WritingStep piece={withOutline()} onChanged={() => {}} />);
      const panel = await screen.findByRole("complementary", { name: /Talking points/ });
      expect(panel.textContent).toContain("Shows the cause");
      expect(panel.textContent).toContain("Explain the cause");
      fireEvent.click(screen.getByRole("button", { name: "Hide points and sources" }));
      expect(screen.queryByText("Shows the cause")).toBeNull();
    });

    it("keeps the card while the section is still being researched", async () => {
      setup([section({ status: "research" })]);
      render(<WritingStep piece={piece()} onChanged={() => {}} />);
      expect(await screen.findByRole("heading", { name: "Why plans fail" })).toBeTruthy();
    });

    const points = { titles: [], points: [], extra_sub_sections: [], thin: [] } as unknown as Section["points"];
    it("opens the editor after an AI run", async () => {
      setup([section({ points })]);
      render(<WritingStep piece={withOutline()} onChanged={() => {}} />);
      fireEvent.click(await screen.findByRole("button", { name: "use AI" }));
      fireEvent.click(await screen.findByRole("button", { name: "finish AI run" }));
      expect(await screen.findByLabelText("Section text")).toBeTruthy();
      expect(screen.queryByTestId("full-draft")).toBeNull();
    });

    it("still opens the complete draft after an AI run on two sections", async () => {
      setup([section({ points }), section({ id: "b", position: 2, points })]);
      render(<WritingStep piece={withOutline()} onChanged={() => {}} />);
      fireEvent.click(await screen.findByRole("button", { name: "use AI" }));
      fireEvent.click(await screen.findByRole("button", { name: "finish AI run" }));
      expect(await screen.findByTestId("full-draft")).toBeTruthy();
    });
  });

  it("says writing is complete when every section is written", async () => {
    setup([section({ status: "written", content: "All done" })]);
    render(<WritingStep piece={piece()} onChanged={() => {}} onContinue={() => {}} />);
    expect(await screen.findByText("Writing is complete.")).toBeTruthy();
  });

  it("saves the text 900 ms after typing stops", async () => {
    const db = setup([section()]);
    render(<WritingStep piece={piece()} onChanged={() => {}} />);
    await screen.findByLabelText("Section text");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    type("Hello there");
    expect(screen.getByText(/· unsaved/)).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(899); });
    expect(updates(db)).toHaveLength(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(2); });
    vi.useRealTimers();
    await waitFor(() => expect(updates(db)).toEqual([{ content: "Hello there" }]));
    await waitFor(() => expect(screen.getByText(/· saved/)).toBeTruthy());
  });

  it("restarts the wait while the writer keeps typing, so only the last text is saved", async () => {
    const db = setup([section()]);
    render(<WritingStep piece={piece()} onChanged={() => {}} />);
    await screen.findByLabelText("Section text");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    type("One");
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    type("One two");
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(updates(db)).toHaveLength(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    vi.useRealTimers();
    await waitFor(() => expect(updates(db)).toEqual([{ content: "One two" }]));
  });

  it("does not save for a piece that is being deleted", async () => {
    const db = setup([section()]);
    render(<WritingStep piece={piece()} onChanged={() => {}} />);
    await screen.findByLabelText("Section text");
    markDeleting("p1");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    type("Typed while deleting");
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    vi.useRealTimers();
    expect(updates(db)).toHaveLength(0);
  });

  it("does not save when someone else holds the section, and shows the banner", async () => {
    const db = setup([section()]);
    ctx.lock.other = { label: "Sam", kind: "person", since: "2026-03-01T00:00:00Z" };
    render(<WritingStep piece={piece()} onChanged={() => {}} />);
    expect(await screen.findByText("Sam is editing this section")).toBeTruthy();
    expect(editor().readOnly).toBe(true);
    expect(updates(db)).toHaveLength(0);
  });

  it("does not save when the lock cannot be taken", async () => {
    const db = setup([section()]);
    ctx.lock.ensure = async () => false;
    render(<WritingStep piece={piece()} onChanged={() => {}} />);
    await screen.findByLabelText("Section text");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    type("Refused");
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    vi.useRealTimers();
    expect(updates(db)).toHaveLength(0);
  });

  it("shows a conflict instead of overwriting when the server text changed", async () => {
    const db = setup([section({ content: "Original" })], { serverText: () => "Someone else wrote this" });
    render(<WritingStep piece={piece()} onChanged={() => {}} />);
    await screen.findByLabelText("Section text");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    type("My edit");
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    vi.useRealTimers();
    expect(await screen.findByText("This section changed while you were editing.")).toBeTruthy();
    expect(updates(db)).toHaveLength(0);
  });

  it("takes the saved version when the writer chooses it", async () => {
    setup([section({ content: "Original" })], { serverText: () => "Someone else wrote this" });
    const onChanged = vi.fn();
    render(<WritingStep piece={piece()} onChanged={onChanged} />);
    await screen.findByLabelText("Section text");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    type("My edit");
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    vi.useRealTimers();
    fireEvent.click(await screen.findByRole("button", { name: "Use the saved version" }));
    await waitFor(() => expect(editor().value).toBe("Someone else wrote this"));
    expect(screen.queryByText("This section changed while you were editing.")).toBeNull();
  });

  it("keeps the writer's version when they choose that, and then saves it", async () => {
    let server = "Someone else wrote this";
    const db = setup([section({ content: "Original" })], { serverText: () => server });
    render(<WritingStep piece={piece()} onChanged={() => {}} />);
    await screen.findByLabelText("Section text");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    type("My edit");
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    vi.useRealTimers();
    fireEvent.click(await screen.findByRole("button", { name: "Keep my version" }));
    expect(editor().value).toBe("My edit");
    // The writer's version is now compared with what the server holds, so the save goes through.
    server = "Someone else wrote this";
    await waitFor(() => expect(updates(db)).toEqual([{ content: "My edit" }]));
  });

  it("shows the error when a save fails", async () => {
    setup([section()], { updateError: "permission denied" });
    render(<WritingStep piece={piece()} onChanged={() => {}} />);
    await screen.findByLabelText("Section text");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    type("Will fail");
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    vi.useRealTimers();
    expect(await screen.findByText(/You don't have permission/)).toBeTruthy();
  });

  it("marks the section written: saves first, then calls complete_section", async () => {
    const db = setup([section()]);
    const onChanged = vi.fn();
    render(<WritingStep piece={piece()} onChanged={onChanged} />);
    await screen.findByLabelText("Section text");
    type("Final words");
    fireEvent.click(screen.getByRole("button", { name: "Mark as written" }));
    await waitFor(() => expect(db.rpcs).toEqual([{ name: "complete_section", args: { target_section: "s1" } }]));
    expect(updates(db)).toEqual([{ content: "Final words" }]);
    expect(onChanged).toHaveBeenCalled();
  });

  it("will not mark an empty section written", async () => {
    setup([section()]);
    render(<WritingStep piece={piece()} onChanged={() => {}} />);
    await screen.findByLabelText("Section text");
    expect((screen.getByRole("button", { name: "Mark as written" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("does not mark written, and says why, when the lock is lost", async () => {
    const db = setup([section()]);
    ctx.lock.ensure = async () => false;
    render(<WritingStep piece={piece()} onChanged={() => {}} />);
    await screen.findByLabelText("Section text");
    type("Words");
    fireEvent.click(screen.getByRole("button", { name: "Mark as written" }));
    expect(await screen.findByText(/Someone else is editing this section/)).toBeTruthy();
    expect(db.rpcs).toHaveLength(0);
  });

  it("shows the database's error when complete_section fails", async () => {
    setup([section({ content: "Text" })], { rpc: () => ({ error: { message: "section_not_ready" } }) });
    render(<WritingStep piece={piece()} onChanged={() => {}} />);
    await screen.findByLabelText("Section text");
    fireEvent.click(screen.getByRole("button", { name: "Mark as written" }));
    expect(await screen.findByText(/section_not_ready/)).toBeTruthy();
  });

  it("reopens a written section", async () => {
    const db = setup([section({ status: "written", content: "Done" })]);
    const onChanged = vi.fn();
    render(<WritingStep piece={piece()} onChanged={onChanged} />);
    fireEvent.click(await screen.findByRole("button", { name: "Reopen" }));
    await waitFor(() => expect(updates(db)).toEqual([{ status: "writing" }]));
    expect(onChanged).toHaveBeenCalled();
    expect(editor().readOnly).toBe(true);
  });

  it("saves a changed heading when the writer leaves the box, and restores an empty one", async () => {
    const db = setup([section({ content: "Text" })]);
    render(<WritingStep piece={piece({ recipe: { outline: { mode: "free" }, sections: { research: false } } })} onChanged={() => {}} />);
    const h = await settled("Section heading (H2)");
    fireEvent.change(h, { target: { value: "  A better heading " } });
    fireEvent.blur(h);
    await waitFor(() => expect(updates(db)).toEqual([{ heading: "A better heading" }]));
    fireEvent.change(h, { target: { value: "   " } });
    fireEvent.blur(h);
    expect(h.value).toBe("Why plans fail");
    expect(updates(db)).toHaveLength(1);
  });

  const pieceUpdates = (db: ReturnType<typeof fakeDb>) =>
    db.queries.filter((q) => q.table === "pieces" && q.calls.some((c) => c.name === "update")).map((q) => q.calls.find((c) => c.name === "update")!.args[0]);

  it("edits the piece's title in a one-section format, and keeps the section's heading the same", async () => {
    const db = setup([section({ heading: "Weekly planning" })]);
    render(<WritingStep piece={piece()} onChanged={() => {}} />);
    const h = await settled("Title (H1)");
    expect(h.value).toBe("Weekly planning");
    expect(screen.queryByText(/two titles/)).toBeNull();
    fireEvent.blur(h);
    fireEvent.change(h, { target: { value: "Plan by the week" } });
    fireEvent.blur(h);
    await waitFor(() => expect(updates(db)).toEqual([{ heading: "Plan by the week" }]));
    expect(pieceUpdates(db)).toEqual([{ title: "Plan by the week" }]);
  });

  describe("a post planned in beats", () => {
    const post = () => piece({ recipe: { base: "short_form", outline: { mode: "beats", template: ["Hook"] }, sections: { research: false, brief: false } } });
    const row = (over: Partial<Section> = {}) => section({ heading: "Weekly planning", structure: [{ type: "beat", name: "Hook", note: "The audit" }] as unknown as Section["structure"], ...over });

    it("starts with the choice of how to write, with nothing to prepare", async () => {
      setup([row()]);
      render(<WritingStep piece={post()} onChanged={() => {}} />);
      expect(await screen.findByTestId("start-choice")).toBeTruthy();
      expect(screen.queryByTestId("prepare")).toBeNull();
    });

    it("opens with the AI's text once it is written, not with an empty box", async () => {
      const rows = [row()];
      setup(rows);
      render(<WritingStep piece={post()} onChanged={() => {}} />);
      fireEvent.click(await screen.findByRole("button", { name: "use AI" }));
      rows[0] = row({ content: "The AI's post", ai_draft: "The AI's post" }); // the server has it; the page has not loaded it yet
      fireEvent.click(screen.getByRole("button", { name: "finish AI run" }));
      expect(((await screen.findByLabelText("Section text")) as HTMLTextAreaElement).value).toBe("The AI's post");
    });

    it("shows the beats beside the text, and no section list", async () => {
      setup([row({ content: "Text" })]);
      render(<WritingStep piece={post()} onChanged={() => {}} />);
      await screen.findByLabelText("Section text");
      expect(screen.queryByRole("navigation", { name: "Sections" })).toBeNull();
      if (!screen.queryByText("Beats")) fireEvent.click(screen.getByRole("button", { name: "Show points and sources" }));
      expect(screen.getByRole("heading", { name: "Beats" })).toBeTruthy();
      expect(screen.getByText("Hook").parentElement!.textContent).toBe("Hook: The audit");
      expect(screen.queryByText("Planned structure")).toBeNull();
    });

    it("changes the piece title and the section heading together, so the export has one title", async () => {
      const db = setup([row({ content: "Text" })]);
      render(<WritingStep piece={post()} onChanged={() => {}} />);
      const h = await settled("Title (H1)");
      fireEvent.change(h, { target: { value: "Plan by the week" } });
      fireEvent.blur(h);
      await waitFor(() => expect(updates(db)).toEqual([{ heading: "Plan by the week" }]));
      expect(pieceUpdates(db)).toEqual([{ title: "Plan by the week" }]);
    });
  });

  it("asks which title to keep when an older one-section piece has two", async () => {
    const db = setup([section({ heading: "Why plans fail" })]);
    render(<WritingStep piece={piece()} onChanged={() => {}} />);
    expect(await screen.findByText(/This piece has two titles/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep the first" }));
    await waitFor(() => expect(updates(db)).toEqual([{ heading: "Weekly planning" }]));
    expect(pieceUpdates(db)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Keep the second" }));
    await waitFor(() => expect(pieceUpdates(db)).toEqual([{ title: "Why plans fail" }]));
  });

  it("shows the research step for a section still in research", async () => {
    setup([section({ status: "research" })]);
    render(<WritingStep piece={piece()} onChanged={() => {}} />);
    expect(await screen.findByTestId("research-step")).toBeTruthy();
    expect(screen.queryByLabelText("Section text")).toBeNull();
  });

  it("moves to another section from the list", async () => {
    setup([section({ id: "a", position: 1, heading: "First", content: "one" }), section({ id: "b", position: 2, heading: "Second" })]);
    render(<WritingStep piece={piece()} onChanged={() => {}} />);
    await screen.findByText("Section 1 of 2");
    fireEvent.click(screen.getByRole("button", { name: /2\. Second/ }));
    expect(await screen.findByText("Section 2 of 2")).toBeTruthy();
  });

  it.each([[1, "1 section has no text yet."], [2, "2 sections have no text yet."]])("counts the sections with no text (%i)", async (n, words) => {
    const empty = Array.from({ length: n }, (_, i) => section({ id: `e${i}`, position: i + 2 }));
    setup([section({ id: "a", content: "Drafted", ai_draft: "Drafted" }), ...empty]);
    render(<WritingStep piece={piece({ recipe: { outline: { mode: "off" }, sections: { research: false }, writing: { ai_draft: true } } })} onChanged={() => {}} />);
    expect(await screen.findByText(words)).toBeTruthy();
  });

  it("does not offer to delete the only section", async () => {
    setup([section()]);
    render(<WritingStep piece={piece()} onChanged={() => {}} />);
    await screen.findByLabelText("Section text");
    expect(screen.queryByRole("button", { name: "Delete section" })).toBeNull();
  });

  describe("leaving a section with text that is not saved yet", () => {
    const two = () => [section({ id: "a", position: 1, heading: "First", content: "one" }), section({ id: "b", position: 2, heading: "Second", content: "two" })];
    const toSecond = () => fireEvent.click(screen.getByRole("button", { name: /Second/ }));
    /** The section's content as the server holds it, by section. */
    const held = (rows: Section[], q: Asked) => rows.find((r) => q.calls.some((c) => c.name === "eq" && c.args[1] === r.id))!.content;

    it("saves it first, and shows it again when the section is opened again", async () => {
      const rows = two();
      const db = setup(rows, { serverText: (q) => held(rows, q) });
      render(<WritingStep piece={piece()} onChanged={() => {}} />);
      await screen.findByLabelText("Section text");
      type("one, and more");
      toSecond();
      await waitFor(() => expect(editor().value).toBe("two"));
      expect(updates(db)).toEqual([{ content: "one, and more" }]);
      fireEvent.click(screen.getByRole("button", { name: /First/ }));
      await waitFor(() => expect(editor().value).toBe("one, and more"));
    });

    it("asks what to do when it can't be saved: stay with the text, or leave without it", async () => {
      const db = setup(two(), { updateError: "network down" });
      render(<WritingStep piece={piece()} onChanged={() => {}} />);
      await screen.findByLabelText("Section text");
      type("one, and more");
      toSecond();
      const asked = await screen.findByRole("dialog", { name: "Your latest edits are not saved." });
      expect(asked.textContent).toContain("network down");
      fireEvent.click(screen.getByRole("button", { name: "Stay here" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(editor().value).toBe("one, and more");
      toSecond();
      fireEvent.click(await screen.findByRole("button", { name: "Leave without saving" }));
      await waitFor(() => expect(editor().value).toBe("two"));
      expect(updates(db).every((u) => u.content === "one, and more")).toBe(true);
    });

    it("says who has the section, or that it changed, as the reason", async () => {
      setup(two());
      ctx.lock.ensure = async () => false;
      render(<WritingStep piece={piece()} onChanged={() => {}} />);
      await screen.findByLabelText("Section text");
      type("mine");
      toSecond();
      expect((await screen.findByRole("dialog")).textContent).toContain("Someone else is editing this section");
      cleanup();
      ctx.lock.ensure = async () => true;
      setup(two(), { serverText: () => "someone else's" });
      render(<WritingStep piece={piece()} onChanged={() => {}} />);
      await screen.findByLabelText("Section text");
      type("mine");
      toSecond();
      expect((await screen.findByRole("dialog")).textContent).toContain("This section changed while you were editing");
    });

    it("waits for a save that is under way, and does not take its text for someone else's", async () => {
      const rows = two();
      let server = "one";
      const db = setup(rows, { serverText: () => server });
      let letGo = () => {};
      const wait = new Promise<void>((done) => { letGo = done; });
      ctx.lock.ensure = async () => { await wait; server = "one, typed"; return true; }; // the first save's text is in by the time this one looks
      render(<WritingStep piece={piece()} onChanged={() => {}} />);
      await screen.findByLabelText("Section text");
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      type("one, typed");
      await act(async () => { await vi.advanceTimersByTimeAsync(901); });
      vi.useRealTimers();
      toSecond();
      await act(async () => {});
      expect(editor().value).toBe("one, typed"); // still here: the save has not ended
      await act(async () => { letGo(); });
      await waitFor(() => expect(editor().value).toBe("two"));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(updates(db)).toHaveLength(0);
    });

    it("does the same for a step tab: the step changes only after the save", async () => {
      const db = setup([section({ content: "one" })]);
      const leaving = { current: null as null | ((go: () => void) => void) };
      render(<WritingStep piece={piece()} onChanged={() => {}} leaving={leaving} />);
      await screen.findByLabelText("Section text");
      type("one, and more");
      const go = vi.fn(() => expect(updates(db)).toEqual([{ content: "one, and more" }]));
      leaving.current!(go);
      expect(go).not.toHaveBeenCalled();
      await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
    });
  });

  it("keeps the editor open when the writer empties the only text", async () => {
    const rows = [section({ id: "a", content: "one", points: { titles: [], points: [], extra_sub_sections: [], thin: [] } as unknown as Section["points"] }), section({ id: "b", position: 2 })];
    const db = setup(rows);
    render(<WritingStep piece={piece({ recipe: { outline: { mode: "free" }, sections: { research: false } } })} onChanged={() => {}} />);
    await screen.findByLabelText("Section text");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    type("");
    await act(async () => { await vi.advanceTimersByTimeAsync(901); });
    vi.useRealTimers();
    await waitFor(() => expect(updates(db)).toEqual([{ content: "" }]));
    expect(editor().value).toBe("");
    expect(screen.queryByTestId("start-choice")).toBeNull();
  });

  it("takes no typing while the section is being marked written", async () => {
    setup([section({ content: "Text" })]);
    let letGo = () => {};
    ctx.lock.ensure = () => new Promise((done) => { letGo = () => done(true); });
    render(<WritingStep piece={piece()} onChanged={() => {}} />);
    await screen.findByLabelText("Section text");
    type("Final words");
    fireEvent.click(screen.getByRole("button", { name: "Mark as written" }));
    await waitFor(() => expect(editor().readOnly).toBe(true));
    await act(async () => { letGo(); });
    await waitFor(() => expect(editor().readOnly).toBe(false));
  });
});
