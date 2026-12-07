// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "../test/fakeDb";
import type { Piece, ResearchItem, Section } from "../lib/types";

vi.mock("./LockBanner", () => ({
  LockBanner: ({ holder }: { holder: { label: string } }) => <div role="status">{holder.label} is editing the research</div>,
}));
vi.mock("../lib/showCosts", () => ({ useShowCosts: () => true }));
const ctx = vi.hoisted(() => ({ lock: { other: null as null | { label: string; kind: "person"; since: string }, problem: null, takeOver: async () => {}, ensure: async () => true } }));
vi.mock("../lib/locks", () => ({
  useEditLock: () => ctx.lock,
  withShortLock: async (_piece: string, _scope: string, fn: () => Promise<unknown>) => await fn(),
}));
// The buttons that talk to the AI, and the confirm dialog, have their own tests.
vi.mock("./ui", async (orig) => {
  const real = await orig<typeof import("./ui")>();
  return {
    ...real,
    AiAction: ({ label, disabled }: { label: string; disabled?: boolean }) => <button type="button" disabled={disabled}>{label}</button>,
    ClearButton: ({ label, disabledReason }: { label: string; disabledReason: string | null }) => <button type="button" disabled={disabledReason !== null}>{label}</button>,
  };
});

import { ResearchStep } from "./ResearchStep";

const item = (over: Partial<ResearchItem> = {}): ResearchItem => ({
  id: "r1", piece_id: "p1", scope: "piece", source_id: "src1", card_id: null, statement: "Acme cut stock-outs by 18% in 2024.", quote: "Stock-outs fell 18%.",
  source_type: "practitioner", secondary: false, quote_status: "cited", status: "unreviewed", edited: false, created_at: "2026-03-01T00:00:00Z",
  sources: { id: "src1", url: "https://www.acme.test/case", title: "Acme case", published: "2024", in_library: false }, ...over,
});
const recipe = (research: Record<string, unknown> = {}) => ({
  research: { enabled: true, web_search: true, review: true, manual: true, cards: false, library: false, ...research },
  sections: { research: true, reuse_piece_items: false },
});
const piece = (over: Partial<Piece> = {}): Piece => ({
  id: "p1", company_id: "c1", code: "SI-1", version: 1, lineage_id: "l1", revised_by: null, review_due_at: null, last_reviewed_at: null, origin_notes: "",
  title: "Weekly planning", topic: "weekly planning", primary_keyword: "", format_id: null, goal: "", audience_notes: "", section_timing: "just_in_time", stage: "research",
  analysis: null, recipe: recipe(), brief_extra: {}, customer_approval: null, outline_confirmed_at: null, final_check: null, final_text: null,
  seo_geo_outline: null, seo_geo_final: null, memory_check: null, signed_off_by: null, signed_off_at: null, created_at: "2026-03-01T00:00:00Z", updated_at: "2026-03-01T00:00:00Z", ...over,
});

function setup(items: ResearchItem[], rpc?: (n: string, a: unknown) => { error?: { message: string } } | undefined) {
  return fakeDb((q) => {
    if (q.table === "research_items") return { data: items };
    return { data: [] };
  }, rpc);
}
const show = (p: Piece, opts: { section?: Section; onAdvanced?: () => void } = {}) => {
  const onAdvanced = opts.onAdvanced ?? vi.fn();
  render(<ResearchStep piece={p} section={opts.section} onAdvanced={onAdvanced} />);
  return onAdvanced;
};
const reviewCalls = (db: { rpcs: { name: string; args: unknown }[] }) => db.rpcs.filter((r) => r.name === "review_item").map((r) => r.args);

// jsdom has no layout, so it has no scrollIntoView; the step calls it to keep the focused item in view.
beforeEach(() => { ctx.lock.other = null; ctx.lock.ensure = async () => true; Element.prototype.scrollIntoView = () => {}; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("ResearchStep", () => {
  it("shows an empty state, offers automated research, and lets the writer continue without it", async () => {
    setup([]);
    show(piece());
    expect(await screen.findByText("No research yet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Do automated research" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Continue without research" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("offers no web search when the format switches it off", async () => {
    setup([]);
    show(piece({ recipe: recipe({ web_search: false }) }));
    await screen.findByText("No research yet");
    expect(screen.queryByRole("button", { name: "Do automated research" })).toBeNull();
  });

  it("lists items to review, unreviewed first, and blocks finishing until each is decided", async () => {
    setup([item({ id: "a", status: "approved", statement: "Already approved finding here." }), item({ id: "b", statement: "A finding still waiting for review." })]);
    show(piece());
    expect(await screen.findByText("1/2 items to review")).toBeTruthy();
    const claims = screen.getAllByText(/finding/).map((n) => n.textContent);
    expect(claims[0]).toBe("A finding still waiting for review.");
    expect((screen.getByRole("button", { name: "Finish research" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows the publisher, and 'Your insights' for an item from a card", async () => {
    setup([item({ id: "a" }), item({ id: "b", card_id: "card1", source_id: null, sources: null, statement: "From our own card, long enough." })]);
    show(piece());
    expect(await screen.findByText("acme.test")).toBeTruthy();
    expect(screen.getByText("Your insights")).toBeTruthy();
  });

  it("warns when a quote could not be found in the source", async () => {
    setup([item({ quote_status: "unverified" })]);
    show(piece());
    expect(await screen.findByText(/wasn't found word for word in the source/)).toBeTruthy();
  });

  it("approves an item with the review function, and shows it at once", async () => {
    const db = setup([item({ id: "a" })]);
    show(piece());
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    await waitFor(() => expect(reviewCalls(db)).toEqual([{ item: "a", decision: "approved", new_statement: null }]));
    expect(await screen.findByText("1 approved, 0 rejected")).toBeTruthy();
  });

  it("rejects an item, and can undo the decision", async () => {
    const db = setup([item({ id: "a" })]);
    show(piece());
    fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(reviewCalls(db)).toEqual([
      { item: "a", decision: "rejected", new_statement: null },
      { item: "a", decision: "unreviewed", new_statement: null },
    ]));
  });

  it("saves an edited statement together with its approval", async () => {
    const db = setup([item({ id: "a" })]);
    show(piece());
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Statement"), { target: { value: "Acme cut stock-outs by 18%." } });
    fireEvent.click(screen.getByRole("button", { name: "Save and approve" }));
    await waitFor(() => expect(reviewCalls(db)).toEqual([{ item: "a", decision: "approved", new_statement: "Acme cut stock-outs by 18%." }]));
  });

  it("reviews from the keyboard: a approves, r rejects, j moves on", async () => {
    const db = setup([item({ id: "a", statement: "First finding, long enough to read." }), item({ id: "b", statement: "Second finding, long enough to read." })]);
    show(piece());
    await screen.findByText("2/2 items to review");
    // The keys work once the first item is the focused one (the listener is attached by then). A slow machine needs longer than the default wait.
    await waitFor(() => expect(document.querySelector("article.focused")).not.toBeNull(), { timeout: 5000 });
    fireEvent.keyDown(document.body, { key: "a" });
    await waitFor(() => expect(reviewCalls(db).length).toBe(1), { timeout: 5000 });
    fireEvent.keyDown(document.body, { key: "j" });
    fireEvent.keyDown(document.body, { key: "r" });
    await waitFor(() => expect(reviewCalls(db).length).toBe(2), { timeout: 5000 });
    expect(reviewCalls(db)[0]).toMatchObject({ decision: "approved" });
    expect(reviewCalls(db)[1]).toMatchObject({ decision: "rejected" });
  });

  it("ignores review keys typed in a text box", async () => {
    const db = setup([item({ id: "a" })]);
    show(piece());
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.keyDown(screen.getByLabelText("Statement"), { key: "a" });
    expect(reviewCalls(db)).toEqual([]);
  });

  it("shows the database's refusal and reloads the list", async () => {
    const db = setup([item({ id: "a" })], () => ({ error: { message: "this item is already decided" } }));
    show(piece());
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    expect((await screen.findByRole("alert")).textContent).toBe("this item is already decided");
    await waitFor(() => expect(db.queries.filter((q) => q.table === "research_items" && q.calls.some((c) => c.name === "order")).length).toBeGreaterThan(1));
  });

  it("does not review while someone else holds the research lock", async () => {
    ctx.lock.ensure = async () => false;
    const db = setup([item({ id: "a" })]);
    show(piece());
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Someone else is working on the research/);
    expect(db.rpcs).toEqual([]);
  });

  it("shows who holds the lock", async () => {
    ctx.lock.other = { label: "Sam", kind: "person", since: "2026-03-05T10:00:00Z" };
    setup([]);
    show(piece());
    expect((await screen.findByRole("status")).textContent).toBe("Sam is editing the research");
  });

  it("finishes the piece's research and moves on", async () => {
    const db = setup([item({ id: "a", status: "approved" })]);
    const onAdvanced = show(piece());
    fireEvent.click(await screen.findByRole("button", { name: "Finish research" }));
    await waitFor(() => expect(onAdvanced).toHaveBeenCalled());
    expect(db.rpcs).toEqual([{ name: "complete_piece_research", args: { target_piece: "p1" } }]);
  });

  it("does not move on when finishing is refused, and says why", async () => {
    setup([item({ id: "a", status: "approved" })], () => ({ error: { message: "the contract is not confirmed" } }));
    const onAdvanced = show(piece());
    fireEvent.click(await screen.findByRole("button", { name: "Finish research" }));
    expect((await screen.findByRole("alert")).textContent).toBe("the contract is not confirmed");
    expect(onAdvanced).not.toHaveBeenCalled();
  });

  it("approves items automatically, with no review keys, when the format has no review step", async () => {
    setup([item({ id: "a", status: "approved" })]);
    show(piece({ recipe: recipe({ review: false }) }));
    expect(await screen.findByText("1 item, approved automatically")).toBeTruthy();
    expect(screen.queryByText(/Keys:/)).toBeNull();
  });

  it("is read-only once research is finished, and offers to reopen it", async () => {
    const db = setup([item({ id: "a", status: "approved" })]);
    const onAdvanced = show(piece({ stage: "outline" }));
    expect(await screen.findByText("Locked")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Finish research" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reopen research" }));
    await waitFor(() => expect(onAdvanced).toHaveBeenCalled());
    expect(db.rpcs).toEqual([{ name: "reopen_piece_research", args: { target_piece: "p1" } }]);
  });

  it("works on one section: loads its items and finishes the section's research", async () => {
    const section = { id: "s1", status: "research", heading: "Why weekly" } as Section;
    const db = setup([item({ id: "a", status: "approved", scope: "section" })]);
    const onAdvanced = show(piece({ stage: "writing" }), { section });
    fireEvent.click(await screen.findByRole("button", { name: "Finish research" }));
    await waitFor(() => expect(onAdvanced).toHaveBeenCalled());
    expect(db.rpcs).toEqual([{ name: "complete_section_research", args: { target_section: "s1" } }]);
    const read = db.queries.find((q) => q.table === "research_items")!;
    expect(read.calls).toContainEqual({ name: "eq", args: ["section_key", "s1"] });
  });

  it("shows an error when the research cannot be loaded", async () => {
    fakeDb(() => ({ error: { message: "permission denied for table research_items" } }));
    show(piece());
    expect((await screen.findByRole("alert")).textContent).toMatch(/permission/i);
  });

  it("lets the writer add a source to the library from an item", async () => {
    setup([item({ id: "a", status: "approved" })]);
    const calls: unknown[] = [];
    const lib = await import("../lib/supabase");
    vi.spyOn(lib, "callFunction").mockImplementation((async (name: string, body: unknown) => { calls.push([name, body]); return { in_library: true }; }) as never);
    show(piece());
    await screen.findByText("1 approved, 0 rejected");
    fireEvent.click(screen.getByText("Add source to library"));
    await waitFor(() => expect(calls).toEqual([["research", { action: "library", source_id: "src1", in_library: true }]]));
    await act(async () => {});
  });
});
