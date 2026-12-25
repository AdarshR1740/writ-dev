// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "../test/render";
import { fakeDb, type Answer } from "../test/fakeDb";
import type { Piece } from "../lib/types";
import { PieceTitle } from "./PieceTitle";

const NIL = { ok: true, token: "t", expires_at: "2099-01-01T00:00:00Z" };
const piece = (over: Partial<Piece> = {}) => ({ id: "p1", title: "Weekly planning", primary_keyword: "demand planning", ...over }) as Piece;

/** The database. `update` is what a save answers, `lock` what asking for the outline's lock answers. */
function db({ update = { data: [{ id: "p1" }] }, lock = NIL }: { update?: Answer; lock?: unknown } = {}) {
  const made = fakeDb(() => update, (name) => (name === "acquire_lock" ? { data: lock } : undefined));
  const patches = () => made.queries.map((q) => q.calls.find((c) => c.name === "update")?.args[0]);
  return { ...made, patches };
}
const reload = vi.fn(async () => null);
const show = (over: Partial<Piece> = {}, props: Partial<{ editable: boolean; asksKeyword: boolean }> = {}) => render(
  <PieceTitle saving={{ current: null }} piece={piece(over)} editable asksKeyword onSaved={reload} {...props}><button type="button">Menu</button></PieceTitle>,
);
const open = (button: string | RegExp, box: string) => { fireEvent.click(screen.getByRole("button", { name: button })); return screen.getByLabelText<HTMLInputElement>(box); };
const type = (box: HTMLElement, value: string) => fireEvent.change(box, { target: { value } });

beforeEach(() => reload.mockClear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("the title in the page header", () => {
  it("opens in place with the cursor in it, and Enter saves it under the outline's lock", async () => {
    const made = db();
    show();
    const box = open("Edit title", "Title");
    expect(document.activeElement).toBe(box);
    type(box, "  Planning every week ");
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(screen.queryByLabelText("Title")).toBeNull());
    expect(made.patches()).toEqual([{ title: "Planning every week" }]);
    expect(made.rpcs.map((r) => r.name)).toEqual(["acquire_lock", "release_lock"]);
    expect(made.rpcs[0].args).toMatchObject({ lock_scope: "outline", take_over: false });
    expect(reload).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Edit title" })));
  });

  it("saves once when the box is left", async () => {
    const made = db();
    show();
    const box = open("Edit title", "Title");
    type(box, "New");
    fireEvent.blur(box);
    fireEvent.blur(box);
    await waitFor(() => expect(screen.queryByLabelText("Title")).toBeNull());
    expect(made.patches()).toEqual([{ title: "New" }]);
  });

  it("puts the old title back on Escape, and when the box is empty or not changed", () => {
    const made = db();
    show();
    for (const [value, key] of [["Other", "Escape"], ["   ", "Enter"], ["Weekly planning", "Enter"]]) {
      const box = open("Edit title", "Title");
      type(box, value);
      fireEvent.keyDown(box, { key });
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Weekly planning");
    }
    expect(made.queries).toHaveLength(0);
    expect(made.rpcs).toHaveLength(0);
  });

  it("says to take over when someone else is editing the outline, and keeps the text", async () => {
    const made = db({ lock: { ok: false, holder_label: "Maya", holder_kind: "person", since: "2026-03-01T00:00:00Z", expires_at: "x" } });
    show();
    const box = open("Edit title", "Title");
    type(box, "New");
    fireEvent.keyDown(box, { key: "Enter" });
    expect((await screen.findByRole("alert")).textContent).toBe("Someone else is editing the outline. Take over from the banner to save your changes.");
    expect(box.value).toBe("New");
    expect(made.queries).toHaveLength(0);
  });

  it("leaves the focus where the writer went while it was saving", async () => {
    db();
    show();
    const box = open("Edit title", "Title");
    type(box, "New");
    fireEvent.keyDown(box, { key: "Enter" });
    screen.getByRole("button", { name: "Menu" }).focus();
    await waitFor(() => expect(screen.queryByLabelText("Title")).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Menu" }));
  });

  it("does not say it is saved when another tab has confirmed the outline", async () => {
    db({ update: { data: [] } });
    show();
    const box = open("Edit title", "Title");
    type(box, "New");
    fireEvent.keyDown(box, { key: "Enter" });
    expect((await screen.findByRole("alert")).textContent).toMatch(/the outline is confirmed/);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe("the keyword in the page header", () => {
  it("shows the keyword on its button, and can be changed or emptied", async () => {
    const made = db();
    show();
    const box = open(/demand planning/, "Primary keyword");
    type(box, "");
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(screen.queryByLabelText("Primary keyword")).toBeNull());
    expect(made.patches()).toEqual([{ primary_keyword: "" }]);
  });

  it("offers to add one when there is none", () => {
    db();
    show({ primary_keyword: "" });
    expect(open("Add a keyword", "Primary keyword").value).toBe("");
  });

  it("is left out when the format does not ask for one and the piece has none", () => {
    db();
    show({ primary_keyword: "" }, { asksKeyword: false });
    expect(screen.queryByRole("button", { name: /keyword/ })).toBeNull();
    cleanup();
    show({}, { asksKeyword: false });
    expect(screen.getByRole("button", { name: /demand planning/ })).toBeTruthy();
  });
});

it("is plain text when it cannot be edited", () => {
  db();
  show({}, { editable: false });
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Weekly planning");
  expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Menu"]);
});
