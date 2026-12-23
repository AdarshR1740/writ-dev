// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Section } from "../lib/types";

const ai = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../lib/supabase", async (orig) => ({ ...(await orig<typeof import("../lib/supabase")>()), callFunction: ai.call }));

import { AiWritePanel, StartChoice } from "./SectionPrep";

const section = (id: string, position: number, over: Partial<Section> = {}): Section => ({
  id, piece_id: "p1", position, level: 2, depth: "standard", heading: `Part ${id}`, purpose: "", expectation_ids: [], status: "writing",
  brief: null, content: "", ai_draft: null, written_by: null, contract_check: null, fact_check: null, grammar_check: null, prose_check: null, content_rev: 1,
  structure: null, points: null, updated_at: "2026-03-01T00:00:00Z", ...over,
});
const drafted = () => ai.call.mock.calls.map(([, body]) => (body as { section_id: string }).section_id);

function show(sections: Section[]) {
  const on = { onRunningChange: vi.fn(), onProgress: vi.fn(), onFinished: vi.fn(), onBack: vi.fn() };
  const view = render(<AiWritePanel sections={sections} {...on} />);
  return { ...on, reload: (next: Section[]) => view.rerender(<AiWritePanel sections={next} {...on} />) };
}

beforeEach(() => { ai.call.mockReset().mockResolvedValue({}); });
afterEach(cleanup);

describe("a post planned in beats", () => {
  it("is offered as one text, with no talk of sections", () => {
    const { container } = render(<StartChoice post canUseAi onStart={() => {}} onAi={() => {}} onAll={() => {}} />);
    expect(screen.getByRole("heading", { name: "Your beats are ready" })).toBeTruthy();
    expect(container.textContent).not.toMatch(/section|talking point|prepared/i);
  });
  it("is written, and fails, with no talk of sections", async () => {
    let fail: (e: Error) => void = () => {};
    ai.call.mockImplementationOnce(() => new Promise((_ok, no) => { fail = no; }));
    const { container } = render(<AiWritePanel post sections={[section("a", 1)]} onRunningChange={() => {}} onProgress={() => {}} onFinished={() => {}} onBack={() => {}} />);
    expect(await screen.findByText("Writing the post")).toBeTruthy();
    expect(container.textContent).not.toMatch(/section|prepared/i);
    await act(async () => fail(new Error("Busy")));
    expect(screen.getByRole("alert").textContent).toBe("The post was not written: Busy");
  });
});

describe("AiWritePanel", () => {
  it("stays on screen until the finished text has been loaded", async () => {
    let loaded = () => {};
    const onRunningChange = vi.fn();
    render(<AiWritePanel sections={[section("a", 1)]} onRunningChange={onRunningChange} onProgress={() => {}} onFinished={() => new Promise<void>((ok) => { loaded = ok; })} onBack={() => {}} />);
    await waitFor(() => expect(drafted()).toEqual(["a"]));
    await act(async () => {});
    expect(screen.getByText(/^Writing section 1 of 1/)).toBeTruthy();
    expect(onRunningChange).toHaveBeenLastCalledWith(true);
    await act(async () => loaded());
    expect(onRunningChange).toHaveBeenLastCalledWith(false);
  });

  it("finishes when every section was drafted, even if the reload has not arrived yet", async () => {
    const { onFinished, onProgress } = show([section("a", 1), section("b", 2)]);
    await waitFor(() => expect(onFinished).toHaveBeenCalledTimes(1));
    expect(drafted()).toEqual(["a", "b"]);
    expect(onProgress).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Some sections weren't written")).toBeNull();
  });

  it("leaves a section that already has text alone", async () => {
    const { onFinished } = show([section("a", 1, { content: "Mine" }), section("b", 2)]);
    await waitFor(() => expect(onFinished).toHaveBeenCalled());
    expect(drafted()).toEqual(["b"]);
  });

  it("says how many sections were left out because they are not prepared", async () => {
    const { onFinished } = show([section("a", 1), section("b", 2, { status: "research" })]);
    expect(await screen.findByText("Some sections weren't written")).toBeTruthy();
    expect(screen.getByText(/^1 section couldn't be written, because it isn't prepared yet/)).toBeTruthy();
    expect(drafted()).toEqual(["a"]);
    expect(onFinished).not.toHaveBeenCalled();
  });

  it("does not draft a finished section again when the writer tries again after a failure", async () => {
    ai.call.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("Busy")).mockResolvedValue({});
    const { onFinished } = show([section("a", 1), section("b", 2)]);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(onFinished).toHaveBeenCalledTimes(1));
    expect(drafted()).toEqual(["a", "b", "b"]);
  });

  it("stops after the current section when asked, and says what is left", async () => {
    let done: (v: unknown) => void = () => {};
    ai.call.mockImplementationOnce(() => new Promise((r) => { done = r; }));
    const { onFinished } = show([section("a", 1), section("b", 2)]);
    fireEvent.click(await screen.findByRole("button", { name: "Stop after this section" }));
    await act(async () => done({}));
    expect(await screen.findByText("Writing paused")).toBeTruthy();
    expect(screen.getByText("1 section is still to write.")).toBeTruthy();
    expect(onFinished).not.toHaveBeenCalled();
  });

  it("finishes when stop is pressed during the last section", async () => {
    let done: (v: unknown) => void = () => {};
    ai.call.mockImplementationOnce(() => new Promise((r) => { done = r; }));
    const { onFinished } = show([section("a", 1)]);
    fireEvent.click(await screen.findByRole("button", { name: "Stop after this section" }));
    await act(async () => done({}));
    await waitFor(() => expect(onFinished).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Writing paused")).toBeNull();
  });
});
