// @vitest-environment jsdom
import { cleanup, createEvent, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "../test/render";
import { fakeDb, type Answer } from "../test/fakeDb";
import { normalise } from "../lib/recipes";
import type { Contract, Piece } from "../lib/types";

// The conversation has its own concerns: here it only shows what the scope adds under each message.
vi.mock("./ChatPanel", () => ({
  ChatPanel: ({ messages, renderExtra, beforeSend, onSent }: { messages: { id: string }[]; renderExtra: (m: unknown) => React.ReactNode; beforeSend?: () => Promise<void>; onSent: () => void }) => (
    <div data-testid="chat"><button type="button" onClick={async () => { await beforeSend?.(); onSent(); }}>send</button>{messages.map((m) => <div key={m.id}>{renderExtra(m)}</div>)}</div>
  ),
}));
vi.mock("./LockBanner", () => ({ LockBanner: ({ holder }: { holder: { label: string } }) => <div role="status">{holder.label} is editing the scope</div> }));
const ctx = vi.hoisted(() => ({
  lock: { other: null as null | { label: string; kind: "person"; since: string }, problem: null, takeOver: async () => {}, ensure: async () => true },
}));
vi.mock("../lib/locks", () => ({ useEditLock: () => ctx.lock, withShortLock: (_p: string, _s: string, fn: () => Promise<unknown>) => fn() }));

import { ScopeStep } from "./ScopeStep";

const piece = (over: Partial<Piece> = {}) => ({ id: "p1", stage: "outline", outline_confirmed_at: null, recipe: {}, ...over }) as Piece;
const recipe = (outline: "free" | "off" = "free") => normalise({ outline: { mode: outline }, contract: { mode: "full", ai_thread: true } } as never);
const three = [{ id: "a", text: "First" }, { id: "b", text: "Second" }, { id: "c", text: "Third" }];

/** A small database: updates, reopening and confirming change the one contract row. */
function setup(over: Partial<Contract> = {}, opts: { rpc?: (n: string) => Answer | undefined; messages?: unknown[]; readError?: () => boolean } = {}) {
  const row = { piece_id: "p1", core_question: "Why?", expectations: three, confirmed_at: "2026-03-01T00:00:00Z", ...over } as Contract;
  const saved: unknown[] = [];
  const db = fakeDb((q) => {
    if (q.table === "threads") return { data: { id: "t1", thread_messages: opts.messages ?? [] } };
    const update = q.calls.find((c) => c.name === "update")?.args[0];
    if (update) { saved.push(update); Object.assign(row, update); return { data: [{ piece_id: "p1" }] }; }
    if (opts.readError?.()) return { error: { message: "connection lost" } };
    return { data: { ...row } };
  }, (n) => {
    const a = opts.rpc?.(n);
    if (!a?.error && n === "reopen_contract") row.confirmed_at = null;
    return a;
  });
  return { db, saved, row };
}
const show = (p: Piece = piece(), r = recipe()) => {
  const spies = { onAdvanced: vi.fn(), onReopened: vi.fn(), onOpen: vi.fn() };
  render(<ScopeStep piece={p} recipe={r} onAdvanced={spies.onAdvanced} onReopened={spies.onReopened} next={{ label: "Outline", onOpen: spies.onOpen }} />);
  return spies;
};
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const points = () => screen.getAllByLabelText(/^Point \d/).map((e) => (e as HTMLTextAreaElement).value);

beforeEach(() => { ctx.lock.other = null; ctx.lock.ensure = async () => true; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("ScopeStep, confirmed", () => {
  it("shows the scope as text and leads on to the current step", async () => {
    setup();
    const s = show();
    expect(await screen.findByText("Why?")).toBeTruthy();
    expect(screen.getByText("3 points")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    click(/Go to Outline/);
    expect(s.onOpen).toHaveBeenCalledTimes(1);
  });

  it("changes nothing when the writer cancels the window", async () => {
    const { db } = setup();
    show();
    await screen.findByText("Why?");
    click("Edit");
    expect(await screen.findByText(/This scope is already confirmed/)).toBeTruthy();
    click("Cancel");
    await waitFor(() => expect(screen.queryByText(/This scope is already confirmed/)).toBeNull());
    expect(db.rpcs).toHaveLength(0);
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("reopens on OK, and starts from what is saved now", async () => {
    const { db, row } = setup();
    const s = show(piece({ outline_confirmed_at: "2026-03-02T00:00:00Z" }));
    await screen.findByText("Why?");
    row.core_question = "Changed by someone else?";
    click("Edit");
    expect(await screen.findByText(/confirm the scope, finish the research step and confirm the outline again/)).toBeTruthy();
    click("OK");
    expect(((await screen.findByLabelText("Core question")) as HTMLTextAreaElement).value).toBe("Changed by someone else?");
    expect(db.rpcs).toEqual([{ name: "reopen_contract", args: { target_piece: "p1" } }]);
    expect(s.onReopened).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
  });

  it.each([["writing", /Reopen the outline first/], ["done", /signed off/]] as const)("only explains why at the %s stage", async (stage, why) => {
    const { db } = setup();
    show(piece({ stage }));
    await screen.findByText("Why?");
    click("Edit");
    expect((await screen.findByRole("dialog")).textContent).toMatch(why);
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    click("OK");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(db.rpcs).toHaveLength(0);
  });

  it("says what to do when a piece without an outline already has text", async () => {
    setup({}, { rpc: () => ({ error: { message: "writing has started; reopen the outline first" } }) });
    show(piece({ stage: "writing" }), recipe("off"));
    await screen.findByText("Why?");
    click("Edit");
    fireEvent.click(await screen.findByRole("button", { name: "OK" }));
    expect(await screen.findByText(/Clear the text in the Writing step first/)).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("asks to reopen before it clears", async () => {
    const { saved } = setup();
    show();
    await screen.findByText("Why?");
    click("More actions");
    fireEvent.click(screen.getByRole("menuitem", { name: /Clear scope/ }));
    fireEvent.click(await screen.findByRole("button", { name: "OK" }));
    expect(await screen.findByText(/every point to include are removed/)).toBeTruthy();
    expect(saved).toHaveLength(0);
    click("Clear the scope");
    await waitFor(() => expect(saved).toEqual([{ core_question: "", expectations: [] }]));
  });

  it("asks to reopen before it takes a suggestion", async () => {
    const { db } = setup({}, { messages: [{ id: "m1", content: "", payload: { core_question: "New?", expectations: ["One"] } }] });
    show();
    await screen.findByText("Why?");
    click("Ask AI");
    fireEvent.click(screen.getByText("Use this suggestion"));
    fireEvent.click(await screen.findByRole("button", { name: "OK" }));
    expect(((await screen.findByLabelText("Core question")) as HTMLTextAreaElement).value).toBe("New?");
    expect(points()).toEqual(["One"]);
    expect(db.rpcs.map((r) => r.name)).toEqual(["reopen_contract"]);
  });

  it("never writes its old text over a change made elsewhere, when messages are sent", async () => {
    const { saved, row } = setup();
    show();
    await screen.findByText("Why?");
    click("Ask AI");
    row.core_question = "Changed by someone else?";
    click("send");
    expect(await screen.findByText("Changed by someone else?")).toBeTruthy();
    click("send");
    await waitFor(() => expect(screen.getByText("Changed by someone else?")).toBeTruthy());
    expect(saved).toHaveLength(0);
  });

  it("is open once reopened, even when reading it again fails", async () => {
    let fail = false;
    setup({}, { rpc: () => { fail = true; return undefined; }, readError: () => fail });
    const s = show();
    await screen.findByText("Why?");
    click("Edit");
    fireEvent.click(await screen.findByRole("button", { name: "OK" }));
    expect(await screen.findByText(/connection lost/)).toBeTruthy();
    expect(screen.getByLabelText("Core question")).toBeTruthy();
    expect(s.onReopened).toHaveBeenCalledTimes(1);
  });

  it("cannot be reopened while someone else holds it", async () => {
    setup();
    ctx.lock.other = { label: "Sam", kind: "person", since: "2026-03-01T00:00:00Z" };
    show();
    expect(await screen.findByText("Sam is editing the scope")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Edit" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("ScopeStep, open", () => {
  const open = async () => { const s = show(piece({ stage: "contract" })); await screen.findByLabelText("Core question"); return s; };

  it("saves without confirming, and drops empty points", async () => {
    const { db, saved } = setup({ confirmed_at: null });
    await open();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    click("+ Add point");
    fireEvent.change(screen.getByLabelText("Point 1"), { target: { value: "First, edited" } });
    click("Save changes");
    await waitFor(() => expect(saved).toEqual([{ core_question: "Why?", expectations: [{ id: "a", text: "First, edited" }, three[1], three[2]] }]));
    expect(db.rpcs).toHaveLength(0);
  });

  it("puts the cursor in a point that was just added", async () => {
    setup({ confirmed_at: null });
    await open();
    const before = screen.getAllByLabelText(/^Point \d+$/).length;
    click("+ Add point");
    expect(document.activeElement).toBe(screen.getByLabelText(`Point ${before + 1}`));
  });

  it("saves and then confirms", async () => {
    const { db, saved } = setup({ confirmed_at: null });
    const s = await open();
    click("Remove point 2");
    click("Confirm scope");
    await waitFor(() => expect(s.onAdvanced).toHaveBeenCalledTimes(1));
    expect(saved).toHaveLength(1);
    expect(db.rpcs.map((r) => r.name)).toEqual(["confirm_contract"]);
  });

  it("discards unsaved changes after asking", async () => {
    const { saved } = setup({ confirmed_at: null });
    await open();
    click("Remove point 1");
    expect(points()).toEqual(["Second", "Third"]);
    click("Discard changes");
    fireEvent.click(await screen.findByRole("button", { name: "Discard" }));
    await waitFor(() => expect(points()).toEqual(["First", "Second", "Third"]));
    expect(saved).toHaveLength(0);
  });

  it("moves a point once it is dragged past the middle of another", async () => {
    setup({ confirmed_at: null });
    await open();
    const rows = screen.getAllByRole("listitem");
    rows[1].getBoundingClientRect = () => ({ top: 100, height: 40 }) as DOMRect;
    fireEvent.dragStart(rows[0].querySelector(".scope-grip")!, { dataTransfer: { setData: () => {}, setDragImage: () => {} } });
    // jsdom's drag events have no pointer position, so it is set by hand.
    const over = (y: number) => {
      const e = createEvent.dragOver(rows[1]);
      Object.defineProperty(e, "clientY", { value: y });
      fireEvent(rows[1], e);
    };
    over(110);
    expect(points()).toEqual(["First", "Second", "Third"]);
    over(130);
    expect(points()).toEqual(["Second", "First", "Third"]);
  });
});
