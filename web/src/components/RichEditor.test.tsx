// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Editor } from "@tiptap/react";
import { RichEditor, type RichEditorHandle } from "./RichEditor";

afterEach(cleanup);

// The real editor. jsdom has no layout, so the cursor is placed through the editor itself.
function open(value: string, headings?: (2 | 3 | 4 | 5)[]) {
  const onChange = vi.fn();
  render(<RichEditor value={value} onChange={onChange} label="Text" headings={headings} />);
  const dom = screen.getByRole("textbox", { name: "Text" }) as HTMLElement & { editor: Editor };
  const put = (word: string) => act(() => {
    dom.editor.state.doc.descendants((n, pos) => { if (n.isText && n.text!.includes(word)) dom.editor.commands.setTextSelection({ from: pos, to: pos + n.nodeSize }); });
  });
  const press = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
  return { dom, put, press, now: () => dom.editor.getMarkdown().trimEnd() };
}
const pick = (name: string) => {
  fireEvent.click(screen.getByRole("button", { name: /^Text style/ }));
  fireEvent.click(screen.getByRole("menuitemradio", { name }));
};

describe("RichEditor toolbar", () => {
  it("says whether the text is saved", () => {
    const view = (status: string) => <RichEditor value="Alpha" onChange={() => {}} label="Text" status={status} />;
    const { rerender } = render(view("unsaved"));
    const toolbar = screen.getByRole("toolbar", { name: "Formatting" });
    expect(toolbar.textContent).toContain("unsaved");
    rerender(view("saving…"));
    expect(toolbar.textContent).toContain("saving…");
  });
  it("offers only the headings it is given, and turns text into a heading and back", () => {
    const e = open("Alpha", [4, 5]);
    e.put("Alpha");
    fireEvent.click(screen.getByRole("button", { name: "Text style: Normal text" }));
    expect(screen.getAllByRole("menuitemradio").map((b) => b.textContent)).toEqual(["Normal text", "Heading 4", "Heading 5"]);
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Heading 4" }));
    expect(e.now()).toBe("#### Alpha");
    expect(screen.getByRole("button", { name: "Text style: Heading 4" })).toBeTruthy();
    pick("Normal text");
    expect(e.now()).toBe("Alpha");
  });
  it("formats text and makes a quote", () => {
    const e = open("Alpha");
    e.put("Alpha");
    e.press(/^Underline/);
    e.press(/^Quote/);
    expect(e.now()).toBe("> <u>Alpha</u>");
    e.press(/^Strikethrough/);
    expect(e.now()).toContain("~~");
  });
  it("indents and outdents a list item, by button and by Tab", () => {
    const e = open("1. Alpha\n2. Beta");
    e.put("Alpha");
    expect((screen.getByRole("button", { name: /^Increase list indent/ }) as HTMLButtonElement).disabled).toBe(true);
    // The first item can't go deeper, and Tab stays in the editor.
    expect(fireEvent.keyDown(e.dom, { key: "Tab" })).toBe(false);
    e.put("Beta");
    fireEvent.keyDown(e.dom, { key: "Tab" });
    expect(e.now()).toBe("1. Alpha\n   1. Beta");
    e.press(/^Decrease list indent/);
    expect(e.now()).toBe("1. Alpha\n2. Beta");
    e.press(/^Increase list indent/);
    fireEvent.keyDown(e.dom, { key: "Tab", shiftKey: true });
    expect(e.now()).toBe("1. Alpha\n2. Beta");
  });
  it("lets Tab leave the editor outside a list", () => {
    const e = open("Alpha");
    e.put("Alpha");
    expect(fireEvent.keyDown(e.dom, { key: "Tab" })).toBe(true);
  });
  it("shows only the nearest list as on", () => {
    const e = open("- Alpha\n  1. Beta");
    e.put("Beta");
    expect(screen.getByRole("button", { name: /^Numbered list/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: /^Bulleted list/ }).getAttribute("aria-pressed")).toBe("false");
  });
  it("clears formatting but keeps links and lists", () => {
    const e = open("- **<u>Alpha</u>** [**l**](https://a.b)");
    act(() => { e.dom.editor.commands.selectAll(); });
    e.press(/^Clear formatting/);
    expect(e.now()).toBe("- Alpha [l](https://a.b)");
  });
  it("reloads bold and italic that overlap without showing tags", () => {
    const e = open("**aa *bb*** <em>cc</em>");
    expect(e.dom.textContent).toBe("aa bb cc");
    expect(e.dom.querySelectorAll("em")).toHaveLength(2);
  });
  it("has no headings, lists or quotes in a table", () => {
    const e = open("| Alpha | b |\n| --- | --- |\n| c | d |");
    e.put("Alpha");
    for (const name of [/^Text style/, /^Quote/, /^Bulleted list/, /^Numbered list/]) expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /^Bold/ }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("Insert a table", () => {
  const grid = () => screen.getByRole("button", { name: /^Insert this table/ });
  const cell = (col: number, row: number) => grid().querySelector(`[data-col="${col}"][data-row="${row}"]`)!;
  const size = (e: ReturnType<typeof open>) => [e.dom.querySelectorAll("tr").length, e.dom.querySelectorAll("tr:first-child > th").length, e.dom.querySelectorAll("td").length];

  it("makes the table the pointer picks, with a header row, and grows the grid at its edge", () => {
    const e = open("Alpha");
    e.press(/^Insert a table/);
    expect(cell(6, 1)).toBeNull();
    fireEvent.mouseMove(cell(5, 2));
    expect(screen.getByRole("status").textContent).toBe("5 × 2");
    expect(cell(6, 1)).toBeTruthy();
    fireEvent.mouseMove(cell(2, 4));
    expect(cell(6, 1)).toBeNull();
    fireEvent.click(cell(2, 4));
    expect(size(e)).toEqual([4, 2, 6]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("works with the arrow keys and Enter, within its limits", () => {
    const e = open("Alpha");
    e.press(/^Insert a table/);
    expect(document.activeElement).toBe(grid());
    fireEvent.keyDown(grid(), { key: "ArrowLeft" });
    for (let i = 0; i < 12; i += 1) fireEvent.keyDown(grid(), { key: "ArrowDown" });
    expect(screen.getByRole("status").textContent).toBe("1 × 10");
    fireEvent.keyDown(grid(), { key: "ArrowRight" });
    // Enter on a button is a click on the button itself.
    fireEvent.click(grid());
    expect(size(e)).toEqual([10, 2, 18]);
  });
  it("closes on Escape without a table", () => {
    const e = open("Alpha");
    e.press(/^Insert a table/);
    fireEvent.keyDown(grid(), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(e.now()).toBe("Alpha");
  });
  it("closes from its own button, which keeps the focus, and on a press anywhere else", () => {
    const e = open("Alpha");
    e.press(/^Insert a table/);
    e.press(/^Insert a table/);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Insert a table" }));
    e.press(/^Insert a table/);
    fireEvent.pointerDown(cell(2, 2));
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.pointerDown(screen.getByRole("button", { name: /^Bold/ }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("keeps a table of only a header row", () => {
    const e = open("Alpha");
    e.press(/^Insert a table/);
    fireEvent.click(cell(1, 1));
    const text = e.now();
    cleanup();
    const again = open(text);
    expect(again.dom.querySelectorAll("table")).toHaveLength(1);
  });
});

describe("Find and replace", () => {
  const find = () => screen.getByLabelText("Find") as HTMLInputElement;
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const status = () => screen.getByRole("status").textContent;
  const marks = (e: ReturnType<typeof open>) => [...e.dom.querySelectorAll(".find-match")].map((m) => m.textContent);
  const start = (value: string, query: string) => {
    const e = open(value);
    fireEvent.keyDown(e.dom, { key: "h", ctrlKey: true });
    type("Find", query);
    return e;
  };

  it("finds every match, whatever its case or formatting, and leaves the text alone", () => {
    const text = "Writer and **wr**iter\n\n- writer\n\n| writer | b |\n| --- | --- |\n| c | d |";
    const e = open(text);
    const before = e.now();
    e.press(/^Find and replace/);
    expect(document.activeElement).toBe(find());
    type("Find", "WRITER");
    expect(status()).toBe("1 of 4");
    expect(marks(e).join("")).toBe("Writerwriterwriterwriter");
    expect(e.now()).toBe(before);
    type("Find", "nothing");
    expect(status()).toBe("No results");
    expect((screen.getByRole("button", { name: "Replace all" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("reads the search as plain text, and never across two paragraphs", () => {
    start("a.b (c) axb\n\nend", "a.b (");
    expect(status()).toBe("1 of 1");
    type("Find", "bend");
    expect(status()).toBe("No results");
  });
  it("finds text after a line break or an emoji in the right place", () => {
    const e = start("\u{1F600} one  \ntwo", "two");
    type("Replace with", "2");
    e.press(/^Replace$/);
    expect(e.dom.textContent).toBe("\u{1F600} one2");
  });
  it("goes to the next and previous match, around the ends", () => {
    start("a b a b a", "a");
    fireEvent.keyDown(find(), { key: "Enter" });
    expect(status()).toBe("2 of 3");
    fireEvent.keyDown(find(), { key: "Enter", shiftKey: true });
    fireEvent.keyDown(find(), { key: "Enter", shiftKey: true });
    expect(status()).toBe("3 of 3");
    fireEvent.click(screen.getByRole("button", { name: "Next match" }));
    expect(status()).toBe("1 of 3");
  });
  it("replaces one match at a time, not the text it just put in", () => {
    const e = start("cat cat cat", "cat");
    type("Replace with", "cat cat");
    e.press(/^Replace$/);
    expect(e.now()).toBe("cat cat cat cat");
    expect(status()).toBe("3 of 4");
    e.press(/^Undo/);
    expect(e.now()).toBe("cat cat cat");
  });
  it("replaces all in one step to undo, and says how many", () => {
    const e = start("cat, Cat and **cat**", "cat");
    act(() => { e.dom.editor.commands.insertContentAt(1, "My "); });
    type("Replace with", "dog");
    e.press(/^Replace all$/);
    expect(e.now()).toBe("My dog, dog and **dog**");
    expect(status()).toBe("3 replaced");
    expect(document.activeElement).toBe(find());
    e.press(/^Undo/);
    expect(status()).toMatch(/of 3$/);
    expect(e.now()).toBe("My cat, Cat and **cat**");
  });
  it("keeps the link and formatting, and deletes with an empty replacement", () => {
    const e = start("[**old** site](https://a.b) x", "old");
    type("Replace with", "new");
    e.press(/^Replace all$/);
    expect(e.now()).toContain("https://a.b");
    expect(e.dom.querySelector("a strong")?.textContent).toBe("new");
    type("Find", " x");
    type("Replace with", "");
    e.press(/^Replace all$/);
    expect(e.dom.textContent).toBe("new site");
  });
  it("follows edits made while it is open", () => {
    const e = start("cat", "cat");
    act(() => { e.dom.editor.commands.insertContentAt(1, "cat "); });
    expect(status()).toBe("2 of 2");
  });
  it("searches for the selected word, keeps the search on Ctrl+H in the box, and closes on Escape", () => {
    const e = open("Alpha **Beta** Beta");
    e.put("Beta");
    act(() => { e.dom.editor.commands.setTextSelection({ from: 7, to: 11 }); });
    fireEvent.keyDown(e.dom, { key: "h", ctrlKey: true });
    expect(find().value).toBe("Beta");
    expect(status()).toBe("1 of 2");
    type("Find", "Alpha");
    expect(fireEvent.keyDown(find(), { key: "h", ctrlKey: true })).toBe(false);
    expect(find().value).toBe("Alpha");
    type("Find", "Beta");
    fireEvent.keyDown(find(), { key: "Escape" });
    expect(screen.queryByLabelText("Find")).toBeNull();
    expect(marks(e)).toEqual([]);
    const { from, to } = e.dom.editor.state.selection;
    expect(e.dom.editor.state.doc.textBetween(from, to)).toBe("Beta");
  });
  it("does not search for the whole text when all of it is selected", () => {
    const e = open("Alpha\n\nBeta");
    act(() => { e.dom.editor.commands.selectAll(); });
    fireEvent.keyDown(e.dom, { key: "h", ctrlKey: true });
    expect(find().value).toBe("");
  });
  it("closes when the section is locked", () => {
    const { rerender } = render(<RichEditor value="cat" onChange={() => {}} label="Text" />);
    const dom = screen.getByRole("textbox", { name: "Text" });
    fireEvent.keyDown(dom, { key: "h", ctrlKey: true });
    type("Find", "cat");
    rerender(<RichEditor value="cat" onChange={() => {}} label="Text" readOnly />);
    expect(screen.queryByLabelText("Find")).toBeNull();
    expect(dom.querySelector(".find-match")).toBeNull();
    fireEvent.keyDown(dom, { key: "h", ctrlKey: true });
    expect(screen.queryByLabelText("Find")).toBeNull();
  });
});

describe("Loading text", () => {
  // The editor lines up a table's columns when it writes it out, so its form of this text differs from the stored one.
  const text = "Alpha\n\nBeta\n\n| a | b |\n| --- | --- |\n| long cell | d |";
  const setup = (readOnly = false) => {
    const onChange = vi.fn();
    const view = (value: string, ro = readOnly) => <RichEditor value={value} onChange={onChange} label="Text" readOnly={ro} />;
    const { rerender } = render(view(text));
    const dom = screen.getByRole("textbox", { name: "Text" }) as HTMLElement & { editor: Editor };
    return { onChange, dom, show: (value: string, ro?: boolean) => rerender(view(value, ro)) };
  };
  it("opens with the cursor at the start, and does not count as an edit", () => {
    const e = setup();
    expect(e.dom.editor.state.selection.from).toBe(1);
    expect(e.onChange).not.toHaveBeenCalled();
  });
  it("does not count locking and unlocking as an edit, and can be edited after", () => {
    const e = setup(true);
    expect(e.dom.getAttribute("contenteditable")).toBe("false");
    e.show(text, false);
    expect(e.dom.getAttribute("contenteditable")).toBe("true");
    expect(e.onChange).not.toHaveBeenCalled();
    act(() => { e.dom.editor.commands.insertContentAt(1, "My "); });
    expect(e.onChange).toHaveBeenCalledTimes(1);
  });
  it("keeps the selected passage when it is given its own form of the text (Revise does this first)", () => {
    const e = setup();
    act(() => { e.dom.editor.commands.setTextSelection({ from: 1, to: 6 }); });
    e.show(e.dom.editor.getMarkdown());
    const { from, to } = e.dom.editor.state.selection;
    expect([from, to]).toEqual([1, 6]);
  });
  it("keeps the cursor where it was when the text changes from outside", () => {
    const e = setup();
    act(() => { e.dom.editor.commands.setTextSelection(3); });
    e.show(text.replace("Beta", "Gamma"));
    expect(e.dom.textContent).toContain("Gamma");
    expect(e.dom.editor.state.selection.from).toBe(3);
    act(() => { e.dom.editor.commands.setTextSelection(12); });
    e.show("Hi");
    expect(e.dom.editor.state.selection.from).toBe(3);
    expect(e.onChange).not.toHaveBeenCalled();
  });
});

describe("Marks from the checks", () => {
  const marks = [{ id: "fact 0", kind: "fact" as const, passage: "Alpha beta", tip: "Facts: wrong." }];
  const drawn = () => [...document.querySelectorAll(".flag-mark")].map((e) => e.textContent).join("");

  it("shows them, also in a locked text, takes them away, and never counts them as an edit", () => {
    const onChange = vi.fn();
    const view = (list: typeof marks, readOnly = false) => <RichEditor value="**Alpha** beta." onChange={onChange} label="Text" marks={list} readOnly={readOnly} />;
    const { rerender } = render(view(marks));
    expect(drawn()).toBe("Alpha beta");
    rerender(view([...marks], true));
    expect(drawn()).toBe("Alpha beta");
    rerender(view([]));
    expect(drawn()).toBe("");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("puts another passage in place through its handle, and gives the new text out once", () => {
    const onChange = vi.fn();
    const handle = { current: null as RichEditorHandle | null };
    render(<RichEditor value="Alpha beta." onChange={onChange} label="Text" marks={marks} handleRef={handle} />);
    act(() => { expect(handle.current!.replace("Alpha beta", "Alpha *gamma*")).toBe(true); });
    expect(onChange.mock.calls).toEqual([["Alpha *gamma*."]]);
    expect(drawn()).toBe("");
  });
});
