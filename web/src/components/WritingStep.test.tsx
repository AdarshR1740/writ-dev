// @vitest-environment jsdom
import { act, cleanup, fireEvent, render as renderPlain, screen, waitFor, within } from "@testing-library/react";
import { type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, type Answer, type Asked } from "../test/fakeDb";
import { markDeleting, unmarkDeleting } from "../lib/deleting";
import type { Contract, Piece, ResearchItem, Section } from "../lib/types";

// The editor, the panels and the AI buttons have their own tests; here they are plain stand-ins.
vi.mock("./RichEditor", () => ({
  RichEditor: ({ value, onChange, label, readOnly, paused, status, marks }: { marks?: { id: string }[]; value: string; onChange: (v: string) => void; label: string; readOnly?: boolean; paused?: boolean; status?: string }) => (
    <>
      {!readOnly && <span data-testid="save-state">{status}</span>}
      <span data-testid="marks">{marks?.map((m) => m.id).join()}</span>
      <textarea aria-label={label} value={value} readOnly={readOnly || paused} onChange={(e) => onChange(e.target.value)} />
    </>
  ),
}));
vi.mock("./ResearchStep", () => ({ ResearchStep: () => <div data-testid="research-step" /> }));
vi.mock("./Revise", () => ({ RevisePanel: () => null }));
vi.mock("./WriteLike", () => ({ WriteLikeCard: () => <div data-testid="write-like" /> }));
vi.mock("./Links", () => ({ SourceLinks: () => null }));
vi.mock("./SectionPrep", async (orig) => {
  const real = await orig<typeof import("./SectionPrep")>();
  return {
    ...real,
    AiWritePanel: ({ onFinished }: { onFinished: () => void }) => <button type="button" onClick={onFinished}>finish AI run</button>,
    DraftOverview: () => <div data-testid="overview" />,
    FullDraft: () => <div data-testid="full-draft" />,
    PointsList: ({ number, onSource }: { number?: (id: string) => number; onSource?: (id: string) => void }) => <button type="button" onClick={() => onSource?.("r2")}>evidence {number?.("r2")}</button>,
    PreparePanel: ({ onRunningChange, onManual, openId, frame }: { onRunningChange: (running: boolean) => void; onManual: (id: string) => void; openId: string; frame: (body: ReactNode) => ReactNode }) => frame(
      <div data-testid="prepare"><button type="button" onClick={() => onRunningChange(true)}>start preparing</button><button type="button" onClick={() => onManual(openId)}>by hand</button></div>,
    ),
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
    CopyButton: ({ label }: { label: string }) => <button type="button">{label}</button>,
  };
});

import { DialogProvider } from "./Dialogs";
import { WritingStep } from "./WritingStep";

const render = (ui: ReactNode) => renderPlain(ui, { wrapper: DialogProvider });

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
function setup(rows: Section[], opts: { serverText?: (q: Asked) => string; updateError?: string; items?: Partial<ResearchItem>[]; rpc?: (n: string) => Answer | undefined } = {}, scope: Contract = contract) {
  const db = fakeDb((q) => {
    if (q.table === "piece_sections") {
      const names = q.calls.map((c) => c.name);
      if (names.includes("update")) return opts.updateError ? { error: { message: opts.updateError } } : { data: [{ id: "s1" }] };
      if (names.includes("single")) return { data: { content: opts.serverText ? opts.serverText(q) : rows[0].content, content_rev: 1 } };
      return { data: [...rows] }; // a copy, so a later change here reaches the page only when it loads again
    }
    if (q.table === "pieces") return { data: [{ id: "p1" }] };
    if (q.table === "piece_contracts") return { data: scope };
    if (q.table === "research_items") return { data: opts.items ?? [] };
    return { data: [] };
  }, (n) => opts.rpc?.(n));
  return db;
}
const updates = (db: ReturnType<typeof fakeDb>) =>
  db.queries.filter((q) => q.table === "piece_sections" && q.calls.some((c) => c.name === "update"))
    .map((q) => q.calls.find((c) => c.name === "update")!.args[0] as Record<string, unknown>);
const saveState = () => screen.queryByTestId("save-state")?.textContent;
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

const openMenu = () => fireEvent.click(screen.getByRole("button", { name: "More actions" }));
const item = (name: string) => screen.getByRole("menuitem", { name }) as HTMLButtonElement;

describe("WritingStep", () => {
  it("says so when the piece has no sections", async () => {
    setup([]);
    render(<WritingStep piece={piece()} onChanged={() => {}} />);
    expect(await screen.findByText(/This piece has no sections/)).toBeTruthy();
  });

  it("opens the first section not yet written and shows the progress", async () => {
    setup([section({ id: "a", position: 1, heading: "First", status: "written", content: "Done text" }), section({ id: "b", position: 2, heading: "Second", content: "" })]);
    render(<WritingStep piece={piece({ recipe: { outline: { mode: "free" }, sections: { research: false } } })} onChanged={() => {}} />);
    expect(await screen.findByText("Section 2")).toBeTruthy();
    expect(screen.getByText("1 of 2 written")).toBeTruthy();
    expect((screen.getByLabelText("Section heading (H2)") as HTMLInputElement).value).toBe("Second");
  });

  describe("a piece with one section and an outline step", () => {
    const withOutline = () => piece({ recipe: { outline: { mode: "free" }, sections: { research: false } } });
    const two = [section({ content: "x" }), section({ id: "b", position: 2, heading: "Second" })];

    it("has no section list, no arrows and no section number", async () => {
      setup([section({ content: "Text", purpose: "Shows the cause" })]);
      render(<WritingStep piece={withOutline()} onChanged={() => {}} onContinue={() => {}} />);
      await screen.findByLabelText("Section text");
      expect(screen.queryByRole("navigation", { name: "Sections" })).toBeNull();
      expect(screen.queryByText(/^Section \d/)).toBeNull();
      expect(screen.queryByRole("button", { name: "Next section" })).toBeNull();
      expect(screen.getByRole("button", { name: "Mark as written" })).toBeTruthy();
    });

    it("has them for two sections", async () => {
      setup(two);
      render(<WritingStep piece={withOutline()} onChanged={() => {}} />);
      await screen.findByLabelText("Section text");
      expect(screen.getByRole("navigation", { name: "Sections" })).toBeTruthy();
      expect(screen.getByText("Section 1")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Mark section written" })).toBeTruthy();
    });

    it("shows the heading while the section is still being researched", async () => {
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
    expect(saveState()).toBe("unsaved");
    await act(async () => { await vi.advanceTimersByTimeAsync(899); });
    expect(updates(db)).toHaveLength(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(2); });
    vi.useRealTimers();
    await waitFor(() => expect(updates(db)).toEqual([{ content: "Hello there" }]));
    await waitFor(() => expect(saveState()).toBe("saved"));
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
      if (!screen.queryByText("Beats")) fireEvent.click(screen.getByRole("button", { name: "Points and sources" }));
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
    await screen.findByText("Section 1");
    fireEvent.click(screen.getByRole("button", { name: /2\. Second/ }));
    expect(await screen.findByText("Section 2")).toBeTruthy();
  });

  it("does not offer to delete the only section", async () => {
    setup([section()]);
    render(<WritingStep piece={piece()} onChanged={() => {}} />);
    await screen.findByLabelText("Section text");
    openMenu();
    expect(screen.getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["Copy this section", "Copy entire draft", "Clear text…"]);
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

  const free = (over: Partial<Piece> = {}, ai = false) => piece({ recipe: { outline: { mode: "free" }, sections: { research: false }, writing: { ai_draft: ai } }, ...over });
  const flags = (n: number) => ({ checked_at: "t", rev: 1, flags: Array.from({ length: n }, (_, i) => ({ sentence: "one", kind: "mismatch" as const, issue: `Issue ${i}`, item_id: null })) });
  const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
  const list = () => within(screen.getByRole("navigation", { name: "Sections" }));
  const headingBox = () => (screen.getByLabelText(/^Section heading/) as HTMLTextAreaElement).value;

  describe("the section list", () => {
    const rows = () => [
      section({ id: "a", position: 1, heading: "First", content: "one", status: "written", fact_check: flags(1) }),
      section({ id: "b", position: 2, heading: "Detail", level: 3, content: "two", fact_check: flags(2) }),
      section({ id: "c", position: 3, heading: "Second", content: "three" }),
      section({ id: "d", position: 4, heading: "Third" }),
      section({ id: "e", position: 5, heading: "Fourth", status: "research" }),
    ];

    it("numbers the main headings only, and gives each row one mark in words", async () => {
      setup(rows());
      render(<WritingStep piece={free()} onChanged={() => {}} />);
      await screen.findByLabelText("Section text");
      expect(list().getAllByRole("listitem").map((r) => r.textContent)).toEqual(["✓1. First: Written", "!Detail2 to look at", "2. Second: Started", "3. Third: Ready to write", "4. Fourth: Not prepared"]);
      expect(screen.getByText("Sub-heading in section 1")).toBeTruthy();
      expect(list().getByText("1 of 5 written")).toBeTruthy();
    });

    it("folds to the marks, opens a section from there, and remembers the choice", async () => {
      setup(rows());
      render(<WritingStep piece={free()} onChanged={() => {}} />);
      await screen.findByLabelText("Section text");
      fireEvent.click(list().getByRole("button", { name: "Section list" }));
      expect(list().queryByText("Sections")).toBeNull();
      const second = list().getByRole("button", { name: "2. Second: Started" });
      expect(second.title).toBe("Second");
      fireEvent.click(second);
      expect(await screen.findByText("Section 2")).toBeTruthy();
      cleanup();
      render(<WritingStep piece={free()} onChanged={() => {}} />);
      await screen.findByLabelText("Section text");
      fireEvent.click(list().getByRole("button", { name: "Section list" }));
      expect(list().getByText("Sections")).toBeTruthy();
    });

    it("opens the first section that is not prepared, and starts nothing", async () => {
      const db = setup(rows());
      render(<WritingStep piece={free()} onChanged={() => {}} />);
      expect(await screen.findByText("1 not prepared")).toBeTruthy();
      fireEvent.click(button("Prepare them"));
      expect(await screen.findByTestId("prepare")).toBeTruthy();
      expect(screen.getByRole("heading", { name: "Fourth" })).toBeTruthy();
      expect(db.rpcs).toHaveLength(0);
    });

    it("keeps the header above a section that is not prepared, and lets it go to by hand and back", async () => {
      setup(rows());
      render(<WritingStep piece={free()} onChanged={() => {}} />);
      fireEvent.click(await screen.findByRole("button", { name: "Prepare them" }));
      await screen.findByTestId("prepare");
      expect(screen.getByRole("group", { name: "Section 4" })).toBeTruthy();
      fireEvent.click(button("by hand"));
      expect(screen.getByText("You're working through this section by hand.")).toBeTruthy();
      expect(screen.getByTestId("research-step")).toBeTruthy();
      fireEvent.click(button("Back to preparing with AI"));
      expect(screen.getByTestId("prepare")).toBeTruthy();
    });

    it("is off, with its links, while a run is going", async () => {
      setup(rows());
      const onBusyChange = vi.fn();
      render(<WritingStep piece={free()} onChanged={() => {}} onBusyChange={onBusyChange} />);
      fireEvent.click(await screen.findByRole("button", { name: "Prepare them" }));
      const rowsAndLinks = () => list().getAllByRole("button").filter((b) => b.getAttribute("aria-label") !== "Section list") as HTMLButtonElement[];
      expect(rowsAndLinks().some((b) => b.disabled)).toBe(false);
      fireEvent.click(await screen.findByRole("button", { name: "start preparing" }));
      expect(rowsAndLinks()).toHaveLength(7);
      expect(rowsAndLinks().every((b) => b.disabled)).toBe(true);
      expect(onBusyChange).toHaveBeenLastCalledWith(true);
    });

    it("offers to write the empty sections once every one is prepared and an AI run has begun", async () => {
      setup([section({ id: "a", content: "Drafted", ai_draft: "Drafted" }), section({ id: "b", position: 2 }), section({ id: "c", position: 3 })]);
      render(<WritingStep piece={free({}, true)} onChanged={() => {}} />);
      expect(await screen.findByText("2 without text")).toBeTruthy();
      fireEvent.click(button("Write them using AI"));
      expect(await screen.findByRole("button", { name: "finish AI run" })).toBeTruthy();
      cleanup();
      render(<WritingStep piece={free()} onChanged={() => {}} />);
      await screen.findByLabelText("Section text");
      expect(screen.queryByText(/without text/)).toBeNull();
    });

    it("has the full draft when there is text, and all points when there are points", async () => {
      setup([section({ id: "a", content: "one" }), section({ id: "b", position: 2 })]);
      render(<WritingStep piece={free()} onChanged={() => {}} />);
      fireEvent.click(await screen.findByRole("button", { name: "Read the full draft" }));
      expect(await screen.findByTestId("full-draft")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "All points" })).toBeNull();
    });
  });

  describe("the editor's header", () => {
    const three = () => [section({ id: "a", heading: "First", content: "one", fact_check: flags(2) }), section({ id: "b", position: 2, heading: "Second", content: "two" }), section({ id: "c", position: 3, heading: "Third", content: "three" })];

    it("goes to the section before and after, and keeps the keyboard on the arrow", async () => {
      const db = setup(three());
      render(<WritingStep piece={free()} onChanged={() => {}} />);
      await screen.findByLabelText("Section text");
      expect(button("Previous section").disabled).toBe(true);
      type("one, and more");
      fireEvent.click(button("Next section"));
      expect(await screen.findByText("Section 2")).toBeTruthy();
      expect(updates(db)).toEqual([{ content: "one, and more" }]);
      expect(document.activeElement).toBe(button("Next section"));
      fireEvent.click(button("Next section"));
      expect(await screen.findByText("Section 3")).toBeTruthy();
      expect(button("Next section").disabled).toBe(true);
      expect(document.activeElement).toBe(screen.getByRole("group", { name: "Section 3" }));
    });

    it("counts what is to look at, but not on a written section", async () => {
      const rows = three();
      setup(rows);
      const seen = vi.fn();
      Element.prototype.scrollIntoView = seen;
      render(<WritingStep piece={free()} onChanged={() => {}} />);
      const marks = () => screen.getByTestId("marks").textContent;
      fireEvent.click(await screen.findByRole("button", { name: "2 to look at ↓" }));
      expect(marks()).toBe("fact 0,fact 1");
      expect(seen).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
      const fold = () => button("Checks");
      fireEvent.click(fold());
      expect(fold().getAttribute("aria-expanded")).toBe("false");
      fireEvent.click(button("2 to look at ↓"));
      expect(fold().getAttribute("aria-expanded")).toBe("true");
      cleanup();
      rows.forEach((r) => { r.status = "written"; });
      render(<WritingStep piece={free()} onChanged={() => {}} />);
      await screen.findByLabelText("Section text");
      expect(screen.queryByText(/to look at/)).toBeNull();
      expect(marks()).toBe("");
      expect(saveState()).toBeUndefined();
    });

    it("has no checks and no leader's voice on a written section, but its scope results as a closed card", async () => {
      const rows = three();
      setup(rows);
      render(<WritingStep piece={free()} onChanged={() => {}} />);
      await screen.findByLabelText("Section text");
      expect(screen.getByTestId("write-like")).toBeTruthy();
      expect(screen.queryByText("Scope results")).toBeNull();
      cleanup();
      rows.forEach((r) => { r.status = "written"; r.contract_check = { checked_at: "t", results: [{ expectation_id: "e1", text: "Explain the cause", status: "met", evidence: "", gap: "" }] }; });
      render(<WritingStep piece={free()} onChanged={() => {}} />);
      const card = (await screen.findByText("Scope results")).closest("details")!;
      expect(card.open).toBe(false);
      expect(within(card).getByText("Explain the cause")).toBeTruthy();
      expect(screen.queryByTestId("write-like")).toBeNull();
      expect(screen.queryByRole("region", { name: "Checks" })).toBeNull();
    });

    it("shows the direction and the points it covers under the heading, and nothing when there are none", async () => {
      const rows = three();
      rows[0] = { ...rows[0], purpose: "Shows the cause", expectation_ids: ["e1", "e2"] };
      setup(rows, {}, { ...contract, expectations: [{ id: "e1", text: "Explain the cause" }, { id: "e2", text: "Name the fix" }] });
      render(<WritingStep piece={free()} onChanged={() => {}} />);
      expect(await screen.findByText("Shows the cause")).toBeTruthy();
      expect(screen.queryByText(/Covers 2/)).toBeNull(); // the open panel has them
      fireEvent.click(button("Points and sources"));
      expect(screen.queryByText("Name the fix")).toBeNull();
      fireEvent.click(button(/Covers 2 points/));
      expect(screen.getByText("Name the fix")).toBeTruthy();
      fireEvent.click(button("Next section"));
      await screen.findByText("Section 2");
      expect(screen.queryByText(/Covers/)).toBeNull();
    });

    it("saves the heading on Enter, as one line", async () => {
      const db = setup(three());
      render(<WritingStep piece={free()} onChanged={() => {}} />);
      const h = await settled("Section heading (H2)");
      h.focus();
      fireEvent.change(h, { target: { value: "A new\nheading" } });
      expect(fireEvent.keyDown(h, { key: "Enter" })).toBe(false);
      await waitFor(() => expect(updates(db)).toEqual([{ heading: "A new heading" }]));
      expect(headingBox()).toBe("A new heading");
    });

    it("copies the section and the draft from the menu, and shows the text when the browser refuses", async () => {
      setup(three());
      const written = vi.fn(async (_text: string) => {});
      vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText: written } }));
      render(<WritingStep piece={free()} onChanged={() => {}} />);
      await screen.findByLabelText("Section text");
      type("one, typed");
      openMenu();
      await act(async () => { fireEvent.click(item("Copy this section")); });
      expect(written).toHaveBeenLastCalledWith("one, typed");
      expect(item("Copied")).toBeTruthy();
      await act(async () => { fireEvent.click(item("Copy entire draft")); });
      expect(written.mock.lastCall![0]).toBe("# Weekly planning\n\n## First\n\none, typed\n\n## Second\n\ntwo\n\n## Third\n\nthree");
      written.mockRejectedValueOnce(new Error("blocked"));
      await act(async () => { fireEvent.click(item("Copy this section")); });
      expect(screen.getByRole("dialog", { name: "Copy this text" })).toBeTruthy();
      vi.unstubAllGlobals();
    });

    it("clears the text only after asking, and does not offer it on a written section", async () => {
      const db = setup(three());
      render(<WritingStep piece={free()} onChanged={() => {}} />);
      await screen.findByLabelText("Section text");
      openMenu();
      fireEvent.click(item("Clear text…"));
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Clear this section's text" }));
      await waitFor(() => expect(editor().value).toBe(""));
      expect(updates(db)[0]).toMatchObject({ content: "", fact_check: null });
      cleanup();
      setup([section({ id: "a", status: "written", content: "x" }), section({ id: "b", position: 2, status: "written", content: "y" })]);
      render(<WritingStep piece={free()} onChanged={() => {}} />);
      await screen.findByLabelText("Section text");
      openMenu();
      expect(screen.getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["Copy this section", "Copy entire draft", "Delete section…"]);
    });

    it("deletes a section after asking, and opens the one before it", async () => {
      const rows = three();
      const db = setup(rows, { rpc: (n) => { if (n === "delete_section") rows.splice(1, 1); return undefined; } });
      render(<WritingStep piece={free()} onChanged={() => {}} />);
      await screen.findByLabelText("Section text");
      fireEvent.click(button("Next section"));
      await screen.findByText("Section 2");
      openMenu();
      fireEvent.click(item("Delete section…"));
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete this section" }));
      await waitFor(() => expect(headingBox()).toBe("First"));
      expect(db.rpcs).toEqual([{ name: "delete_section", args: { target_section: "b" } }]);
      await waitFor(() => expect(list().getAllByRole("listitem")).toHaveLength(2));
    });

    it("has only the delete item while a section is still at its research, and none in a finished piece", async () => {
      setup([section({ id: "a", status: "research" }), section({ id: "b", position: 2 })]);
      render(<WritingStep piece={piece()} onChanged={() => {}} />);
      await screen.findByTestId("research-step");
      openMenu();
      expect(screen.getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["Delete section…"]);
      cleanup();
      render(<WritingStep piece={piece({ stage: "done" })} onChanged={() => {}} />);
      await screen.findByTestId("research-step");
      expect(screen.queryByRole("button", { name: "More actions" })).toBeNull();
    });

    it("counts the words in the bottom bar and says when an AI draft was the start", async () => {
      setup([section({ content: "one two three", ai_draft: "x" })]);
      render(<WritingStep piece={piece()} onChanged={() => {}} />);
      expect(await screen.findByText("3 words")).toBeTruthy();
      expect(screen.getByText("Started from an AI draft")).toBeTruthy();
    });
  });

  describe("points and sources", () => {
    const points = { titles: [], points: [{ point: "A" }, { point: "B" }], extra_sub_sections: [], thin: [] } as unknown as Section["points"];
    const items = [{ id: "r1", statement: "First source", sources: null }, { id: "r2", statement: "Second source", sources: null }];
    const rows = (over: Partial<Section> = {}) => [section({ id: "a", heading: "First", content: "one", points, ...over }), section({ id: "b", position: 2, heading: "Second", content: "two" })];
    const panel = () => screen.queryByRole("complementary", { name: "Points and sources" });
    const listOpen = () => list().getByRole("button", { name: "Section list" }).getAttribute("aria-expanded") === "true";
    const tab = (name: RegExp) => screen.getByRole("tab", { name });
    const start = async () => {
      render(<WritingStep piece={free()} onChanged={() => {}} />);
      await screen.findByLabelText("Section text");
      await act(async () => {});
    };

    it("folds the list while the panel is open beside the text, and closing it brings the list back", async () => {
      setup(rows(), { items });
      await start();
      expect(panel()).toBeTruthy();
      expect(listOpen()).toBe(false);
      fireEvent.click(button("Close points and sources"));
      expect(panel()).toBeNull();
      expect(listOpen()).toBe(true);
      expect(document.activeElement).toBe(button("Points and sources"));
      fireEvent.click(list().getByRole("button", { name: "Section list" })); // folded by choice
      fireEvent.click(button("Points and sources"));
      fireEvent.click(button("Points and sources"));
      expect(listOpen()).toBe(false);
    });

    it("closes the panel when the list is unfolded, and remembers that", async () => {
      setup(rows(), { items });
      await start();
      fireEvent.click(list().getByRole("button", { name: "Section list" }));
      expect(listOpen()).toBe(true);
      expect(panel()).toBeNull();
      cleanup();
      await start();
      expect(panel()).toBeNull();
      expect(listOpen()).toBe(true);
    });

    it("is closed at first for a section that started from an AI draft, until the writer chooses", async () => {
      setup(rows({ ai_draft: "one" }), { items });
      await start();
      expect(panel()).toBeNull();
      fireEvent.click(button("Points and sources"));
      cleanup();
      await start();
      expect(panel()).toBeTruthy();
    });

    it("has two tabs with their numbers, and the arrow keys move between them", async () => {
      setup(rows(), { items });
      await start();
      expect(tab(/Points/).textContent).toBe("Points 2");
      expect(tab(/Points/).getAttribute("aria-selected")).toBe("true");
      fireEvent.keyDown(tab(/Points/), { key: "ArrowRight" });
      expect(tab(/Research/).textContent).toBe("Research 2");
      expect(tab(/Research/).getAttribute("aria-selected")).toBe("true");
      expect(document.activeElement).toBe(tab(/Research/));
      expect(screen.getByText("First source")).toBeTruthy();
    });

    it("opens on Research when there is nothing else, and shows the points of the scope at the end of Points", async () => {
      setup(rows({ points: null }), { items });
      await start();
      expect(tab(/Research/).getAttribute("aria-selected")).toBe("true");
      cleanup();
      setup(rows({ points: null, expectation_ids: ["e1"] }), { items }, { ...contract, expectations: [{ id: "e1", text: "Explain the cause" }] });
      await start();
      expect(tab(/Points/).getAttribute("aria-selected")).toBe("true");
      expect(within(panel()!).getByRole("heading", { name: "Covers from your scope" })).toBeTruthy();
      expect(within(panel()!).getByText("Explain the cause")).toBeTruthy();
    });

    it("shows a source from its number, in the panel and in a fact flag", async () => {
      const facts = { checked_at: "t", rev: 1, flags: [{ sentence: "one", kind: "mismatch" as const, issue: "Off by one.", item_id: "r1" }] };
      setup(rows({ fact_check: facts }), { items });
      await start();
      fireEvent.click(button("evidence 2"));
      await waitFor(() => expect(document.activeElement!.textContent).toBe("Second source"));
      fireEvent.click(button("Close points and sources"));
      fireEvent.click(button("Source 1"));
      await waitFor(() => expect(document.activeElement!.textContent).toBe("First source"));
      expect(tab(/Research/).getAttribute("aria-selected")).toBe("true");
      expect(localStorage.getItem("writ.rail.p1")).toBe("closed"); // a look at one source is not a choice
      // Coming back to the tab later does not move the focus to that source again.
      fireEvent.click(tab(/Points/));
      tab(/Points/).focus();
      fireEvent.keyDown(tab(/Points/), { key: "ArrowRight" });
      expect(document.activeElement).toBe(tab(/Research/));
      // Opened again by hand, it starts at the points.
      fireEvent.click(button("Points and sources"));
      fireEvent.click(button("Points and sources"));
      expect(tab(/Points/).getAttribute("aria-selected")).toBe("true");
    });

    it("has no button when there is nothing to show", async () => {
      setup(rows({ points: null }));
      await start();
      expect(screen.queryByRole("button", { name: "Points and sources" })).toBeNull();
      expect(listOpen()).toBe(true);
    });

    it("goes under the text, and leaves the list alone, when the page is too narrow for both", async () => {
      vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ width: 700 } as DOMRect);
      setup(rows(), { items });
      await start();
      expect(panel()!.parentElement!.className).toBe("writer-page below");
      expect(listOpen()).toBe(true);
      vi.unstubAllGlobals();
    });
  });

  describe("marking a section written", () => {
    /** Three sections; the database marks one written when asked. */
    function three(second: Section["status"] = "writing") {
      const rows = [section({ id: "a", heading: "First", content: "one" }), section({ id: "b", position: 2, heading: "Second", content: "two", status: second }), section({ id: "c", position: 3, heading: "Third", content: "three" })];
      let refuse = false;
      const db = fakeDb((q) => {
        const id = q.calls.find((c) => c.name === "eq" && c.args[0] === "id")?.args[1];
        const row = rows.findIndex((r) => r.id === id);
        const change = q.calls.find((c) => c.name === "update")?.args[0] as Partial<Section> | undefined;
        if (q.table === "piece_contracts") return { data: contract };
        if (q.table !== "piece_sections") return { data: [] };
        if (change) { rows[row] = { ...rows[row], ...change }; return { data: [{ id }] }; }
        return { data: row < 0 ? [...rows] : rows[row] };
      }, (name, args) => {
        if (refuse) return { error: { message: "section_not_ready" } };
        const row = rows.findIndex((r) => r.id === (args as { target_section: string }).target_section);
        if (name === "complete_section") rows[row] = { ...rows[row], status: "written" };
        return undefined;
      });
      return { db, refuse: () => { refuse = true; } };
    }
    const mark = () => fireEvent.click(button("Mark section written"));

    it("opens the next unwritten section at its header, then the first one left, and stays after the last", async () => {
      three("written");
      const onContinue = vi.fn();
      render(<WritingStep piece={free()} onChanged={() => {}} onContinue={onContinue} />);
      await screen.findByLabelText("Section text");
      fireEvent.click(button(/3\. Third/));
      await screen.findByText("Section 3");
      const scrolled = vi.fn();
      Element.prototype.scrollIntoView = function (this: Element, how) { scrolled(this.getAttribute("aria-label"), how); };
      mark();
      await waitFor(() => expect(headingBox()).toBe("First"));
      expect(document.activeElement).toBe(screen.getByRole("group", { name: "Section 1" }));
      expect(scrolled.mock.calls).toEqual([["Section 1", { block: "start" }]]);
      await waitFor(() => expect(button("Mark section written").disabled).toBe(false));
      expect(screen.queryByText("Writing is complete.")).toBeNull();
      expect(screen.queryByRole("button", { name: /Send to/ })).toBeNull();
      mark();
      expect(await screen.findByText("Writing is complete.")).toBeTruthy();
      expect(headingBox()).toBe("First");
      fireEvent.click(button("Send to sign-off →"));
      await waitFor(() => expect(onContinue).toHaveBeenCalledTimes(1));
    });

    it("stays on the section with the error when that fails, and opens nothing else in the meantime", async () => {
      const { refuse } = three();
      refuse();
      render(<WritingStep piece={free()} onChanged={() => {}} />);
      await screen.findByLabelText("Section text");
      mark();
      expect(button("Next section").disabled).toBe(true);
      expect(button(/2\. Second/).disabled).toBe(true);
      expect(await screen.findByText(/section_not_ready/)).toBeTruthy();
      expect(headingBox()).toBe("First");
    });

    it("reopens a section in place, and takes the bar away", async () => {
      const { db } = three("written");
      render(<WritingStep piece={free()} onChanged={() => {}} onContinue={() => {}} />);
      await screen.findByLabelText("Section text");
      mark();
      await waitFor(() => expect(headingBox()).toBe("Third"));
      mark();
      await screen.findByText("Writing is complete.");
      fireEvent.click(button(/2\. Second/));
      await waitFor(() => expect(headingBox()).toBe("Second"));
      fireEvent.click(button("Reopen"));
      await waitFor(() => expect(screen.queryByText("Writing is complete.")).toBeNull());
      expect(headingBox()).toBe("Second");
      expect(updates(db)).toEqual([{ status: "writing" }]);
    });

    it("sends a format with image prompts there", async () => {
      setup([section({ status: "written", content: "x" })]);
      render(<WritingStep piece={piece({ recipe: { outline: { mode: "off" }, sections: { research: false }, image_prompts: { enabled: true } } })} onChanged={() => {}} onContinue={() => {}} />);
      expect(await screen.findByRole("button", { name: "Send to image prompts →" })).toBeTruthy();
    });
  });
});
