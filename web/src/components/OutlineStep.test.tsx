// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "../test/render";
import { fakeDb, type Answer, type Asked } from "../test/fakeDb";
import type { Contract, Piece, Section } from "../lib/types";

// Smoke test: the outline page loads, saves by itself, protects against a lost edit, and confirms. The big panels
// (analysis chat, SEO and GEO, card form) have their own concerns and are plain stand-ins here.
vi.mock("./CardForm", () => ({ CardForm: () => null, emptyCard: () => ({}) }));
vi.mock("./SeoGeoPanel", () => ({ SeoGeoPanel: () => null }));
vi.mock("./BlockTypePicker", () => ({ BlockTypePicker: () => null }));
vi.mock("./ChatPanel", () => ({ ChatPanel: () => <div data-testid="chat" /> }));
vi.mock("./LockBanner", () => ({
  LockBanner: ({ holder }: { holder: { label: string } }) => <div role="status">{holder.label} is editing the outline</div>,
}));
vi.mock("../lib/showCosts", () => ({ useShowCosts: () => false }));
const ctx = vi.hoisted(() => ({
  lock: { other: null as null | { label: string; kind: "person"; since: string }, problem: null, takeOver: async () => {}, ensure: async () => true },
}));
vi.mock("../lib/locks", () => ({
  useEditLock: () => ctx.lock,
  withShortLock: async (_p: string, _s: string, fn: () => Promise<unknown>) => await fn(),
}));
vi.mock("./ui", async (orig) => {
  const real = await orig<typeof import("./ui")>();
  return {
    ...real,
    AiAction: ({ label, disabled }: { label: string; disabled?: boolean }) => <button type="button" disabled={disabled}>{label}</button>,
    ClearButton: ({ label, disabledReason }: { label: string; disabledReason: string | null }) => <button type="button" disabled={disabledReason !== null}>{label}</button>,
  };
});

import { OutlineStep } from "./OutlineStep";

const section = (over: Partial<Section> = {}): Section => ({
  id: "s1", piece_id: "p1", position: 1, level: 2, depth: "standard", heading: "Why plans fail", purpose: "Shows the cause", expectation_ids: [], status: "research",
  brief: null, content: "", ai_draft: null, written_by: null, contract_check: null, fact_check: null, grammar_check: null, prose_check: null, content_rev: 1,
  structure: null, points: null, updated_at: "2026-03-01T00:00:00Z", ...over,
});
const contract = (over: Partial<Contract> = {}): Contract => ({
  piece_id: "p1", core_question: "Why?", expectations: [{ id: "e1", text: "Explain the cause" }] as Contract["expectations"], confirmed_at: "2026-03-01T00:00:00Z", ...over,
});
const piece = (over: Partial<Piece> = {}): Piece => ({
  id: "p1", company_id: "c1", code: "SI-1", version: 1, lineage_id: "l1", revised_by: null, review_due_at: null, last_reviewed_at: null, origin_notes: "",
  title: "Weekly planning", topic: "weekly planning", primary_keyword: "", format_id: null, goal: "", audience_notes: "", section_timing: "just_in_time", stage: "outline",
  analysis: null, recipe: { outline: { mode: "free", ai_thread: false } }, brief_extra: {}, customer_approval: null, outline_confirmed_at: null,
  final_check: null, final_text: null, seo_geo_outline: null, seo_geo_final: null, memory_check: null, signed_off_by: null, signed_off_at: null,
  created_at: "2026-03-01T00:00:00Z", updated_at: "2026-03-01T00:00:00Z", ...over,
});

function setup(rows: Section[], opts: { saved?: Section[]; rpc?: (n: string) => Answer | undefined } = {}) {
  return fakeDb((q: Asked) => {
    if (q.table === "piece_sections") {
      // The check before a save reads only some columns; the page itself reads every column.
      const cols = q.calls.find((c) => c.name === "select")?.args[0];
      return { data: cols === "*" ? rows : (opts.saved ?? rows) };
    }
    if (q.table === "piece_contracts") return { data: contract() };
    return { data: [] };
  }, (n) => opts.rpc?.(n));
}
const rpcs = (db: ReturnType<typeof fakeDb>, name: string) => db.rpcs.filter((r) => r.name === name);

beforeEach(() => { ctx.lock.other = null; ctx.lock.ensure = async () => true; Element.prototype.scrollIntoView = () => {}; });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("OutlineStep", () => {
  it("shows the saved sections as a draft outline", async () => {
    setup([section(), section({ id: "s2", position: 2, heading: "What to do", purpose: "Gives the fix" })]);
    render(<OutlineStep piece={piece()} onAdvanced={() => {}} onChanged={() => {}} />);
    expect(((await screen.findByLabelText("Section 1 heading")) as HTMLInputElement).value).toBe("Why plans fail");
    expect((screen.getByLabelText("Section 2 heading") as HTMLInputElement).value).toBe("What to do");
    expect(screen.getByText("Draft")).toBeTruthy();
  });

  it("names the scope points no section covers", async () => {
    setup([section()]);
    render(<OutlineStep piece={piece()} onAdvanced={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText(/Not covered by any section: "Explain the cause"/)).toBeTruthy();
  });

  it("saves an edited heading by itself after 1.2 seconds, through save_outline", async () => {
    const db = setup([section()]);
    render(<OutlineStep piece={piece()} onAdvanced={() => {}} onChanged={() => {}} />);
    const h = await screen.findByLabelText("Section 1 heading");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.change(h, { target: { value: "Why weekly plans fail" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
    expect(rpcs(db, "save_outline")).toHaveLength(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    vi.useRealTimers();
    await waitFor(() => expect(rpcs(db, "save_outline")).toHaveLength(1));
    const args = rpcs(db, "save_outline")[0].args as { target_piece: string; sections: { heading: string }[] };
    expect(args.target_piece).toBe("p1");
    expect(args.sections.map((s) => s.heading)).toEqual(["Why weekly plans fail"]);
  });

  it("does not overwrite an outline someone else saved meanwhile", async () => {
    const db = setup([section()], { saved: [section({ heading: "Their heading" })] });
    render(<OutlineStep piece={piece()} onAdvanced={() => {}} onChanged={() => {}} />);
    const h = await screen.findByLabelText("Section 1 heading");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.change(h, { target: { value: "My heading" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    vi.useRealTimers();
    await new Promise((r) => setTimeout(r, 20));
    expect(rpcs(db, "save_outline")).toHaveLength(0);
  });

  it("does not save while someone else holds the outline, and shows the banner", async () => {
    const db = setup([section()]);
    ctx.lock.other = { label: "Sam", kind: "person", since: "2026-03-01T00:00:00Z" };
    render(<OutlineStep piece={piece()} onAdvanced={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText("Sam is editing the outline")).toBeTruthy();
    expect((screen.getByLabelText("Section 1 heading") as HTMLInputElement).disabled).toBe(true);
    expect(rpcs(db, "save_outline")).toHaveLength(0);
  });

  it("confirms the outline and moves on", async () => {
    const db = setup([section()]);
    const onAdvanced = vi.fn();
    render(<OutlineStep piece={piece()} onAdvanced={onAdvanced} onChanged={() => {}} />);
    await screen.findByLabelText("Section 1 heading");
    fireEvent.click(screen.getByRole("button", { name: "Confirm outline" }));
    await waitFor(() => expect(onAdvanced).toHaveBeenCalledTimes(1));
    expect(rpcs(db, "confirm_outline")).toEqual([{ name: "confirm_outline", args: { target_piece: "p1" } }]);
  });

  it("stays on the page and shows the error when confirming fails", async () => {
    setup([section()], { rpc: (n) => (n === "confirm_outline" ? { error: { message: "outline_not_ready" } } : undefined) });
    const onAdvanced = vi.fn();
    render(<OutlineStep piece={piece()} onAdvanced={onAdvanced} onChanged={() => {}} />);
    await screen.findByLabelText("Section 1 heading");
    fireEvent.click(screen.getByRole("button", { name: "Confirm outline" }));
    expect(await screen.findByText(/outline_not_ready/)).toBeTruthy();
    expect(onAdvanced).not.toHaveBeenCalled();
  });

  it("with no sections yet, shows the analysis step and no way to confirm", async () => {
    setup([]);
    render(<OutlineStep piece={piece()} onAdvanced={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText("Benchmark your scope and research against the original topic")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Confirm outline" })).toBeNull();
  });

  it("is read-only once confirmed, and can be reopened while writing", async () => {
    const db = setup([section()]);
    const onChanged = vi.fn();
    render(<OutlineStep piece={piece({ outline_confirmed_at: "2026-03-02T00:00:00Z", stage: "writing" })} onAdvanced={() => {}} onChanged={onChanged} />);
    expect(await screen.findByText("Confirmed")).toBeTruthy();
    expect((screen.getByLabelText("Section 1 heading") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Confirm outline" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reopen outline" }));
    await waitFor(() => expect(rpcs(db, "reopen_outline")).toHaveLength(1));
    expect(onChanged).toHaveBeenCalled();
  });
});
