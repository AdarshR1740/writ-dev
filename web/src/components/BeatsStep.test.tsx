// @vitest-environment jsdom
import { act, cleanup, createEvent, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "../test/render";
import { fakeDb, type Answer } from "../test/fakeDb";
import type { Piece } from "../lib/types";

const ctx = vi.hoisted(() => ({
  lock: { other: null as null | { label: string; kind: "person"; since: string }, problem: null, takeOver: async () => {}, ensure: async () => true },
  call: vi.fn(),
}));
vi.mock("../lib/locks", () => ({ useEditLock: () => ctx.lock, withShortLock: async (_p: string, _s: string, fn: () => Promise<unknown>) => await fn() }));
vi.mock("./LockBanner", () => ({ LockBanner: ({ holder }: { holder: { label: string } }) => <div role="status">{holder.label} is editing the outline</div> }));
vi.mock("../lib/supabase", async (orig) => ({ ...(await orig<typeof import("../lib/supabase")>()), callFunction: ctx.call }));

import { StoppedError } from "../lib/supabase";
import { OutlineStep } from "./OutlineStep";

const beat = (name: string, note = "") => ({ type: "beat", name, note });
const piece = (over: Partial<Piece> = {}) => ({
  id: "p1", company_id: "c1", title: "Weekly planning", stage: "outline", outline_confirmed_at: null, analysis: null,
  recipe: { base: "short_form", outline: { mode: "beats", template: ["Hook", "Close"] }, sections: { research: false, brief: false } }, ...over,
}) as unknown as Piece;

/** The saved beats live here: save_outline changes them, as the database does. */
function setup(beats: object[], opts: { rpc?: (n: string) => Answer | undefined } = {}) {
  const server = { beats };
  const db = fakeDb((q) => (q.table === "piece_sections" ? { data: [{ id: "s1", structure: server.beats }] } : { data: [] }), (n) => opts.rpc?.(n));
  return { db, server, saves: () => db.rpcs.filter((r) => r.name === "save_outline").map((r) => (r.args as { sections: { structure: object[] }[] }).sections) };
}
const show = async (p = piece(), props: Partial<{ onAdvanced: () => void; onChanged: () => void }> = {}) => {
  render(<OutlineStep piece={p} onAdvanced={props.onAdvanced ?? (() => {})} onChanged={props.onChanged ?? (() => {})} />);
  await screen.findByRole("region", { name: "Beats" });
};
const names = () => screen.queryAllByLabelText(/^Beat \d name$/).map((e) => (e as HTMLInputElement).value);
const line = (n: number) => screen.getByLabelText(`Beat ${n} line`) as HTMLTextAreaElement;
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
/** Lets the save that runs by itself happen. */
async function afterPause(ms = 1300) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

beforeEach(() => { ctx.lock.other = null; ctx.lock.ensure = async () => true; ctx.call.mockReset(); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("BeatsStep", () => {
  it("shows each beat with its name and line, and nothing of the section outline", async () => {
    setup([beat("Hook", "The audit"), beat("Close")]);
    await show();
    expect(names()).toEqual(["Hook", "Close"]);
    expect(line(1).value).toBe("The audit");
    for (const gone of ["Add section", "Clear outline", "Plan section contents"]) expect(screen.queryByRole("button", { name: gone })).toBeNull();
    fireEvent.click(button("Add beat"));
    expect(names()).toEqual(["Hook", "Close", ""]);
  });

  it("saves by itself 1.2 seconds after typing stops, keeping a beat with no line and dropping an empty row", async () => {
    const { saves } = setup([beat("Hook"), beat("Close")]);
    await show();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.click(button("Add beat"));
    type(line(1), "The audit");
    await afterPause(1100);
    expect(saves()).toHaveLength(0);
    await afterPause(200);
    expect(saves()).toEqual([[{ id: "s1", heading: "Weekly planning", structure: [beat("Hook", "The audit"), beat("Close")] }]]);
  });

  it("does not save over beats someone else saved meanwhile, until the writer chooses", async () => {
    const { server, saves } = setup([beat("Hook", "Mine")]);
    await show();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    server.beats = [beat("Hook", "Theirs")];
    type(line(1), "Changed");
    await afterPause();
    vi.useRealTimers();
    expect(await screen.findByText("The outline changed while you were editing.")).toBeTruthy();
    expect(saves()).toHaveLength(0);
    expect(button("Confirm beats").disabled).toBe(true);
    fireEvent.click(button("Keep my version"));
    await waitFor(() => expect(saves()).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText("The outline changed while you were editing.")).toBeNull());
  });

  it("keeps the edits and says so when a save fails", async () => {
    setup([beat("Hook")], { rpc: (n) => (n === "save_outline" ? { error: { message: "db down" } } : undefined) });
    await show();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    type(line(1), "The audit");
    await afterPause();
    vi.useRealTimers();
    expect(await screen.findByText("Couldn't save. Your edits are kept here; change something to try again.")).toBeTruthy();
    expect(line(1).value).toBe("The audit");
  });

  it("is read-only while someone else holds the outline", async () => {
    ctx.lock.other = { label: "Sam", kind: "person", since: "2026-03-01T00:00:00Z" };
    setup([beat("Hook", "The audit")]);
    await show();
    expect(screen.getByText("Sam is editing the outline")).toBeTruthy();
    expect(line(1).disabled).toBe(true);
    expect(button("Confirm beats").disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Suggest beats" })).toBeNull();
  });

  it("stops at 8 beats and at the length of a name and a line", async () => {
    setup(Array.from({ length: 7 }, (_, i) => beat(`B${i}`, "x")));
    await show();
    fireEvent.click(button("Add beat"));
    expect(names()).toHaveLength(8);
    expect(button("Add beat").disabled).toBe(true);
    expect(screen.getByText("A post can have at most 8 beats.")).toBeTruthy();
    expect((screen.getByLabelText("Beat 1 name") as HTMLInputElement).maxLength).toBe(60);
    expect(line(1).maxLength).toBe(300);
  });

  it("can be confirmed once a beat has a line and every filled beat has a name", async () => {
    setup([beat("Hook"), beat("")]);
    await show();
    expect(button("Confirm beats").disabled).toBe(true);
    expect(screen.getByText("Fill in at least one beat first.")).toBeTruthy();
    fireEvent.click(button("Add beat"));
    type(line(2), "A line");
    expect(screen.getAllByText("Give this beat a name.").length).toBeGreaterThan(0);
    expect(button("Confirm beats").disabled).toBe(true);
    type(screen.getByLabelText("Beat 2 name"), "Proof");
    expect(button("Confirm beats").disabled).toBe(false);
  });

  it("saves, confirms and moves on", async () => {
    const { db } = setup([beat("Hook")]);
    const onAdvanced = vi.fn();
    await show(piece(), { onAdvanced });
    type(line(1), "The audit");
    fireEvent.click(button("Confirm beats"));
    await waitFor(() => expect(onAdvanced).toHaveBeenCalledTimes(1));
    expect(db.rpcs.map((r) => r.name)).toEqual(["save_outline", "confirm_outline"]);
  });

  it("confirming while the automatic save is under way saves once and reports no conflict", async () => {
    const { db, server } = setup([beat("Hook")], { rpc: (n) => { if (n === "save_outline") server.beats = [beat("Hook", "The audit")]; return undefined; } });
    let release = () => {};
    const onAdvanced = vi.fn();
    await show(piece(), { onAdvanced });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    type(line(1), "The audit");
    ctx.lock.ensure = () => new Promise((ok) => { release = () => ok(true); });
    await afterPause();
    vi.useRealTimers();
    fireEvent.click(button("Confirm beats"));
    expect(line(1).disabled).toBe(true);
    ctx.lock.ensure = async () => true;
    release();
    await waitFor(() => expect(onAdvanced).toHaveBeenCalledTimes(1));
    expect(db.rpcs.map((r) => r.name)).toEqual(["save_outline", "confirm_outline"]);
    expect(screen.queryByText("The outline changed while you were editing.")).toBeNull();
  });

  it("clears an old save error once a save works", async () => {
    let fail = true;
    setup([beat("Hook")], { rpc: (n) => (n === "save_outline" && fail ? { error: { message: "db down" } } : undefined) });
    await show();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    type(line(1), "One");
    await afterPause();
    expect(screen.getByText(/db down/)).toBeTruthy();
    fail = false;
    type(line(1), "Two");
    await afterPause();
    vi.useRealTimers();
    await waitFor(() => expect(screen.queryByText(/db down/)).toBeNull());
  });

  it("stays with its beats and shows the error when confirming fails", async () => {
    setup([beat("Hook", "The audit")], { rpc: (n) => (n === "confirm_outline" ? { error: { message: "not_ready" } } : undefined) });
    const onAdvanced = vi.fn();
    await show(piece(), { onAdvanced });
    fireEvent.click(button("Confirm beats"));
    expect(await screen.findByText(/not_ready/)).toBeTruthy();
    expect(line(1).value).toBe("The audit");
    expect(onAdvanced).not.toHaveBeenCalled();
  });

  it("reorders by dragging", async () => {
    setup([beat("Hook", "a"), beat("Proof", "b")]);
    await show();
    const rows = screen.getAllByRole("listitem");
    rows[1].getBoundingClientRect = () => ({ top: 100, height: 40 }) as DOMRect;
    const grip = rows[0].querySelector(".scope-grip")!;
    fireEvent.dragStart(grip, { dataTransfer: { setData: () => {}, setDragImage: () => {} } });
    const over = createEvent.dragOver(rows[1]);
    Object.defineProperty(over, "clientY", { value: 130 });
    fireEvent(rows[1], over);
    expect(names()).toEqual(["Proof", "Hook"]);
  });

  it("with no beats, says what to do next", async () => {
    setup([]);
    await show();
    expect(screen.getByText("No beats yet. Add one, or let AI suggest them.")).toBeTruthy();
    expect(button("Add beat").disabled).toBe(false);
    expect(button("Suggest beats").disabled).toBe(false);
  });

  it("once confirmed, is plain text and can be reopened while writing", async () => {
    const { db } = setup([beat("Hook", "The audit")]);
    const onChanged = vi.fn();
    await show(piece({ outline_confirmed_at: "2026-03-02T00:00:00Z", stage: "writing" }), { onChanged });
    expect(names()).toEqual([]);
    expect(screen.getByText("Hook").parentElement!.textContent).toBe("Hook: The audit");
    fireEvent.click(button("Reopen outline"));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(db.rpcs.map((r) => r.name)).toEqual(["reopen_outline"]);
  });

  describe("Suggest beats", () => {
    it("saves the last edits first, replaces the list, and can be undone", async () => {
      const { saves } = setup([beat("Hook")]);
      ctx.call.mockResolvedValue({ beats: [beat("Turn", "New"), beat("Close", "Ask")] });
      await show();
      type(line(1), "Mine");
      fireEvent.click(button("Suggest beats"));
      expect(await screen.findByText("The beats are updated.")).toBeTruthy();
      expect(saves()).toHaveLength(1);
      expect(ctx.call.mock.calls[0].slice(0, 2)).toEqual(["ai", { task: "beats_suggest", piece_id: "p1" }]);
      expect(names()).toEqual(["Turn", "Close"]);
      fireEvent.click(button("Undo"));
      expect(names()).toEqual(["Hook"]);
      expect(line(1).value).toBe("Mine");
    });

    it("cannot be edited while it runs, and Stop changes nothing", async () => {
      setup([beat("Hook", "Mine")]);
      ctx.call.mockImplementation((_n, _b, o: { signal: AbortSignal }) => new Promise((_, no) => o.signal.addEventListener("abort", () => no(new StoppedError()))));
      await show();
      fireEvent.click(button("Suggest beats"));
      expect(await screen.findByText("Suggesting beats…")).toBeTruthy();
      expect(line(1).disabled).toBe(true);
      expect(button("Confirm beats").disabled).toBe(true);
      await waitFor(() => expect(ctx.call).toHaveBeenCalled());
      fireEvent.click(button("Stop"));
      expect(await screen.findByText("Stopped. Your beats have not changed.")).toBeTruthy();
      expect(line(1).value).toBe("Mine");
    });

    it.each([
      ["fails", () => ctx.call.mockRejectedValue(new Error("timeout")), /^Couldn't suggest beats\. Your beats have not changed\. Try again, or fill them in yourself\./],
      ["returns nothing", () => ctx.call.mockResolvedValue({ beats: [] }), /^Couldn't suggest beats\. Your beats have not changed\. Try again, or fill them in yourself\./],
      ["has no budget", () => ctx.call.mockRejectedValue(new Error("This month's AI budget of $5 is used up.")), /^This month's AI budget of \$5 is used up\./],
    ])("keeps the beats and says so when it %s", async (_what, arrange, message) => {
      setup([beat("Hook", "Mine")]);
      arrange();
      await show();
      fireEvent.click(button("Suggest beats"));
      expect(await screen.findByText(message)).toBeTruthy();
      expect(names()).toEqual(["Hook"]);
      expect(line(1).disabled).toBe(false);
    });
  });
});
