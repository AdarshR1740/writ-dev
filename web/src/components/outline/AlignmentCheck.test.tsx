// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "../../test/render";
import { fakeDb } from "../../test/fakeDb";
import type { Alignment, Piece } from "../../lib/types";

const ctx = vi.hoisted(() => ({ ai: null as null | ((signal?: AbortSignal) => Promise<unknown>), asked: [] as unknown[] }));
vi.mock("../../lib/supabase", async () => ({
  ...(await vi.importActual<typeof import("../../lib/supabase")>("../../lib/supabase")),
  callFunction: vi.fn(async (_n: string, body: unknown, o?: { signal?: AbortSignal }) => { ctx.asked.push(body); return await ctx.ai!(o?.signal); }),
}));

import { StoppedError, supabase } from "../../lib/supabase";
import { AlignmentCheck, checkedAgainst, useAlignmentCheck } from "./AlignmentCheck";

const NOW = { outline: "o1", scope: "s1" };
const result = (over: Partial<Alignment> = {}): Alignment => ({
  checked_at: "2026-12-24T10:00:00.000Z", verdict: "mostly",
  core_question: { status: "answered", text: "\"Why plans fail\" and \"What to do\" answer it together." },
  problems: [{ section_id: "s2", title: "\"What to do\" misses its point", text: "It does not explain the stall." }],
  skipped: [], basis: NOW, ...over,
});
const problem = (section_id: string) => ({ section_id, title: `About ${section_id}`, text: "It does." });

const onGo = vi.fn();
function Page({ stored, saved = 1, confirmed = false, blocked = null, ready = async () => {} }: {
  stored: Alignment | null; saved?: number; confirmed?: boolean; blocked?: string | null; ready?: () => Promise<void>;
}) {
  const check = useAlignmentCheck({ id: "p1", outline_alignment: stored } as Piece, saved, () => {});
  return <AlignmentCheck check={check} confirmed={confirmed} blocked={blocked} numberOf={(id) => ({ s1: 1, s2: 2 })[id]} onRun={() => void check.run(ready)} onGo={onGo} />;
}
let basis = NOW;
let db: ReturnType<typeof fakeDb>;
const show = async (props: Parameters<typeof Page>[0]) => { const r = render(<Page {...props} />); await act(async () => {}); return r; };
const text = () => screen.queryByRole("region", { name: "Alignment check" })?.textContent;
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => { basis = NOW; ctx.asked = []; ctx.ai = null; onGo.mockClear(); db = fakeDb(() => undefined, (n) => (n === "outline_basis" ? { data: basis } : undefined)); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("before the first check", () => {
  it("asks the question, and runs only when the writer presses the button", async () => {
    ctx.ai = async () => ({ alignment: result() });
    await show({ stored: null });
    expect(screen.getByText("Does the outline match your idea and answer the core question?")).toBeTruthy();
    expect(ctx.asked).toEqual([]);
    expect(db.rpcs).toEqual([]);
    click("Check alignment");
    expect(await screen.findByText("Mostly matches your idea. 1 thing to look at.")).toBeTruthy();
    expect(ctx.asked).toEqual([{ task: "alignment_check", piece_id: "p1" }]);
  });

  it("cannot run while it is blocked, and says why", async () => {
    await show({ stored: null, blocked: "Wait for the save to finish." });
    const run = screen.getByRole<HTMLButtonElement>("button", { name: "Check alignment" });
    expect([run.disabled, run.title]).toEqual([true, "Wait for the save to finish."]);
  });

  it("shows nothing for a confirmed outline", async () => {
    await show({ stored: null, confirmed: true });
    expect(text()).toBeUndefined();
  });
});

describe("the result", () => {
  it.each([
    ["Matches your idea.", result({ verdict: "matches", problems: [] })],
    ["Mostly matches your idea. 1 thing to look at.", result({ problems: [problem("s1")] })],
    ["Mostly matches your idea. 2 things to look at.", result({ core_question: { status: "partly", text: "Half of it." }, problems: [problem("s1")] })],
    ["Pulls away from your idea. 3 things to look at.", result({ verdict: "pulls_away", core_question: { status: "not_answered", text: "No." }, problems: [problem("s1"), problem("s2")] })],
  ])("is headed %s", async (heading, stored) => {
    await show({ stored });
    expect(screen.getByRole("status").textContent).toBe(heading);
  });

  it.each([["answered", "Answers the core question."], ["partly", "Partly answers the core question."], ["not_answered", "Does not answer the core question."]] as const)(
    "starts with the core question: %s", async (status, words) => {
      await show({ stored: result({ core_question: { status, text: "The reason." } }) });
      expect(screen.getAllByRole("listitem")[0].textContent).toContain(`${words} The reason.`);
    });

  it("has no line for the core question when the piece has none", async () => {
    await show({ stored: result({ core_question: null, skipped: ["core_question"] }) });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByText(/the core question\./)).toBeNull();
  });

  it("goes to a problem's section by the number it has now, and has no button when the section is gone", async () => {
    await show({ stored: result({ problems: [problem("s2"), problem("gone")] }) });
    expect(screen.getAllByRole("button", { name: /Go to section/ }).map((b) => b.textContent)).toEqual(["Go to section 2"]);
    click("Go to section 2");
    expect(onGo).toHaveBeenCalledWith("s2");
    expect(screen.getByText("About gone.")).toBeTruthy();
  });

  it("says what it was checked against, and what was skipped", () => {
    expect(checkedAgainst([])).toBe("Checked against the idea, core question and points.");
    expect(checkedAgainst(["goal"])).toBe("Checked against the idea, core question and points. This piece has no goal, so that was skipped.");
    expect(checkedAgainst(["goal", "core_question", "points"])).toBe("Checked against the idea. This piece has no goal, no core question and no scope points, so those were skipped.");
  });

  it("can be read on a confirmed outline, with no button to run it", async () => {
    await show({ stored: result(), confirmed: true });
    expect(screen.getByText("It does not explain the stall.", { exact: false })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Check/ })).toBeNull();
  });

  it("can be closed and opened", async () => {
    await show({ stored: result() });
    click("Details of the check");
    expect(screen.queryByRole("list")).toBeNull();
    click("Details of the check");
    expect(screen.getByRole("list")).toBeTruthy();
  });
});

describe("a result that is out of date", () => {
  it.each([
    ["The outline", { outline: "o2", scope: "s1" }], ["The scope or brief", { outline: "o1", scope: "s2" }], ["The outline", { outline: "o2", scope: "s2" }],
  ])("%s changed", async (what, now) => {
    basis = now;
    await show({ stored: result() });
    expect(screen.getByRole("status").textContent).toBe(`Out of date. ${what} changed after this check.`);
    expect(screen.getByRole("button", { name: "Check again" })).toBeTruthy();
    // Closed, but it can still be read.
    expect(screen.queryByRole("list")).toBeNull();
    click("Details of the check");
    expect(screen.getByRole("list")).toBeTruthy();
  });

  it("is never shown as current before that is known, and says so when it cannot be known", async () => {
    let answer = (_v: { data: unknown }) => {};
    vi.spyOn(supabase, "rpc").mockImplementation((() => new Promise((ok) => { answer = ok; })) as never);
    await show({ stored: result() });
    expect(screen.getByRole("status").textContent).toBe("Loading the last check…");
    expect(screen.queryByRole("list")).toBeNull();
    await act(async () => { answer({ data: null }); });
    expect(screen.getByRole("status").textContent).toBe("Mostly matches your idea. 1 thing to look at.");
    expect(screen.getByText("Writ could not find out whether anything changed after this check.")).toBeTruthy();
  });

  it("is noticed after a save", async () => {
    const page = await show({ stored: result() });
    basis = { outline: "o2", scope: "s1" };
    page.rerender(<Page stored={result()} saved={2} />);
    expect(await screen.findByText(/^Out of date/)).toBeTruthy();
  });

  it("is out of date at once when the outline changed during the check", async () => {
    ctx.ai = async () => { basis = { outline: "o2", scope: "s1" }; return { alignment: result() }; };
    await show({ stored: null });
    click("Check alignment");
    expect(await screen.findByText("Out of date. The outline changed after this check.")).toBeTruthy();
  });
});

describe("while it runs", () => {
  it("says so, and Stop ends the wait and keeps the last result", async () => {
    ctx.ai = (signal) => new Promise((_ok, no) => signal!.addEventListener("abort", () => no(new StoppedError())));
    await show({ stored: result() });
    click("Check again");
    expect(await screen.findByText("Checking the outline against your idea…")).toBeTruthy();
    await waitFor(() => expect(ctx.asked).toHaveLength(1));
    click("Stop");
    expect(await screen.findByText("Stopped. If the check had already finished, its result shows after a reload.")).toBeTruthy();
    expect(screen.getByText("Mostly matches your idea. 1 thing to look at.")).toBeTruthy();
  });

  it("shows why it failed, and keeps the last result", async () => {
    ctx.ai = async () => { throw new Error("The provider did not answer."); };
    await show({ stored: result() });
    click("Check again");
    expect((await screen.findByRole("alert")).textContent).toBe("The provider did not answer.");
    expect(screen.getByRole("list")).toBeTruthy();
  });

  it("asks nothing of the AI when the lock is not free", async () => {
    await show({ stored: null, ready: async () => { throw new Error("Someone else is editing the outline."); } });
    click("Check alignment");
    expect((await screen.findByRole("alert")).textContent).toBe("Someone else is editing the outline.");
    expect(ctx.asked).toEqual([]);
  });
});
