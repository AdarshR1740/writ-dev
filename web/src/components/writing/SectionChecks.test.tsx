// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LONG_FORM, type Recipe } from "../../lib/recipes";
import { fakeDb } from "../../test/fakeDb";
import { type FactFlag, type ProseFlag, type Section } from "../../lib/types";

/** Each AI call waits here until the test answers it, or stops. */
const ai = vi.hoisted(() => ({ calls: [] as { task: string; answer: (result?: unknown) => void; fail: (e: Error) => void }[] }));
vi.mock("../../lib/supabase", async (orig) => {
  const real = await orig<typeof import("../../lib/supabase")>();
  return {
    ...real,
    callFunction: (_name: string, body: { task: string }, opts: { signal: AbortSignal }) => new Promise((answer, fail) => {
      ai.calls.push({ task: body.task, answer: (r = {}) => answer(r), fail });
      opts.signal.addEventListener("abort", () => fail(new real.StoppedError()));
    }),
  };
});

import { checksNow } from "../../lib/checkFlags";
import { CallError } from "../../lib/supabase";
import { SectionChecks } from "./SectionChecks";
import { useChecks } from "./useChecks";
import { useIgnores } from "./useIgnores";

const FACT: FactFlag = { sentence: "Costs fell.", kind: "mismatch", issue: "They rose.", item_id: "r1" };
const PROSE: ProseFlag[] = [
  { kind: "fragment", original: "Adoption: early.", issue: "Not a full sentence.", replacement: "Adoption costs $& less early on." },
  { kind: "unexplained", original: "Costs fell.", issue: "Why did they fall?", replacement: "" },
];
const TEXT = "Adoption: early. Costs fell.";
const ran = { checked_at: "2026-03-01T00:00:00Z", rev: 1 };
const section = (over: Partial<Section> = {}): Section => ({
  id: "s1", piece_id: "p1", position: 1, level: 2, depth: "standard", heading: "H", purpose: "", expectation_ids: ["e1"], status: "writing",
  brief: null, content: TEXT, ai_draft: null, written_by: null, contract_check: null, fact_check: null, grammar_check: null, prose_check: null,
  content_rev: 1, structure: null, points: null, updated_at: "2026-03-01T00:00:00Z", ...over,
});
const recipe = (over: Partial<Recipe["checks"]> = {}): Recipe => ({ ...LONG_FORM, checks: { ...LONG_FORM.checks, grammar: true, fact: true, prose: true, contract: true, ...over } });
const only = (check: keyof Recipe["checks"]) => recipe({ grammar: false, fact: false, prose: false, contract: false, [check]: true });

const save = vi.fn(async () => {});
const onSource = vi.fn();
const showFlag = vi.fn();
/** Changes the section as the server would. The page loads it again after each check. */
let server: Section;
let loads = true;
let hasLock = true;
let canReplace = true;
/** The database: it holds `server`, and refuses a write with this error. */
let refusal: string | null = null;
const database = () => fakeDb((q) => {
  const change = q.calls.find((c) => c.name === "update")?.args[0] as Partial<Section> | undefined;
  if (!change) return { data: server };
  if (refusal) return { error: { message: refusal } };
  const ranAt = q.calls.find((c) => c.name === "eq" && c.args[0] !== "id")!.args;
  const [check] = Object.keys(change) as "fact_check"[];
  if (ranAt[0] !== `${check}->>checked_at` || server[check]?.checked_at !== ranAt[1]) return { data: [] };
  server = { ...server, ...change };
  return { data: [{ id: "s1" }] };
});
function Host({ rec, lockedOut = false }: { rec: Recipe; lockedOut?: boolean }) {
  const [s, setS] = useState(server);
  const [text, setText] = useState(s.content);
  const [open, setOpen] = useState(true);
  // The editor has its own tests (flagMarks.test.ts). This one knows plain text only.
  let inEditor = text;
  const editor = {
    markdown: () => inEditor, selection: () => "", part: () => null, showFlag,
    replace: (passage: string, by: string) => { if (!canReplace || !text.includes(passage)) return false; inEditor = text.replace(passage, () => by); setText(inEditor); return true; },
  };
  const onChanged = async () => { if (loads) setS(server); return loads; };
  const checks = useChecks({ sectionId: s.id, written: false, save, onChanged });
  const ignores = useIgnores({ section: s, lock: { other: null, problem: null, takeOver: async () => {}, ensure: async () => hasLock }, inTurn: (run) => run(), onChanged });
  return (
    <>
      <textarea aria-label="text" value={text} onChange={(e) => setText(e.target.value)} />
      <SectionChecks text={text} editor={{ current: editor }} now={checksNow(ignores.section, text, rec, checks.fixes)} checks={checks} ignores={ignores}
        lockedOut={lockedOut} open={open} onOpen={setOpen} number={(id) => (id ? 1 : 0)} onSource={onSource} />
    </>
  );
}
function show(over: Partial<Section> = {}, rec = recipe(), lockedOut = false) {
  server = section(over);
  return render(<Host rec={rec} lockedOut={lockedOut} />);
}
const box = () => screen.getByLabelText("text") as HTMLTextAreaElement;
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const labels = () => [...document.querySelectorAll(".check-label-button")].map((b) => b.textContent);
const openLabel = () => document.querySelector('.check-label-button[aria-expanded="true"]')?.textContent;
/** The call that is waiting ends well, and the section then has this result. */
const answer = async (over: Partial<Section>, result?: unknown) => {
  await waitFor(() => expect(ai.calls.length).toBeGreaterThan(0));
  await act(async () => { server = { ...server, ...over }; ai.calls.shift()!.answer(result); });
};
const refuse = async (e: Error) => {
  await waitFor(() => expect(ai.calls.length).toBeGreaterThan(0));
  await act(async () => { ai.calls.shift()!.fail(e); });
};
const met = { ...ran, results: [{ expectation_id: "e1", text: "Explain", status: "met" as const, evidence: "", gap: "" }] };

beforeEach(() => { ai.calls = []; loads = true; hasLock = true; canReplace = true; refusal = null; database(); save.mockReset(); save.mockImplementation(async () => {}); onSource.mockReset(); showFlag.mockReset(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("the card", () => {
  it("shows the checks that the format has on, and nothing with none", () => {
    show({}, recipe({ prose: false }));
    expect(labels()).toEqual(["Grammar · not run", "Facts · not run", "Scope · not run"]);
    expect(screen.getByText("Advice only")).toBeTruthy();
    cleanup();
    show({}, recipe({ grammar: false, fact: false, prose: false, contract: false }));
    expect(screen.queryByRole("region", { name: "Checks" })).toBeNull();
  });

  it("folds, and is open at first", () => {
    show();
    const body = document.querySelector<HTMLElement>(".checks-body")!;
    expect(body.hidden).toBe(false);
    fireEvent.click(button("Checks"));
    expect(body.hidden).toBe(true);
  });

  it("opens the first check with something to look at, and one at a time", () => {
    show({ grammar_check: { ...ran, found: 0 }, fact_check: { ...ran, flags: [FACT] }, prose_check: { ...ran, flags: PROSE } });
    expect(labels()).toEqual(["✓ Grammar", "! Facts · 1", "! Reads well · 2", "Scope · not run"]);
    expect(openLabel()).toBe("! Facts · 1");
    expect(screen.getByText(/They rose/)).toBeTruthy();
    fireEvent.click(button("! Reads well · 2"));
    expect(screen.queryByText(/They rose/)).toBeNull();
    fireEvent.click(button("! Reads well · 2"));
    expect(openLabel()).toBeUndefined();
    cleanup();
    show();
    expect(openLabel()).toBeUndefined();
  });

  it("never shows a tick when the text changed after the check", () => {
    show({ fact_check: { ...ran, flags: [] } }, only("fact"));
    expect(labels()).toEqual(["✓ Facts"]);
    fireEvent.click(button("✓ Facts"));
    expect(screen.getByText("Every claim matches.")).toBeTruthy();
    fireEvent.change(box(), { target: { value: "Other" } });
    expect(labels()).toEqual(["Facts · out of date"]);
    expect(screen.getByText("Edited since the last check. Check again.")).toBeTruthy();
  });

  it.each<[keyof Recipe["checks"], Partial<Section>, string]>([
    ["grammar", { grammar_check: { ...ran, found: 0 } }, "No corrections."],
    ["prose", { prose_check: { ...ran, flags: [] } }, "Nothing to look at."],
    ["contract", { contract_check: met }, "Every point is covered."],
  ])("says when %s found nothing", (check, over, words) => {
    show(over, only(check));
    fireEvent.click(document.querySelector(".check-label-button")!);
    expect(screen.getByText(words)).toBeTruthy();
  });

  it("asks to run grammar again when its suggestions are gone, whether or not the text changed", () => {
    show({ grammar_check: { ...ran, found: 3 } }, only("grammar"));
    fireEvent.click(button("Grammar · run again"));
    expect(screen.getByText("The 3 suggestions are not kept after you leave the section. Run it again to see them.")).toBeTruthy();
    fireEvent.change(box(), { target: { value: "Other" } });
    expect(labels()).toEqual(["Grammar · run again"]);
  });

  it("does not run the scope check of a section that covers no points", () => {
    show({ expectation_ids: [] }, only("contract"));
    fireEvent.click(button("Scope · no points"));
    expect(button("Run").disabled).toBe(true);
  });
});

describe("Run all", () => {
  const current = { fact_check: { ...ran, flags: [FACT] } };

  it("runs what is not run, out of date or lost, one after another, and leaves out what is current", async () => {
    show({ ...current, grammar_check: { ...ran, found: 2 }, prose_check: { ...ran, rev: 0, flags: [] } });
    fireEvent.click(button("Run all"));
    expect(await screen.findByText("Running 1 of 3…")).toBeTruthy();
    expect(labels()[0]).toBe("Grammar · running…");
    await answer({ grammar_check: { ...ran, found: 1 } }, { suggestions: [{ original: "early", replacement: "late", reason: "word" }] });
    expect(labels()[0]).toBe("! Grammar · 1");
    expect(screen.getByText("Running 2 of 3…")).toBeTruthy();
    await answer({ prose_check: { ...ran, flags: [] } });
    await answer({ contract_check: met });
    expect(labels()).toEqual(["! Grammar · 1", "! Facts · 1", "✓ Reads well", "✓ Scope"]);
    expect(button("Run all").title).toBe("All checks are up to date");
    expect(button("Run all").disabled).toBe(true);
    expect(save).toHaveBeenCalledTimes(3);
  });

  it("leaves out Scope when the section covers no points", async () => {
    show({ expectation_ids: [] }, recipe({ grammar: false, prose: false }));
    fireEvent.click(button("Run all"));
    expect(await screen.findByText("Running 1 of 1…")).toBeTruthy();
    expect(ai.calls.map((c) => c.task)).toEqual(["fact_check"]);
  });

  it("says why it is off, and does not show for one check", () => {
    show({ content: "" });
    expect(button("Run all").title).toBe("Write something first");
    cleanup();
    show({}, recipe(), true);
    expect(button("Run all").title).toBe("Someone else is editing this section");
    expect(button("Run all").disabled).toBe(true);
    cleanup();
    show({}, only("fact"));
    expect(screen.queryByRole("button", { name: "Run all" })).toBeNull();
  });

  it("ends with the error when the text can't be saved", async () => {
    save.mockRejectedValue(new Error("network down"));
    show();
    fireEvent.click(button("Run all"));
    expect(await screen.findByText(/network down/)).toBeTruthy();
    expect(ai.calls).toHaveLength(0);
    expect(button("Run all").disabled).toBe(false);
  });

  it("lets the writer type while it runs: the result is then out of date", async () => {
    show({}, only("fact"));
    fireEvent.click(button("Facts · not run"));
    fireEvent.click(button("Run"));
    await waitFor(() => expect(ai.calls).toHaveLength(1));
    fireEvent.change(box(), { target: { value: `${TEXT} More.` } });
    await answer({ fact_check: { ...ran, flags: [] } });
    expect(labels()).toEqual(["Facts · out of date"]);
  });

  it("goes on after one check fails, and tries only that one again", async () => {
    show({ ...current }, recipe({ contract: false }));
    fireEvent.click(button("Run all"));
    await refuse(new CallError("The AI gave no answer."));
    await answer({ prose_check: { ...ran, flags: [] } });
    expect(labels()).toEqual(["Grammar · failed", "! Facts · 1", "✓ Reads well"]);
    fireEvent.click(button("Grammar · failed"));
    expect(screen.getByRole("alert").textContent).toBe("The AI gave no answer.");
    fireEvent.click(button("Try again"));
    await answer({ grammar_check: { ...ran, found: 0 } }, { suggestions: [] });
    expect(labels()[0]).toBe("✓ Grammar");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    new CallError("This month's AI budget of $5.00 is used up ($5.01 spent). An editor can raise it."),
    new CallError("Sam took over this section.", "edit_locked"),
  ])("ends the run, with the error once: $message", async (error) => {
    show();
    fireEvent.click(button("Run all"));
    await refuse(error);
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual([error.message]);
    expect(ai.calls).toHaveLength(0);
    expect(labels()[0]).toBe("Grammar · not run");
  });

  it("stops, and keeps the results that are in", async () => {
    show();
    fireEvent.click(button("Run all"));
    await answer({ grammar_check: { ...ran, found: 0 } }, { suggestions: [] });
    await waitFor(() => expect(ai.calls).toHaveLength(1));
    fireEvent.click(button("Stop"));
    expect(await screen.findByText(/^Stopped\. Finished checks are kept\./)).toBeTruthy();
    expect(labels().slice(0, 2)).toEqual(["✓ Grammar", "Facts · not run"]);
    expect(ai.calls).toHaveLength(1); // the one that was stopped; no more were started
  });

  it("says so, and ends, when a result can't be loaded", async () => {
    show();
    loads = false;
    fireEvent.click(button("Run all"));
    await answer({});
    expect(screen.getByRole("alert").textContent).toMatch(/could not be loaded/);
    expect(ai.calls).toHaveLength(0);
  });

  it("keeps the keyboard in the card: on Stop while it runs, then on what is there after it", async () => {
    show({}, recipe({ prose: false, contract: false }));
    button("Run all").focus();
    fireEvent.click(button("Run all"));
    await waitFor(() => expect(document.activeElement).toBe(button("Stop")));
    await answer({ grammar_check: { ...ran, found: 0 } }, { suggestions: [] });
    await answer({ fact_check: { ...ran, flags: [] } });
    expect(document.activeElement).toBe(button("Checks"));
    fireEvent.click(button("✓ Facts"));
    button("Run again").focus();
    fireEvent.click(button("Run again"));
    await waitFor(() => expect(ai.calls).toHaveLength(1));
    expect(document.activeElement).toBe(button("Running…"));
  });

  it("ends when the writer leaves the section", async () => {
    const { unmount } = show();
    fireEvent.click(button("Run all"));
    await waitFor(() => expect(ai.calls).toHaveLength(1));
    unmount();
    await act(async () => {});
    expect(ai.calls).toHaveLength(1);
    expect(save).toHaveBeenCalledTimes(1);
  });
});

describe("flags", () => {
  it("accepts a grammar suggestion, and goes on to the next one with the keyboard", async () => {
    show({}, only("grammar"));
    fireEvent.click(button("Grammar · not run"));
    fireEvent.click(button("Run"));
    await answer({ grammar_check: { ...ran, found: 2 } }, { suggestions: [{ original: "early", replacement: "$& late", reason: "word" }, { original: "fell", replacement: "rose", reason: "word" }] });
    const first = screen.getAllByRole("button", { name: "Accept" })[0];
    first.focus();
    fireEvent.click(first);
    expect(box().value).toBe("Adoption: $& late. Costs fell.");
    expect(labels()).toEqual(["! Grammar · 1 · out of date"]);
    expect(document.activeElement).toBe(button("Accept"));
  });

  it("opens a grammar suggestion again when its Accept is undone, closes it on Redo, and does neither for other edits", async () => {
    show({}, only("grammar"));
    fireEvent.click(button("Grammar · not run"));
    fireEvent.click(button("Run"));
    await answer({ grammar_check: { ...ran, found: 1 } }, { suggestions: [{ original: "fell", replacement: "fell sharply", reason: "word" }] });
    const type = (value: string) => fireEvent.change(box(), { target: { value } });
    fireEvent.click(button("Accept"));
    expect(box().value).toBe("Adoption: early. Costs fell sharply.");
    expect(labels()).toEqual(["Grammar · out of date"]);
    type("Adoption: early. Costs fell sharply. More.");
    expect(labels()).toEqual(["Grammar · out of date"]);
    type(TEXT); // Undo
    expect(labels()).toEqual(["! Grammar · 1"]);
    type("Adoption: early. Costs fell sharply."); // Redo
    expect(labels()).toEqual(["Grammar · out of date"]);
    type(TEXT);
    expect(labels()).toEqual(["! Grammar · 1"]);
    type(`${TEXT} More.`);
    expect(labels()).toEqual(["! Grammar · 1 · out of date"]);
  });

  it("shows quotes without Markdown signs, unless only the signs change", async () => {
    show({ content: "The **cost** fell.", fact_check: { ...ran, flags: [{ ...FACT, sentence: "The **cost** fell." }] },
      prose_check: { ...ran, flags: [{ ...PROSE[0], original: "The **cost** fell.", replacement: "The **cost** fell in “2026”." }] },
      contract_check: { ...ran, results: [{ ...met.results[0], evidence: "- The **cost** fell" }] } });
    const words = () => [...document.querySelectorAll(".check-words")].map((w) => w.textContent);
    expect(words()).toEqual(["The cost fell."]);
    fireEvent.click(button("! Reads well · 1"));
    expect(words()).toEqual(["The cost fell. → The cost fell in “2026”."]);
    fireEvent.click(button("✓ Scope"));
    expect(document.querySelector(".contract-results q")!.textContent).toBe("The cost fell");
    fireEvent.click(button("Grammar · not run"));
    fireEvent.click(button("Run"));
    await answer({ grammar_check: { ...ran, found: 1 } }, { suggestions: [{ original: "**cost** fell", replacement: "**cost fell**", reason: "bold" }] });
    expect(words()).toEqual(["**cost** fell → **cost fell**"]);
  });

  it("goes on to the flag in the place of the one that was settled", async () => {
    show({ content: "a b c" }, only("grammar"));
    fireEvent.click(button("Grammar · not run"));
    fireEvent.click(button("Run"));
    await answer({ grammar_check: { ...ran, found: 3 } }, { suggestions: ["a", "b", "c"].map((w) => ({ original: w, replacement: "x", reason: `about ${w}` })) });
    const ignore = () => { const b = document.activeElement as HTMLElement; fireEvent.click(b); };
    screen.getAllByRole("button", { name: "Ignore" })[1].focus();
    ignore();
    expect(document.activeElement!.closest("li")!.textContent).toContain("about c");
    screen.getAllByRole("button", { name: "Ignore" })[1].focus();
    ignore();
    expect(document.activeElement!.closest("li")!.textContent).toContain("about a");
  });

  it("keeps the flag and says so when the words can't be put in", () => {
    canReplace = false;
    show({ prose_check: { ...ran, flags: PROSE } }, only("prose"));
    fireEvent.click(button("Accept"));
    expect(screen.getByText(/^This change can't be made for you here/)).toBeTruthy();
    expect(labels()).toEqual(["! Reads well · 2"]);
  });

  it("shows the source of a fact flag", () => {
    show({ fact_check: { ...ran, flags: [FACT] } }, only("fact"));
    fireEvent.click(button("Source 1"));
    expect(onSource).toHaveBeenCalledWith("r1");
  });

  it("shows a passage in the text, but not one that is gone", () => {
    show({ fact_check: { ...ran, flags: [FACT, { ...FACT, sentence: "Never written." }] }, prose_check: { ...ran, flags: PROSE } });
    const buttons = () => screen.getAllByRole("button", { name: "Show in text" }) as HTMLButtonElement[];
    fireEvent.click(buttons()[0]);
    expect(showFlag).toHaveBeenLastCalledWith("fact 0");
    expect(buttons()[1].disabled).toBe(true);
    fireEvent.click(button("! Reads well · 2"));
    fireEvent.click(buttons()[1]);
    expect(showFlag).toHaveBeenLastCalledWith("prose 1");
  });

  it("puts a Reads well replacement in as written; a passage with none can only be ignored", () => {
    show({ prose_check: { ...ran, flags: PROSE } }, only("prose"));
    expect(screen.getAllByRole("button", { name: "Accept" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Ignore" })).toHaveLength(2);
    fireEvent.click(button("Accept"));
    expect(box().value).toBe("Adoption costs $& less early on. Costs fell.");
    expect(screen.queryByText("Not a full sentence.")).toBeNull();
    fireEvent.click(button("Ignore"));
    expect(labels()).toEqual(["Reads well · out of date"]);
  });

  describe("ignored", () => {
    const TWO = [FACT, { ...FACT, sentence: "Adoption: early.", issue: "It was late." }];
    const ignore = async (i = 0) => { await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: "Ignore" })[i]); }); };

    it("hides the flag, lowers the count and saves only that, so it is still hidden after a reload", async () => {
      show({ fact_check: { ...ran, flags: TWO } }, only("fact"));
      fireEvent.click(screen.getAllByRole("button", { name: "Ignore" })[1]);
      expect(labels()).toEqual(["! Facts · 1"]); // at once
      await act(async () => {});
      expect(server.fact_check).toEqual({ ...ran, flags: [FACT, { ...TWO[1], ignored: true }] });
      cleanup();
      render(<Host rec={only("fact")} />);
      expect(labels()).toEqual(["! Facts · 1"]);
      expect(screen.queryByText(/It was late/)).toBeNull();
    });

    it("shows how many are ignored, and brings them all back", async () => {
      show({ fact_check: { ...ran, flags: TWO } }, only("fact"));
      await ignore();
      await ignore();
      expect(labels()).toEqual(["✓ Facts"]);
      expect(screen.getByText(/^2 ignored/)).toBeTruthy();
      await act(async () => { fireEvent.click(button("Show again")); });
      expect(labels()).toEqual(["! Facts · 2"]);
      expect(server.fact_check!.flags).toEqual(TWO);
    });

    it("keeps what someone else ignored in the meantime", async () => {
      show({ fact_check: { ...ran, flags: TWO } }, only("fact"));
      server = { ...server, fact_check: { ...ran, flags: [TWO[0], { ...TWO[1], ignored: true }] } };
      await ignore();
      expect(server.fact_check!.flags.map((f) => f.ignored)).toEqual([true, true]);
      expect(labels()).toEqual(["✓ Facts"]);
    });

    it("brings the flag back, with the error, when it can't be saved", async () => {
      show({ prose_check: { ...ran, flags: PROSE } }, only("prose"));
      refusal = "network down";
      await ignore();
      expect(labels()).toEqual(["! Reads well · 2"]);
      expect(screen.getByRole("alert").textContent).toContain("network down");
      refusal = null;
      hasLock = false;
      await ignore();
      expect(screen.getByRole("alert").textContent).toContain("Someone else is editing this section");
      expect(server.prose_check!.flags).toEqual(PROSE);
    });

    it("overwrites nothing when the check ran again, and shows the new results", async () => {
      show({ fact_check: { ...ran, flags: TWO } }, only("fact"));
      const later = { checked_at: "later", rev: 1, flags: [{ ...FACT, issue: "A new issue." }] };
      server = { ...server, fact_check: later };
      await ignore();
      expect(server.fact_check).toEqual(later);
      expect(screen.getByText("This check ran again. Here are the new results.")).toBeTruthy();
      expect(screen.getByText(/A new issue/)).toBeTruthy();
      expect(labels()).toEqual(["! Facts · 1"]);
    });

    it("stays hidden when it is saved but the section can't be loaded again", async () => {
      show({ fact_check: { ...ran, flags: TWO } }, only("fact"));
      loads = false;
      await ignore();
      expect(labels()).toEqual(["! Facts · 1"]);
    });
  });

  it("keeps a fact flag whose sentence is gone, and says why", async () => {
    show({ fact_check: { ...ran, flags: [FACT] } }, only("fact"));
    expect(document.querySelector(".check-gone")).toBeNull();
    fireEvent.change(box(), { target: { value: "Costs rose." } });
    expect(screen.getByText("You changed this sentence. Run Facts again.")).toBeTruthy();
    expect(labels()).toEqual(["! Facts · 1 · out of date"]);
    expect(button("Ignore").disabled).toBe(false);
    cleanup();
    show({ fact_check: { ...ran, flags: [{ ...FACT, sentence: "Never written." }] } }, only("fact"));
    expect(screen.getByText("This sentence could not be found in the text.")).toBeTruthy();
  });

  it("has no buttons on scope results", () => {
    show({ contract_check: { ...ran, results: [{ expectation_id: "e1", text: "Explain", status: "partly", evidence: "", gap: "Say why." }] } }, only("contract"));
    expect(within(document.querySelector<HTMLElement>(".contract-results")!).queryAllByRole("button")).toHaveLength(0);
    expect(screen.getByText("Say why.")).toBeTruthy();
  });

  it("turns the buttons off while someone else is editing", () => {
    show({ prose_check: { ...ran, flags: PROSE } }, only("prose"), true);
    expect([...screen.getAllByRole("button", { name: /Accept|Ignore|Run again/ })].every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
  });
});
