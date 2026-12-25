// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { Editor } from "@tiptap/react";
import { Markdown } from "@tiptap/markdown";
import { FindReplace, openFind, replaceCurrent, setFindQuery } from "./findReplace";
import { FlagMarks, replacePassage, setFlagMarks, showFlag, wordsOfDoc, type FlagMark } from "./flagMarks";
import { wordsOf } from "./passages";
import { richExtensions } from "./richExtensions";

const open: Editor[] = [];
function edit(content: string) {
  const onUpdate = vi.fn();
  const editor = new Editor({ element: document.body.appendChild(document.createElement("div")), extensions: [...richExtensions(), FindReplace, FlagMarks, Markdown], content, contentType: "markdown", onUpdate });
  open.push(editor);
  return { editor, onUpdate, now: () => editor.getMarkdown().trimEnd() };
}
afterEach(() => { for (const e of open.splice(0)) e.destroy(); document.body.innerHTML = ""; vi.restoreAllMocks(); });

const mark = (passage: string, kind: FlagMark["kind"] = "fact", id = passage): FlagMark => ({ id, kind, passage, tip: `Facts: about ${passage}` });
/** The marked words, one entry for each mark: a mark can be drawn in several pieces. */
const marked = (editor: Editor, kind = "fact") => [...editor.view.dom.querySelectorAll(`.flag-mark.${kind}`)].map((e) => e.textContent);

const SAMPLES = [
  "Let the system **release an *order*** now.\n\nSee [the rule](https://a.example/x_(1)), ~~old~~ and <u>new</u>.",
  "## Two\n\n- One owner\n- Two rules\n  - inner **bold**\n\n1. first\n2. second",
  "> He said so.\n>\n> Twice.\n\n| Tool | Cost |\n| --- | --- |\n| A \\| B | *10* |",
  "Write to [jo@x.example](mailto:jo@x.example), not to \\[a\\](b).",
  "Use snake\\_case, 2\\*3 &lt; 7 &amp; \"quotes\" — it’s fine.  \nNext line.",
];
describe("wordsOfDoc", () => {
  it.each(SAMPLES)("gives the same words as the Markdown, so the counts and the marks agree: %s", (md) => {
    const { editor, now } = edit(md);
    const words = wordsOfDoc(editor.state.doc);
    expect(words.text.trim()).toBe(wordsOf(md));
    expect(wordsOf(now())).toBe(wordsOf(md));
    // Each character is where it says it is.
    words.raw.split("").forEach((c, i) => { if (c !== " ") expect(editor.state.doc.textBetween(words.at[i], words.at[i] + 1)).toBe(c); });
  });
});

describe("marks", () => {
  it("draws every flag at once, each kind in its own way, with the issue as its tooltip", () => {
    const { editor } = edit("Costs fell. We won it all.");
    setFlagMarks(editor, [mark("Costs fell."), mark("We won", "prose"), mark("won it", "grammar")]);
    expect(marked(editor)).toEqual(["Costs fell."]);
    expect(marked(editor, "prose").join("")).toBe("We won");
    expect(marked(editor, "grammar").join("")).toBe("won it");
    expect(editor.view.dom.querySelector(".fact")!.getAttribute("title")).toBe("Facts: about Costs fell.");
    const both = editor.view.dom.querySelector(".prose.grammar")!;
    expect([both.textContent, both.getAttribute("title")]).toEqual(["won", "Facts: about We won\nFacts: about won it"]);
  });

  it.each([
    ["partly formatted", "Let it **release an order** now.", "it release an", "it release an"],
    ["a link", "See [the rule](https://a.example/x) first.", "See [the rule](https://a.example/x)", "See the rule"],
    ["in a list", "- One owner\n- Two rules", "- Two rules", "Two rules"],
    ["in a quote", "> He said so.", "said so.", "said so."],
    ["in a table", "| Tool | Cost |\n| --- | --- |\n| A | Ten |", "Ten", "Ten"],
    ["over two paragraphs", "Costs fell.\n\nWe won.", "fell.\n\nWe", "fell.We"],
    ["there twice: at the first place", "We won. We won.", "We won.", "We won."],
  ])("finds a passage that is %s", (_, text, passage, shown) => {
    const { editor } = edit(text);
    setFlagMarks(editor, [mark(passage)]);
    expect(marked(editor).join("")).toBe(shown);
  });

  it("moves with the text around it, goes when its words change, and goes when it is taken off the list", () => {
    const { editor } = edit("Costs fell.");
    setFlagMarks(editor, [mark("Costs fell.")]);
    editor.commands.insertContentAt(1, "Then: ");
    expect(marked(editor)).toEqual(["Costs fell."]);
    editor.commands.insertContentAt(9, "X");
    expect(marked(editor)).toEqual([]);
    editor.commands.undo();
    editor.commands.undo();
    expect(marked(editor)).toEqual(["Costs fell."]);
    setFlagMarks(editor, []);
    expect(marked(editor)).toEqual([]);
  });

  it("is not an edit: nothing goes out, and the text does not hold it", () => {
    const { editor, onUpdate, now } = edit("Costs fell.");
    const before = editor.state.doc;
    setFlagMarks(editor, [mark("Costs fell.")]);
    showFlag(editor, "Costs fell.");
    expect(onUpdate.mock.calls.filter(([e]) => e.transaction.docChanged)).toEqual([]);
    expect(editor.state.doc.eq(before)).toBe(true);
    expect(now()).toBe("Costs fell.");
    expect(editor.getHTML()).not.toContain("flag-mark");
    expect(editor.can().undo()).toBe(false);
  });

  it("leaves find and replace as it was, also on marked words", () => {
    const { editor, now } = edit("Costs fell. Costs rose.");
    setFlagMarks(editor, [mark("Costs fell.")]);
    openFind(editor);
    setFindQuery(editor, "costs");
    expect(editor.view.dom.querySelectorAll(".find-match")).toHaveLength(2);
    replaceCurrent(editor, "Prices");
    expect(now()).toBe("Prices fell. Costs rose.");
    expect(marked(editor)).toEqual([]);
  });

  it("is quick in a long text", () => {
    const { editor } = edit(Array.from({ length: 150 }, (_, i) => `Paragraph ${i} has twenty words so that this whole text comes to three thousand words when all of it is there.`).join("\n\n"));
    setFlagMarks(editor, Array.from({ length: 30 }, (_, i) => mark(`Paragraph ${i * 5} has twenty words`)));
    expect(marked(editor)).toHaveLength(30);
    const start = performance.now();
    for (let i = 0; i < 20; i += 1) editor.commands.insertContentAt(1, "x");
    expect((performance.now() - start) / 20).toBeLessThan(50);
  });
});

describe("showFlag", () => {
  const strong = (editor: Editor) => [...editor.view.dom.querySelectorAll(".flag-mark.shown")].map((e) => e.textContent);

  it("makes one mark stronger until the next one or an edit, and keeps the selection", () => {
    const seen = vi.fn();
    Element.prototype.scrollIntoView = function (this: Element, how) { seen(this.textContent, how); };
    const { editor } = edit("Costs fell. We won.");
    setFlagMarks(editor, [mark("Costs fell."), mark("We won.")]);
    editor.commands.setTextSelection({ from: 3, to: 5 });
    showFlag(editor, "We won.");
    expect(strong(editor)).toEqual(["We won."]);
    expect(seen).toHaveBeenCalledWith("We won.", { block: "center" });
    expect([editor.state.selection.from, editor.state.selection.to]).toEqual([3, 5]);
    showFlag(editor, "Costs fell.");
    expect(strong(editor)).toEqual(["Costs fell."]);
    editor.commands.insertContentAt(1, "x");
    expect(strong(editor)).toEqual([]);
  });
});

describe("replacePassage", () => {
  it.each([
    ["in plain text", "Costs fell. We won.", "Costs fell.", "Costs fell by half.", "Costs fell by half. We won."],
    ["with $& in it", "Costs fell. We won.", "Costs fell.", "Costs $& fell.", "Costs $&amp; fell. We won."],
    ["with new formatting", "Costs fell. We won.", "Costs fell.", "Costs **fell**, see [why](https://a.example/x).", "Costs **fell**, see [why](https://a.example/x). We won."],
    ["and keeps formatting that the passage left out", "Let it **release an order** nwo.", "release an order nwo", "release an order now", "Let it **release an order** now."],
    ["and keeps a link next to the change", "See [the rule](https://a.example/x) frist.", "the rule frist", "the rule first", "See [the rule](https://a.example/x) first."],
    ["inside a bold phrase", "It is **teh best one**.", "teh best", "the best", "It is **the best one**."],
    ["with one of two signs", "Let it **relase an order** now.", "it **relase an", "it **release an", "Let it **release an order** now."],
    ["only the quote mark", "It's done.", "It's done", "It’s done", "It’s done."],
    ["in a list, with its sign", "- One owner\n- Two rules", "- Two rules", "- Three rules", "- One owner\n- Three rules"],
    ["in a heading", "### Old title\n\nText.", "### Old title", "### New title", "### New title\n\nText."],
    ["in a table", "| Tool | Cost |\n| --- | --- |\n| A | Tne |", "Tne", "Ten", "| Tool | Cost |\n| --- | --- |\n| A | Ten |"],
    ["over two cells of a table", "| Tool | Cost |\n| --- | --- |\n| A | Tne |", "| A | Tne |", "| A | Ten |", "| Tool | Cost |\n| --- | --- |\n| A | Ten |"],
    ["with only a double space less", "The cat, and the  cat.", "the  cat", "the cat", "The cat, and the cat."],
    ["with a double space less, not at the first place", "See the cat and the  cat.", "the  cat", "the cat", "See the cat and the cat."],
    ["with formatting, inside a bold phrase", "**We release the order now.**", "release the order", "release *the* order", "**We release *the* order now.**"],
    ["and takes off the formatting that the check saw", "**Costs fell** now.", "**Costs fell**", "*Costs* fell", "*Costs* fell now."],
    ["next to an email link", "Wriet to [jo@x.example](mailto:jo@x.example).", "Wriet to jo@x.example", "Write to jo@x.example", "Write to [jo@x.example](mailto:jo@x.example)."],
    ["that starts with a year", "So 2026. Then it grwe.", "2026. Then it grwe.", "2026. Then it grew.", "So 2026. Then it grew."],
    ["at its first place", "We won. We won.", "We won.", "We lost.", "We lost. We won."],
    ["with nothing", "We won won it.", " won won", " won", "We won it."],
    ["with two paragraphs", "Before. Costs fell. After.", "Costs fell.", "Costs fell.\n\nThat freed budget.", "Before. Costs fell.\n\nThat freed budget. After."],
    ["of two paragraphs with one", "Before. Costs fell.\n\nWe won. After.", "Costs fell.\n\nWe won.", "Costs fell, so we won.", "Before. Costs fell, so we won. After."],
    ["of two list items", "- One\n- Two\n- Three", "- One\n- Two", "- One more\n- Two more", "- One more\n- Two more\n- Three"],
  ])("puts text in place of a passage %s", (_, text, passage, replacement, result) => {
    const { editor, now } = edit(text);
    const squeeze = (md: string) => (md.startsWith("|") || md.startsWith("\n|") ? md.replace(/ {2,}/g, " ") : md).replace(/-{3,}/g, "---");
    const before = now();
    expect(replacePassage(editor, passage, replacement)).toBe(true);
    expect(squeeze(now()).trim()).toBe(result);
    editor.commands.undo();
    expect(now()).toBe(before);
    expect(editor.can().undo()).toBe(false);
  });

  it("changes one cell of a row, and leaves a cell that stays the same as it is", () => {
    const { editor } = edit("| Item | Rule |\n| --- | --- |\n| X | Y |");
    const cells = () => { const found: string[] = []; editor.state.doc.descendants((n) => { if (n.isTextblock) found.push(n.textContent); }); return found.slice(2, 4); };
    const fill = (a: string, b: string) => editor.commands.command(({ tr }) => {
      const at: number[] = [];
      tr.doc.descendants((n, pos) => { if (n.isTextblock) at.push(pos + 1); });
      for (const [i, words] of [[3, b], [2, a]] as const) tr.replaceWith(at[i], at[i] + tr.doc.nodeAt(at[i])!.nodeSize, editor.schema.text(words));
      return true;
    });
    fill("Cost  now", "1000  users");
    expect(replacePassage(editor, "| Cost now | 1000 users |", "| Cost now | 5 users |")).toBe(true);
    expect(cells()).toEqual(["Cost  now", "5  users"]); // only the number was wrong
    fill("The cat", "a  dog");
    expect(replacePassage(editor, "| The cat | a  dog |", "| The cat | a dog |")).toBe(true);
    expect(cells()).toEqual(["The cat", "a dog"]);
  });

  it("changes nothing when the passage is gone, or the text is locked", () => {
    const { editor, now } = edit("Costs fell.");
    expect(replacePassage(editor, "We won.", "We lost.")).toBe(false);
    const table = edit("| Tool | Cost |\n| --- | --- |\n| A | Tne |");
    expect(replacePassage(table.editor, "A | Tne", "A costs ten")).toBe(false);
    expect(table.now()).toContain("Tne");
    editor.setEditable(false);
    expect(replacePassage(editor, "Costs fell.", "Costs rose.")).toBe(false);
    expect(now()).toBe("Costs fell.");
  });
});
