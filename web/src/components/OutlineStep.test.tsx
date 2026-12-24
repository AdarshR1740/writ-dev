// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "../test/render";
import { fakeDb, type Answer, type Asked } from "../test/fakeDb";
import type { Contract, Piece, Section } from "../lib/types";

// The Outline page with its real rows, menus and dialogs. The conversation, the lock and the AI call are stand-ins.
const ctx = vi.hoisted(() => ({
  lock: { other: null as null | { label: string; kind: "person"; since: string }, problem: null, takeOver: async () => {}, ensure: async () => true },
  ai: null as null | ((body: { task: string }, signal?: AbortSignal) => Promise<unknown>),
  asked: [] as string[],
  chat: null as unknown,
}));
vi.mock("./ChatPanel", () => ({
  ChatPanel: ({ renderExtra }: { renderExtra: (m: unknown) => unknown }) => <div data-testid="chat">{(ctx.chat ? renderExtra(ctx.chat) : null) as never}</div>,
}));
vi.mock("./LockBanner", () => ({
  LockBanner: ({ holder }: { holder: { label: string } }) => <div role="status">{holder.label} is editing the outline</div>,
}));
vi.mock("../lib/locks", () => ({
  useEditLock: () => ctx.lock,
  withShortLock: async (_p: string, _s: string, fn: () => Promise<unknown>) => await fn(),
}));
vi.mock("../lib/supabase", async () => {
  const real = await vi.importActual<typeof import("../lib/supabase")>("../lib/supabase");
  return {
    ...real,
    callFunction: vi.fn(async (_n: string, body: { task: string }, o?: { signal?: AbortSignal }) => { ctx.asked.push(body.task); return await ctx.ai!(body, o?.signal); }),
  };
});

import { StoppedError } from "../lib/supabase";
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
  analysis: null, recipe: FREE as never, brief_extra: {}, customer_approval: null, outline_confirmed_at: null,
  final_check: null, final_text: null, seo_geo_outline: null, seo_geo_final: null, memory_check: null, signed_off_by: null, signed_off_at: null,
  created_at: "2026-03-01T00:00:00Z", updated_at: "2026-03-01T00:00:00Z", ...over,
});

const FREE = { outline: { mode: "free" } };
const TEMPLATE = { outline: { mode: "fixed", template: ["The challenge", "The result"] } };

/** The database as the page sees it. `save_outline` changes the rows, so a reload shows what was saved. */
function setup(rows: Section[], opts: { saved?: Section[]; rpc?: (n: string) => Answer | undefined; points?: { id: string; text: string }[]; researched?: string[] } = {}) {
  let now = rows;
  let made = 0;
  return fakeDb((q: Asked) => {
    if (q.table === "piece_sections") {
      // The check before a save reads only some columns; the page itself reads every column.
      const cols = q.calls.find((c) => c.name === "select")?.args[0];
      return { data: cols === "*" ? now : (opts.saved ?? now) };
    }
    if (q.table === "piece_contracts") return { data: contract(opts.points ? { expectations: opts.points as Contract["expectations"] } : {}) };
    if (q.table === "research_items") return { data: (opts.researched ?? []).map((section_key) => ({ section_key })) };
    if (q.table === "threads") return { data: null };
    return { data: [] };
  }, (n, args) => {
    const answer = opts.rpc?.(n);
    if (n === "save_outline" && !answer?.error) {
      now = (args as { sections: Partial<Section>[] }).sections.map((s, i) => {
        const old = now.find((x) => x.id === s.id);
        return section({ ...old, ...s, id: old?.id ?? `db${++made}`, position: i + 1 });
      });
    }
    return answer;
  });
}
const rpcs = (db: ReturnType<typeof fakeDb>, name: string) => db.rpcs.filter((r) => r.name === name);
type Saved = { id: string; heading: string; purpose: string; level: number; expectation_ids: string[]; structure: unknown[] };
const saves = (db: ReturnType<typeof fakeDb>) => rpcs(db, "save_outline").map((r) => (r.args as { sections: Saved[] }).sections);

const show = (over: Partial<Piece> = {}, props: { onAdvanced?: () => void; onChanged?: () => void; headerSaving?: { current: Promise<void> | null } } = {}) =>
  render(<OutlineStep piece={piece(over)} onAdvanced={props.onAdvanced ?? (() => {})} onChanged={props.onChanged ?? (() => {})} headerSaving={props.headerSaving} />);
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const menu = (row: string, item: string) => { click(`Actions for ${row}`); fireEvent.click(screen.getByRole("menuitem", { name: item })); };
const headings = () => [...document.querySelectorAll(".outline-row")].map((li) => li.querySelector<HTMLInputElement>("input.outline-heading")?.value ?? li.querySelector(".outline-heading")!.textContent);
/** Opens a row by its heading, and gives its heading box. */
const openRow = async (heading: string) => {
  fireEvent.click(await screen.findByText(heading));
  return document.querySelector<HTMLInputElement>("input.outline-heading")!;
};
/** Lets the save that runs 1.2 seconds after an edit happen. */
async function autosave(change: () => void, ms = 1300) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  change();
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  vi.useRealTimers();
  await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
}
const dialog = () => screen.getByRole("dialog");

beforeEach(() => { ctx.lock.other = null; ctx.lock.ensure = async () => true; ctx.asked = []; ctx.ai = null; ctx.chat = null; Element.prototype.scrollIntoView = () => {}; });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

const two = () => [section(), section({ id: "s2", position: 2, heading: "What to do", purpose: "Gives the fix" })];
const withSub = () => [section(), section({ id: "h1", position: 2, level: 3, heading: "A closer look", purpose: "Detail" }), section({ id: "s2", position: 3, heading: "What to do", purpose: "Gives the fix" })];

describe("the first screen", () => {
  it("offers the two ways to start, and nothing else", async () => {
    setup([]);
    show();
    expect(await screen.findByText("No outline yet")).toBeTruthy();
    expect(screen.getByText("Start from your scope and research, or write the sections yourself.")).toBeTruthy();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Write my own", "Create outline"]);
    expect(screen.queryByText(/benchmark/i)).toBeNull();
  });

  it("starts one empty section by hand, stores nothing until it has a heading, and comes back when it is left empty", async () => {
    const db = setup([]);
    show();
    await screen.findByText("No outline yet");
    await autosave(() => click("Write my own"));
    const box = screen.getByLabelText("Section 1 heading");
    expect(document.activeElement).toBe(box);
    expect(saves(db)).toHaveLength(0);
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.getByText("No outline yet")).toBeTruthy();
  });

  it("opens a template format on its headings, and creates directions without asking first", async () => {
    setup([section({ heading: "The challenge", purpose: "" }), section({ id: "s2", position: 2, heading: "The result", purpose: "" })]);
    ctx.ai = async () => ({ sections: [{ id: "s1", heading: "The challenge", purpose: "Shows the cost", expectations: [1] }, { id: "s2", heading: "The result", purpose: "", expectations: [] }] });
    show({ recipe: TEMPLATE as never });
    await screen.findByText("The challenge");
    click("Create outline");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(await screen.findByText("Shows the cost")).toBeTruthy();
    expect(headings()).toEqual(["The challenge", "The result"]);
    // It has a direction now: creating again is in the menu.
    expect(screen.queryByRole("button", { name: "Create outline" })).toBeNull();
  });

  it("shows the first screen for a template format whose outline was cleared", async () => {
    setup([section({ purpose: "" })]);
    show({ recipe: TEMPLATE as never });
    await screen.findByText("Why plans fail");
    click("More actions");
    fireEvent.click(screen.getByRole("menuitem", { name: "Clear outline…" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Clear the outline" }));
    expect(await screen.findByText("No outline yet")).toBeTruthy();
    expect(button("Write my own")).toBeTruthy();
    expect(button("Create outline")).toBeTruthy();
  });
});

describe("Create outline", () => {
  const built = { sections: [{ heading: "New one", purpose: "Leads in", expectations: [1], sub_headings: [] }] };

  it("cannot be edited while it runs, then says it is ready, and runs nothing after it", async () => {
    const db = setup([]);
    let finish: (v: unknown) => void = () => {};
    ctx.ai = () => new Promise((ok) => { finish = ok; });
    show();
    await screen.findByText("No outline yet");
    click("Create outline");
    expect(await screen.findByText("Planning the sections…")).toBeTruthy();
    expect(button("Stop")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Write my own" })).toBeNull();
    await act(async () => { finish(built); });
    expect(await screen.findByText("The outline is ready. Edit it as you like, then confirm it.")).toBeTruthy();
    expect(ctx.asked).toEqual(["outline_build"]);
    expect(saves(db)).toHaveLength(1);
    expect(screen.getByText("New one")).toBeTruthy();
  });

  it("changes nothing when it is stopped", async () => {
    const db = setup([]);
    ctx.ai = (_b, signal) => new Promise((_ok, no) => signal!.addEventListener("abort", () => no(new StoppedError())));
    show();
    await screen.findByText("No outline yet");
    click("Create outline");
    fireEvent.click(await screen.findByRole("button", { name: "Stop" }));
    expect(await screen.findByText("Stopped. Your outline was not changed.")).toBeTruthy();
    expect(saves(db)).toHaveLength(0);
    expect((button("Create outline") as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows the error when it fails, and can be tried again", async () => {
    setup([]);
    ctx.ai = async () => { throw new Error("The AI didn't return an outline. Try again."); };
    show();
    await screen.findByText("No outline yet");
    click("Create outline");
    expect(await screen.findByText("The AI didn't return an outline. Try again.")).toBeTruthy();
    expect((button("Create outline") as HTMLButtonElement).disabled).toBe(false);
  });

  const again = async () => { click("More actions"); fireEvent.click(screen.getByRole("menuitem", { name: "Create again" })); return dialog(); };

  it("asks before it replaces an outline, and says only what is really lost", async () => {
    setup(two());
    show();
    await screen.findByText("Why plans fail");
    const box = await again();
    expect(within(box).getByText("Replace this outline?")).toBeTruthy();
    expect(within(box).getByText("Writ makes a new outline from your scope and research. A section that keeps its heading keeps its text and research.")).toBeTruthy();
    fireEvent.click(within(box).getByRole("button", { name: "Cancel" }));
    expect(ctx.asked).toEqual([]);
  });

  it("warns about text, research and content plans that go, and Undo brings the outline back", async () => {
    const db = setup([section({ content: "Written", structure: [{ type: "answer", note: "plan" }] as Section["structure"] })]);
    ctx.ai = async () => built;
    show();
    await screen.findByText("Why plans fail");
    const box = await again();
    expect(box.textContent).toContain("The others are deleted with their text and research, and Undo can't bring those back.");
    expect(box.textContent).toContain("Saved content plans are removed. Undo brings them back.");
    fireEvent.click(within(box).getByRole("button", { name: "Replace the outline" }));
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Reverted to your previous outline.")).toBeTruthy();
    expect(await screen.findByText("Why plans fail")).toBeTruthy();
    expect(saves(db)[1]).toMatchObject([{ heading: "Why plans fail", purpose: "Shows the cause", structure: [{ type: "answer", note: "plan" }] }]);
  });

  it("warns when only the research of a section would go", async () => {
    setup(two(), { researched: ["s2"] });
    show();
    await screen.findByText("Why plans fail");
    expect((await again()).textContent).toContain("The others are deleted");
  });

  it("only writes new directions in a template format", async () => {
    setup([section({ content: "Written" })]);
    show({ recipe: TEMPLATE as never });
    await screen.findByText("Why plans fail");
    const box = await again();
    expect(within(box).getByText("Write new directions?")).toBeTruthy();
    expect(within(box).getByText("Writ writes a new direction for each section and links your scope points. Your headings, text and research stay.")).toBeTruthy();
    expect(within(box).getByRole("button", { name: "Write new directions" })).toBeTruthy();
  });
});

describe("rows", () => {
  it("shows each section with its number, direction and points in words, and sub-headings with no number", async () => {
    setup([section({ expectation_ids: ["e1"] }), ...withSub().slice(1)]);
    show();
    await screen.findByText("Why plans fail");
    const [first, sub, last] = [...document.querySelectorAll(".outline-row")];
    expect(first.querySelector(".outline-n")!.textContent).toBe("1");
    expect(first.textContent).toContain("Shows the cause");
    expect(first.textContent).toContain("CoversExplain the cause");
    expect(sub.querySelector(".outline-n")).toBeNull();
    expect(sub.textContent).not.toMatch(/Covers|No point linked/);
    expect(last.querySelector(".outline-n")!.textContent).toBe("2");
    expect(last.textContent).toContain("No point linked");
    expect(document.body.textContent).not.toMatch(/Content plan|Plan section contents|How much it should say|SEO/);
    expect(screen.getByText(/2 sections/).textContent).toBe("2 sections · Saved");
  });

  it("says nothing about points when the scope has none", async () => {
    setup(two(), { points: [] });
    show();
    await screen.findByText("Why plans fail");
    expect(document.body.textContent).not.toMatch(/Covers|No point linked|covered/);
  });

  it("opens one row at a time for editing, in the field that was clicked", async () => {
    setup(two());
    show();
    fireEvent.click(await screen.findByText("Shows the cause"));
    expect(document.activeElement).toBe(screen.getByLabelText("Section 1 direction"));
    fireEvent.click(screen.getByText("What to do"));
    expect(document.activeElement).toBe(screen.getByLabelText("Section 2 heading"));
    expect(screen.queryByLabelText("Section 1 heading")).toBeNull();
  });

  it("keeps the text when Escape or a click outside closes the row", async () => {
    setup(two());
    show();
    fireEvent.change(await openRow("Why plans fail"), { target: { value: "Plans fail" } });
    fireEvent.keyDown(screen.getByLabelText("Section 1 heading"), { key: "Escape" });
    expect(headings()).toEqual(["Plans fail", "What to do"]);
    // The keyboard goes on from the row.
    expect(document.activeElement).toBe(button(/Edit section 1:/));
    fireEvent.change(await openRow("Plans fail"), { target: { value: "Why" } });
    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(document.querySelector("input.outline-heading")).toBeNull();
    expect(headings()).toEqual(["Why", "What to do"]);
  });

  it("saves nothing while a saved heading is empty, and puts it back when the row closes", async () => {
    const db = setup(two());
    show();
    const box = await openRow("Why plans fail");
    await autosave(() => {
      fireEvent.change(box, { target: { value: "" } });
      fireEvent.change(screen.getByLabelText("Section 1 direction"), { target: { value: "New direction" } });
    });
    expect(saves(db)).toHaveLength(0);
    expect(screen.getByText(/2 sections|1 section/).textContent).toContain("Not saved");
    await autosave(() => { fireEvent.keyDown(box, { key: "Escape" }); });
    expect(headings()).toEqual(["Why plans fail", "What to do"]);
    expect(saves(db).at(-1)).toMatchObject([{ id: "s1", heading: "Why plans fail", purpose: "New direction" }, { id: "s2" }]);
  });

  it("saves a section added here once, and updates that one after it", async () => {
    const db = setup([section()]);
    show();
    await screen.findByText("Why plans fail");
    click("+ Add section");
    await autosave(() => fireEvent.change(screen.getByLabelText("Section 2 heading"), { target: { value: "Extra" } }));
    expect(saves(db)).toHaveLength(1);
    // Still open, with the cursor in it.
    expect(document.activeElement).toBe(screen.getByLabelText("Section 2 heading"));
    await autosave(() => fireEvent.change(screen.getByLabelText("Section 2 direction"), { target: { value: "More" } }));
    expect(saves(db)[1][1]).toMatchObject({ id: "db1", heading: "Extra", purpose: "More" });
  });

  it("links and unlinks points in an open row", async () => {
    setup([section({ expectation_ids: ["e1"] })], { points: [{ id: "e1", text: "Explain the cause" }, { id: "e2", text: "Name the fix" }] });
    show();
    await openRow("Why plans fail");
    click("+ Add a point");
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Name the fix"]);
    fireEvent.click(screen.getByRole("menuitem"));
    click('Remove the point "Explain the cause" from this section');
    const covers = document.querySelector(".outline-covers")!;
    expect(covers.textContent).toContain("Name the fix");
    expect(covers.textContent).not.toContain("Explain the cause");
    // Still open: the button that was clicked was in the row.
    expect(screen.getByLabelText("Section 1 heading")).toBeTruthy();
  });

  it("offers the right actions, with the impossible ones off", async () => {
    setup(withSub());
    show();
    await screen.findByText("Why plans fail");
    const items = () => screen.getAllByRole("menuitem").map((m) => `${m.textContent}${(m as HTMLButtonElement).disabled ? " (off)" : ""}`);
    click("Actions for section 1");
    expect(items()).toEqual(["Add sub-heading", "Make it a sub-heading (off)", "Move up (off)", "Move down", "Remove"]);
    fireEvent.keyDown(screen.getAllByRole("menuitem")[0], { key: "Escape" });
    click('Actions for the sub-heading "A closer look"');
    expect(items()).toEqual(["Make it a main heading", "Move up (off)", "Move down", "Remove"]);
  });

  it("has no sub-heading actions in a template format, where rows can still be changed by hand", async () => {
    setup(two());
    show({ recipe: TEMPLATE as never });
    await screen.findByText("Why plans fail");
    click("Actions for section 1");
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Move up", "Move down", "Remove"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Move down" }));
    expect(headings()).toEqual(["What to do", "Why plans fail"]);
    fireEvent.change(await openRow("What to do"), { target: { value: "Renamed" } });
    click("+ Add section");
    fireEvent.change(screen.getByLabelText("Section 3 heading"), { target: { value: "Added" } });
    expect(headings()).toEqual(["Renamed", "Why plans fail", "Added"]);
    menu("section 2", "Remove");
    expect(headings()).toEqual(["Renamed", "Added"]);
  });

  it("adds a sub-heading at the end of the section, and changes levels", async () => {
    setup(withSub());
    show();
    await screen.findByText("Why plans fail");
    menu("section 1", "Add sub-heading");
    fireEvent.change(screen.getByLabelText("Sub-heading heading"), { target: { value: "Second look" } });
    expect(headings()).toEqual(["Why plans fail", "A closer look", "Second look", "What to do"]);
    menu("section 2", "Make it a sub-heading");
    expect(document.querySelectorAll(".outline-row.sub")).toHaveLength(3);
    menu('the sub-heading "A closer look"', "Make it a main heading");
    expect(document.querySelectorAll(".outline-row.sub")).toHaveLength(2);
  });

  it("removes an empty section at once, and asks first when something goes with it", async () => {
    setup([section({ content: "Written" }), ...withSub().slice(1), section({ id: "s3", position: 4, heading: "Bare", purpose: "" })], { researched: ["h1"] });
    show();
    await screen.findByText("Bare");
    menu("section 3", "Remove");
    expect(screen.queryByText("Bare")).toBeNull();
    menu("section 1", "Remove");
    const box = dialog();
    expect(within(box).getByText('Remove "Why plans fail"?')).toBeTruthy();
    expect(within(box).getByText("Its text is deleted. Its research is deleted. Its 1 sub-heading goes with it.")).toBeTruthy();
    fireEvent.click(within(box).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(headings()).toEqual(["What to do"]));
  });
});

describe("Ask AI", () => {
  it.each([["free", FREE], ["template", TEMPLATE]])("is there for a %s format", async (_n, recipe) => {
    setup(two());
    ctx.chat = { payload: { sections: [{ heading: "Why plans fail", purpose: "Better", expectations: [], level: 2 }, { heading: "Under it", purpose: "x", expectations: [], level: 3 }] } };
    show({ recipe: recipe as never });
    await screen.findByText("Why plans fail");
    click("Ask AI");
    expect(screen.getByTestId("chat")).toBeTruthy();
    fireEvent.click(screen.getByText("Use this outline"));
    expect(headings()).toEqual(["Why plans fail", "Under it"]);
    expect(document.querySelectorAll(".outline-row.sub")).toHaveLength(recipe === FREE ? 1 : 0);
    expect(button("Undo")).toBeTruthy();
  });
});

describe("nothing written is lost without a word", () => {
  const suggest = (heading: string) => { ctx.chat = { payload: { sections: [{ heading, purpose: "New", expectations: [], level: 2 }] } }; };

  it("asks before a suggestion takes away a section that has text or research", async () => {
    const db = setup([section({ content: "Written" }), section({ id: "s2", position: 2, heading: "What to do" })]);
    suggest("What to do");
    show();
    await screen.findByText("Why plans fail");
    click("Ask AI");
    fireEvent.click(screen.getByText("Use this outline"));
    expect(dialog().textContent).toContain('It leaves out "Why plans fail".');
    fireEvent.click(within(dialog()).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByTestId("chat")).toBeTruthy();
    fireEvent.click(screen.getByText("Use this outline"));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Use this outline" }));
    await waitFor(() => expect(headings()).toEqual(["What to do"]));
    expect(saves(db)).toHaveLength(0);
  });

  it("says so when clearing also deletes the research of the sections", async () => {
    setup([section()], { researched: ["s1"] });
    show();
    await screen.findByText("Why plans fail");
    click("More actions");
    fireEvent.click(screen.getByRole("menuitem", { name: "Clear outline…" }));
    expect(dialog().textContent).toContain("So is the research of those sections. The scope and the piece's own research stay.");
  });

  it("lets Undo win over an automatic save that is still waiting for the lock", async () => {
    const db = setup(two());
    suggest("Why plans fail");
    show();
    await screen.findByText("Why plans fail");
    click("Ask AI");
    let free: (v: boolean) => void = () => {};
    await autosave(() => {
      fireEvent.click(screen.getByText("Use this outline"));
      ctx.lock.ensure = () => new Promise((ok) => { free = ok; });
    });
    ctx.lock.ensure = async () => true;
    click("Undo");
    await screen.findByText("Reverted to your previous outline.");
    await act(async () => { free(true); await new Promise((r) => setTimeout(r, 20)); });
    expect(saves(db).map((s) => s.length)).toEqual([2]);
  });

  it("keeps the focus in the row when the point that had it is removed", async () => {
    setup([section({ expectation_ids: ["e1"] })]);
    show();
    await openRow("Why plans fail");
    const x = button('Remove the point "Explain the cause" from this section');
    x.focus();
    fireEvent.click(x);
    expect(document.activeElement).toBe(screen.getByLabelText("Section 1 heading"));
  });
});

describe("coverage and confirm", () => {
  const points = [{ id: "e1", text: "Explain the cause" }, { id: "e2", text: "Name the fix" }];

  it("counts the points covered, and links a missing one from the list", async () => {
    setup([section({ expectation_ids: ["e1"] }), section({ id: "s2", position: 2, heading: "What to do", expectation_ids: ["e1"] })], { points });
    show();
    await screen.findByText("Why plans fail");
    click(/1 of 2 points covered/);
    expect(screen.getByText("Points from your scope")).toBeTruthy();
    expect(screen.getByText("Sections 1, 2")).toBeTruthy();
    click(/Add to a section/);
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["1. Why plans fail", "2. What to do"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "2. What to do" }));
    expect(button(/All 2 points covered/)).toBeTruthy();
    expect(screen.getByText("Section 2")).toBeTruthy();
  });

  it("does not count a section that has no heading", async () => {
    setup([section()], { points });
    show();
    await screen.findByText("Why plans fail");
    click("+ Add section");
    click("+ Add a point");
    fireEvent.click(screen.getByRole("menuitem", { name: "Name the fix" }));
    expect(button(/0 of 2 points covered/)).toBeTruthy();
  });

  it("waits for a title that is being saved, and stays when that fails", async () => {
    const db = setup(two());
    const onAdvanced = vi.fn();
    let fail!: (e: Error) => void;
    const headerSaving = { current: new Promise<void>((_, no) => { fail = no; }) as Promise<void> | null };
    show({}, { onAdvanced, headerSaving });
    await screen.findByText("Why plans fail");
    click("Confirm outline");
    await act(async () => { fail(new Error("The title was not saved.")); });
    expect((await screen.findByRole("alert")).textContent).toBe("The title was not saved.");
    expect(rpcs(db, "confirm_outline")).toHaveLength(0);
    headerSaving.current = Promise.resolve();
    click("Confirm outline");
    await waitFor(() => expect(onAdvanced).toHaveBeenCalled());
  });

  it("confirms with points still missing, and moves on", async () => {
    const db = setup([section()], { points });
    const onAdvanced = vi.fn();
    show({}, { onAdvanced });
    await screen.findByText("Why plans fail");
    click("Confirm outline");
    await waitFor(() => expect(onAdvanced).toHaveBeenCalledTimes(1));
    expect(rpcs(db, "confirm_outline")).toEqual([{ name: "confirm_outline", args: { target_piece: "p1" } }]);
  });

  it("saves the last edit before it confirms", async () => {
    const db = setup([section()]);
    const onAdvanced = vi.fn();
    show({}, { onAdvanced });
    fireEvent.change(await openRow("Why plans fail"), { target: { value: "Latest" } });
    click("Confirm outline");
    await waitFor(() => expect(onAdvanced).toHaveBeenCalledTimes(1));
    expect(db.rpcs.map((r) => r.name)).toEqual(["save_outline", "confirm_outline"]);
    expect(saves(db)[0][0].heading).toBe("Latest");
  });

  it("does not drop a section that has a direction but no heading", async () => {
    const db = setup([section()]);
    show();
    await screen.findByText("Why plans fail");
    click("+ Add section");
    fireEvent.change(screen.getByLabelText("Section 2 direction"), { target: { value: "Half an idea" } });
    click("Confirm outline");
    expect(await screen.findByText("One section has no heading. Give it one, or remove it.")).toBeTruthy();
    expect(screen.getByText("Half an idea")).toBeTruthy();
    expect(rpcs(db, "confirm_outline")).toHaveLength(0);
  });

  it("stays on the page and shows the error when confirming fails", async () => {
    setup([section()], { rpc: (n) => (n === "confirm_outline" ? { error: { message: "outline_not_ready" } } : undefined) });
    const onAdvanced = vi.fn();
    show({}, { onAdvanced });
    await screen.findByText("Why plans fail");
    click("Confirm outline");
    expect(await screen.findByText(/outline_not_ready/)).toBeTruthy();
    expect(onAdvanced).not.toHaveBeenCalled();
  });

  it("is read-only once confirmed, and can be reopened while writing", async () => {
    const db = setup([section()]);
    const onChanged = vi.fn();
    show({ outline_confirmed_at: "2026-03-02T00:00:00Z", stage: "writing" }, { onChanged });
    expect(await screen.findByText("Confirmed")).toBeTruthy();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Reopen outline"]);
    fireEvent.click(screen.getByText("Why plans fail"));
    expect(screen.queryByLabelText("Section 1 heading")).toBeNull();
    click("Reopen outline");
    await waitFor(() => expect(rpcs(db, "reopen_outline")).toHaveLength(1));
    expect(onChanged).toHaveBeenCalled();
  });
});

describe("saving and the edit lock", () => {
  it("saves an edited heading by itself after 1.2 seconds, through save_outline", async () => {
    const db = setup([section()]);
    show();
    const box = await openRow("Why plans fail");
    await autosave(() => fireEvent.change(box, { target: { value: "Why weekly plans fail" } }), 1100);
    expect(saves(db)).toHaveLength(0);
    await autosave(() => fireEvent.change(box, { target: { value: "Why weekly plans fail so often" } }));
    expect(saves(db)).toHaveLength(1);
    expect(rpcs(db, "save_outline")[0].args).toMatchObject({ target_piece: "p1", sections: [{ id: "s1", heading: "Why weekly plans fail so often" }] });
  });

  it("does not overwrite an outline someone else saved meanwhile", async () => {
    const db = setup([section()], { saved: [section({ heading: "Their heading" })] });
    show();
    const box = await openRow("Why plans fail");
    await autosave(() => fireEvent.change(box, { target: { value: "My heading" } }));
    expect(saves(db)).toHaveLength(0);
    expect(screen.getByText("The outline changed while you were editing.")).toBeTruthy();
  });

  it("does not save while someone else holds the outline, and shows the banner", async () => {
    const db = setup([section()]);
    ctx.lock.other = { label: "Sam", kind: "person", since: "2026-03-01T00:00:00Z" };
    show();
    expect(await screen.findByText("Sam is editing the outline")).toBeTruthy();
    fireEvent.click(screen.getByText("Why plans fail"));
    expect(screen.queryByLabelText("Section 1 heading")).toBeNull();
    expect((button("Confirm outline") as HTMLButtonElement).disabled).toBe(true);
    expect(saves(db)).toHaveLength(0);
  });

  it("keeps the edits and says so when a save fails", async () => {
    setup([section()], { rpc: (n) => (n === "save_outline" ? { error: { message: "no connection" } } : undefined) });
    show();
    const box = await openRow("Why plans fail");
    await autosave(() => fireEvent.change(box, { target: { value: "Mine" } }));
    expect(screen.getByText(/Couldn't save. Your edits are kept here/)).toBeTruthy();
    expect(headings()).toEqual(["Mine"]);
  });
});

describe("the alignment check on the page", () => {
  const basis = { outline: "o1", scope: "s1" };
  const alignment = {
    checked_at: "2026-12-24T10:00:00.000Z", verdict: "mostly" as const, core_question: null, skipped: [], basis,
    problems: [{ section_id: "s2", title: "It pulls away", text: "It is about something else." }],
  };
  const answer = (n: string) => (n === "outline_basis" ? { data: basis } : undefined);

  it("is not on the first screen", async () => {
    setup([]);
    show();
    await screen.findByText("No outline yet");
    expect(screen.queryByRole("region", { name: "Alignment check" })).toBeNull();
  });

  it("goes to a section: its row opens and comes into view, also after the rows have moved", async () => {
    setup(two(), { rpc: answer });
    show({ outline_alignment: alignment });
    await screen.findByText("Why plans fail");
    menu("section 2", "Move up");
    const seen: Element[] = [];
    Element.prototype.scrollIntoView = function () { seen.push(this); };
    click("Go to section 1");
    expect(headings()).toEqual(["What to do", "Why plans fail"]);
    expect(document.activeElement).toBe(screen.getByLabelText("Section 1 heading"));
    expect(seen.at(-1)).toBe(document.querySelector(".outline-row"));
  });

  it("is off while an edit is not saved, and takes the outline's lock before it runs", async () => {
    setup(two(), { rpc: answer });
    show();
    const box = await openRow("Why plans fail");
    const run = () => button("Check alignment") as HTMLButtonElement;
    expect(run().disabled).toBe(false);
    fireEvent.change(box, { target: { value: "Another heading" } });
    expect([run().disabled, run().title]).toEqual([true, "Your last edit is not saved yet."]);
    fireEvent.change(box, { target: { value: "Why plans fail" } });
    ctx.lock.ensure = async () => false;
    click("Check alignment");
    expect((await screen.findByRole("alert")).textContent).toBe("Someone else is editing the outline. Take over from the banner to save your changes.");
    expect(ctx.asked).toEqual([]);
  });

  it("goes on while the conversation covers the outline", async () => {
    setup(two(), { rpc: answer });
    let done = (_v: unknown) => {};
    ctx.ai = () => new Promise((ok) => { done = ok; });
    show();
    await screen.findByText("Why plans fail");
    click("Check alignment");
    await screen.findByText("Checking the outline against your idea…");
    await waitFor(() => expect(ctx.asked).toEqual(["alignment_check"]));
    click("Ask AI");
    await act(async () => { done({ alignment }); });
    click("Edit outline");
    expect(await screen.findByText("Mostly matches your idea. 1 thing to look at.")).toBeTruthy();
  });

  it("can be read on a confirmed outline, and does not open a row for editing", async () => {
    setup(two(), { rpc: answer });
    show({ outline_confirmed_at: "2026-03-01T00:00:00Z", stage: "writing", outline_alignment: alignment });
    await screen.findByText("Why plans fail");
    expect(screen.queryByRole("button", { name: /^Check/ })).toBeNull();
    click("Go to section 2");
    expect(document.querySelector("input.outline-heading")).toBeNull();
    expect(document.activeElement).toBe(document.querySelectorAll(".outline-row")[1]);
  });
});
