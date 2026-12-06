import { afterEach, describe, expect, it, vi } from "vitest";
import { CLIENT_ID } from "./clientId";
import { CallError, callFunction, errorMessage, serverWarnings, supabase, UNSAVED_EVENT, UnsavedResultError, WARNINGS_EVENT } from "./supabase";
import { unsavedText } from "../components/UnsavedResult";

// `supabase.functions` makes a new client on each read, so the stand-in replaces the property itself.
const invoke = vi.fn();
vi.spyOn(supabase, "functions", "get").mockReturnValue({ invoke } as never);

describe("calling a server function", () => {
  afterEach(() => invoke.mockReset());

  it("says which tab is asking, so the function takes the edit lock as this tab", async () => {
    invoke.mockResolvedValueOnce({ data: { ok: true }, error: null } as never);
    await callFunction("ai", { task: "grammar_check", section_id: "s1" });
    expect(invoke).toHaveBeenCalledWith("ai", { body: { task: "grammar_check", section_id: "s1", client: CLIENT_ID } });
  });

  it("hands the writer the AI's result when the save was refused because someone took the lock over", async () => {
    const payload = { error: "Priya took over this section while this was running, so the result was not saved.", code: "edit_locked", unsaved: { text: "The drafted section." } };
    invoke.mockResolvedValueOnce({ data: null, error: { message: "Edge Function returned a non-2xx status code", context: { json: async () => payload } } } as never);
    // These tests run without a browser: a bare event target stands in for the window.
    const page = new EventTarget();
    vi.stubGlobal("window", page);
    const seen: unknown[] = [];
    page.addEventListener(UNSAVED_EVENT, (e) => seen.push((e as CustomEvent).detail));
    const err = await callFunction("ai", { task: "section_draft" }).catch((e) => e);
    vi.unstubAllGlobals();
    expect(err).toBeInstanceOf(UnsavedResultError);
    expect((err as UnsavedResultError).message).toMatch(/Priya took over this section/);
    expect((err as UnsavedResultError).unsaved).toEqual({ text: "The drafted section." });
    expect(seen).toEqual([{ message: payload.error, unsaved: payload.unsaved, task: "section_draft" }]);
  });

  it("does not show a result when the refusal came before the AI ran", async () => {
    invoke.mockResolvedValueOnce({ data: null, error: { message: "x", context: { json: async () => ({ error: "Priya is editing this section in Writ. Nothing was changed." }) } } } as never);
    const err = await callFunction("ai", { task: "section_draft" }).catch((e) => e);
    expect(err).not.toBeInstanceOf(UnsavedResultError);
    expect((err as Error).message).toMatch(/Priya is editing this section/);
  });
});

describe("the error text a writer reads", () => {
  it("turns raw database errors into what they mean and what to do", () => {
    expect(errorMessage(new Error("JWT expired"))).toMatch(/sign in again/);
    expect(errorMessage({ message: 'new row violates row-level security policy for table "pieces"' })).toMatch(/Ask an editor or admin/);
    expect(errorMessage(new Error('duplicate key value violates unique constraint "x"'))).toMatch(/already exists/);
  });

  it("leaves other messages as they are, and gives a next step when there is no message", () => {
    expect(errorMessage(new Error("Priya is editing this."))).toBe("Priya is editing this.");
    expect(errorMessage(undefined)).toMatch(/Reload the page/);
  });
});

describe("the error a failed step throws", () => {
  afterEach(() => invoke.mockReset());
  const refuse = (payload: unknown) => invoke.mockResolvedValueOnce({ data: null, error: { message: "x", context: { json: async () => payload } } } as never);

  it("carries the server's code and the field that was wrong", async () => {
    refuse({ error: 'The request field "task" is missing.', code: "invalid_input", field: "task" });
    const err = await callFunction("ai", {}).catch((e) => e);
    expect(err).toBeInstanceOf(CallError);
    expect(err).toMatchObject({ message: 'The request field "task" is missing.', code: "invalid_input", field: "task" });
  });

  it("has no code when an older server sends only the text", async () => {
    refuse({ error: "Nope." });
    const err = await callFunction("ai", {}).catch((e) => e);
    expect(err).toBeInstanceOf(CallError);
    expect((err as CallError).code).toBeUndefined();
  });

  it("says 'unreachable' when no answer came back at all", async () => {
    invoke.mockResolvedValueOnce({ data: null, error: { message: "Failed to send a request to the Edge Function" } } as never);
    const err = await callFunction("ai", {}).catch((e) => e);
    expect(err).toMatchObject({ code: "unreachable" });
  });

  it("marks an edit-lock refusal with its code", async () => {
    refuse({ error: "Priya took over.", code: "edit_locked", unsaved: { text: "x" } });
    const err = await callFunction("ai", { task: "t" }).catch((e) => e);
    expect(err).toBeInstanceOf(UnsavedResultError);
    expect(err).toBeInstanceOf(CallError);
    expect((err as CallError).code).toBe("edit_locked");
  });
});

describe("warnings from a step that worked", () => {
  it("passes the result through and tells the page about the server's warnings", async () => {
    const warnings = [{ code: "history_not_saved", message: "The history has a gap.", detail: { action: "x" } }, { code: "bad" }, "junk"];
    invoke.mockResolvedValueOnce({ data: { text: "done", warnings }, error: null } as never);
    const page = new EventTarget();
    vi.stubGlobal("window", page);
    const seen: unknown[] = [];
    page.addEventListener(WARNINGS_EVENT, (e) => seen.push((e as CustomEvent).detail));
    const out = await callFunction<{ text: string }>("ai", { task: "outline_suggest" });
    vi.unstubAllGlobals();
    expect(out.text).toBe("done");
    expect(seen).toEqual([[{ code: "history_not_saved", message: "The history has a gap." }]]);
  });

  it("lets the writer run the step again, with the same input, only when the prompts could not be loaded", async () => {
    const warnings = [
      { code: "prompts_default_used", message: "Your custom prompts could not be loaded." },
      { code: "history_not_saved", message: "The history has a gap." },
    ];
    invoke.mockResolvedValueOnce({ data: { text: "first", warnings }, error: null } as never);
    const page = new EventTarget();
    vi.stubGlobal("window", page);
    const seen: { code: string; retry?: () => Promise<unknown> }[][] = [];
    page.addEventListener(WARNINGS_EVENT, (e) => seen.push((e as CustomEvent).detail));
    await callFunction("ai", { task: "outline_suggest", piece_id: "p1" });
    const [prompts, history] = seen[0];
    expect(typeof prompts.retry).toBe("function");
    expect((prompts as { step?: string }).step).toBe("outline suggest");
    expect(history.retry).toBeUndefined();
    invoke.mockResolvedValueOnce({ data: { text: "second" }, error: null } as never);
    expect(await prompts.retry!()).toEqual({ text: "second" });
    vi.unstubAllGlobals();
    expect(invoke).toHaveBeenLastCalledWith("ai", { body: { task: "outline_suggest", piece_id: "p1", client: CLIENT_ID } });
  });

  it("says nothing when there are no warnings", () => {
    expect(serverWarnings({ text: "done" })).toEqual([]);
    expect(serverWarnings(null)).toEqual([]);
    expect(serverWarnings({ warnings: "no" })).toEqual([]);
  });
});

describe("the unsaved result shown to the writer", () => {
  it("shows a lone text field as plain text, anything else as indented data", () => {
    expect(unsavedText({ text: "A drafted section." })).toBe("A drafted section.");
    expect(unsavedText("plain")).toBe("plain");
    expect(unsavedText([{ statement: "x" }])).toBe('[\n  {\n    "statement": "x"\n  }\n]');
  });
});
