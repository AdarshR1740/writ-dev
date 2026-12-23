// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Editor } from "@tiptap/react";
import { RichEditor } from "./RichEditor";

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
