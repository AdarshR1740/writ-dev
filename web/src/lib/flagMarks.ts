import { Extension, type Editor } from "@tiptap/react";
import { closeHistory } from "@tiptap/pm/history";
import { Fragment, Node, Slice, type Mark as Format } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { findPassage, inlineText, keepYear, parseWords, stripSigns, tidy, Words } from "./passages";
import { parseBlocks, type Block, type Inline } from "./sectionMarkdown";

/**
 * The marks under the passages that the checks found. They are drawn over the text and are no part of it: nothing about them is
 * saved, copied or exported, and showing them is not an edit. After each edit the passages are looked up again, so a mark moves
 * with its words and goes away when they change.
 */
export interface FlagMark {
  /** Names the flag, for "Show in text". */
  id: string;
  kind: "grammar" | "fact" | "prose";
  passage: string;
  /** The tooltip. */
  tip: string;
}
interface Range { from: number; to: number }
interface Marks {
  marks: FlagMark[];
  places: (Range & { mark: FlagMark })[];
  /** The mark that "Show in text" went to. */
  shown: string | null;
}

const key = new PluginKey<Marks>("flagMarks");

/** The words of the editor's document as they show, each with its place in it. */
export function wordsOfDoc(doc: Node): Words {
  const words = new Words();
  doc.descendants((node, pos) => {
    // A space between two blocks, and for a line break.
    if (node.isText) words.add(node.text!, pos);
    else if (node.isTextblock || node.isLeaf) words.add(" ", pos);
    return true;
  });
  return words;
}

function placesOf(doc: Node, marks: FlagMark[]): Marks["places"] {
  if (marks.length === 0) return [];
  const words = wordsOfDoc(doc);
  return marks.flatMap((mark) => {
    const [first] = findPassage(words.text, mark.passage);
    return first ? [{ from: words.at[first.from], to: words.at[first.to - 1] + 1, mark }] : [];
  });
}

export const FlagMarks = Extension.create({
  name: "flagMarks",
  addProseMirrorPlugins: () => [
    new Plugin<Marks>({
      key,
      state: {
        init: () => ({ marks: [], places: [], shown: null }),
        apply(tr, old) {
          const meta = tr.getMeta(key) as Partial<Pick<Marks, "marks" | "shown">> | undefined;
          if (!meta && !tr.docChanged) return old;
          const marks = meta?.marks ?? old.marks;
          return {
            marks,
            places: tr.docChanged || meta?.marks ? placesOf(tr.doc, marks) : old.places,
            shown: tr.docChanged ? null : meta?.shown !== undefined ? meta.shown : old.shown,
          };
        },
      },
      props: {
        decorations(state) {
          const { places, shown } = key.getState(state)!;
          if (places.length === 0) return null;
          // Cut where a mark begins or ends, so that words with two marks have both, and both tooltips.
          const cuts = [...new Set(places.flatMap((p) => [p.from, p.to]))].sort((a, b) => a - b);
          return DecorationSet.create(state.doc, cuts.slice(1).flatMap((to, i) => {
            const on = places.filter((p) => p.from <= cuts[i] && p.to >= to).map((p) => p.mark);
            if (on.length === 0) return [];
            const kinds = [...new Set(on.map((m) => m.kind))].join(" ");
            return [Decoration.inline(cuts[i], to, { class: `flag-mark ${kinds}${on.some((m) => m.id === shown) ? " shown" : ""}`, title: on.map((m) => m.tip).join("\n") })];
          }));
        },
      },
    }),
  ],
});

/** Marks these passages, in place of the ones marked before. */
export function setFlagMarks(editor: Editor, marks: FlagMark[]) {
  if (marks.length === 0 && key.getState(editor.state)!.marks.length === 0) return;
  editor.view.dispatch(editor.state.tr.setMeta(key, { marks }));
}

/** Makes one mark stronger and brings it to the middle of the window. The text and the selection stay as they are. */
export function showFlag(editor: Editor, id: string) {
  editor.view.dispatch(editor.state.tr.setMeta(key, { shown: id }));
  editor.view.dom.querySelector(".flag-mark.shown")?.scrollIntoView?.({ block: "center" });
}

const FORMATS = { strong: "bold", em: "italic", u: "underline", s: "strike" } as const;
/** Inline Markdown as the editor's own pieces of text. */
function inlineNodes(schema: Node["type"]["schema"], nodes: Inline[], formats: readonly Format[] = []): Node[] {
  return nodes.flatMap((n) => {
    if (n.kind === "text") return n.text ? [schema.text(n.text, formats)] : [];
    const format = n.kind === "link" ? schema.marks.link.create({ href: n.url }) : schema.marks[FORMATS[n.kind]].create();
    return inlineNodes(schema, n.children, format.addToSet(formats));
  });
}

/** A passage that is one line of text, with what holds it: "ul ul p" for an item in a list in a list. Null when it is more. */
function oneLine(markdown: string): { holds: string; text: string } | null {
  let blocks: Block[] = parseBlocks(keepYear(markdown));
  let holds = "";
  while (blocks.length === 1) {
    const [b] = blocks;
    holds += `${b.kind} `;
    if (b.kind === "table") return null;
    if ("text" in b) return { holds, text: b.text };
    if ("items" in b && b.items.length !== 1) return null;
    blocks = "items" in b ? b.items[0] : b.blocks;
  }
  return null;
}

const formatsIn = (nodes: Inline[]): string[] => nodes.flatMap((n) => (n.kind === "text" ? [] : [n.kind === "link" ? "link" : FORMATS[n.kind], ...formatsIn(n.children)]));
/** The cells of one table row, or null when it is not one. */
const cellsOf = (markdown: string): string[] | null => {
  const row = markdown.trim();
  return row.includes("\n") || !/(?<!\\)\|/.test(row) ? null : row.replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/);
};

/**
 * Puts `replacement` (Markdown) in place of a passage, at its first place, as one step to undo. What is around the passage stays
 * as it is. Says whether it could: not when the passage is gone, or covers table cells that the replacement does not match.
 */
export function replacePassage(editor: Editor, passage: string, replacement: string): boolean {
  if (!editor.isEditable) return false;
  const { doc, schema } = editor.state;
  const words = wordsOfDoc(doc);
  const all = findPassage(words.text, passage);
  if (all.length === 0) return false;
  const tr = closeHistory(editor.state.tr);
  const [found] = all;
  const from = words.at[found.from];
  const to = words.at[found.to - 1] + 1;
  /** The lines of text that the passage covers, each as a range of the words. */
  const lines: Range[] = [];
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return;
    const within = words.at.map((at, i) => (i >= found.from && i < found.to && at > pos && at < pos + node.nodeSize - 1 ? i : -1)).filter((i) => i >= 0);
    if (within.length > 0) lines.push({ from: within[0], to: within[within.length - 1] + 1 });
  });

  const before = oneLine(passage);
  const after = oneLine(replacement);
  const bare = found.reading === "bare";
  if (lines.length === 1 && (!replacement.trim() || (after && after.holds === before?.holds))) {
    // Read in the same way as the passage was.
    changeLine(found, !after || found.reading === "line" ? replacement : after.text, before?.text ?? passage);
  } else if (inTable(from) || inTable(to)) {
    const old = cellsOf(passage);
    const next = cellsOf(replacement);
    const filled = (cells: string[]) => cells.filter((c) => c.trim());
    if (!old || !next || old.length !== next.length || filled(old).length !== lines.length || filled(next).length !== lines.length) return false;
    // From the last to the first, so the places of the ones still to do don't move. A cell that stays the same is not touched.
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      if (filled(next)[i].trim() !== filled(old)[i].trim()) changeLine(lines[i], filled(next)[i], filled(old)[i], [lines[i]]);
    }
  } else {
    tr.replaceRange(from, to, Slice.maxOpen(Fragment.from(Node.fromJSON(schema, editor.markdown!.parse(keepYear(replacement))).content)));
  }
  editor.view.dispatch(tr);
  return true;

  function inTable(pos: number) {
    const at = doc.resolve(pos);
    for (let d = at.depth; d > 0; d -= 1) if (at.node(d).type.name === "table") return true;
    return false;
  }

  /** Changes words inside one line of text. `old` is their Markdown as the check saw it, and `places` is where they can be. */
  function changeLine(range: Range, markdown: string, old: string, places: Range[] = all) {
    const nodes = parseWords(bare ? stripSigns(markdown) : markdown);
    if (nodes.every((n) => n.kind === "text")) return changeWords(range, tidy(inlineText(nodes), true), places);
    const [a, b] = [words.at[range.from], words.at[range.to - 1] + 1];
    // Formatting around the passage, which the check did not write, goes on through the new words.
    const seen = formatsIn(parseWords(old));
    let around: readonly Format[] | null = null;
    doc.nodesBetween(a, b, (n) => { if (n.isText) around = around ? around.filter((f) => f.isInSet(n.marks)) : n.marks; });
    tr.replaceWith(a, b, inlineNodes(schema, nodes, ((around ?? []) as Format[]).filter((f) => !seen.includes(f.type.name))));
  }

  /** Plain words: only the letters that differ change, so formatting and links inside the passage stay. */
  function changeWords(range: Range, next: string, places: Range[]) {
    const old = words.raw.slice(range.from, range.to);
    if (old === next) return dropSpaces(places);
    const short = Math.min(old.length, next.length);
    let start = 0;
    while (start < short && old[start] === next[start]) start += 1;
    let end = 0;
    while (end < short - start && old[old.length - 1 - end] === next[next.length - 1 - end]) end += 1;
    const last = words.at[range.to - 1] + 1;
    const a = start < old.length ? words.at[range.from + start] : last;
    const b = end > 0 ? words.at[range.to - end] : last;
    const middle = next.slice(start, next.length - end);
    const at = doc.resolve(a);
    if (middle) tr.replaceWith(a, b, schema.text(middle, a < b ? at.nodeAfter?.marks : at.marks()));
    else if (a < b) tr.delete(a, b);
  }

  /** The words are the same, so the change is a double space: it goes, at the first of these places that has one. */
  function dropSpaces(places: Range[]) {
    for (const place of places) {
      const extra: Range[] = [];
      for (let i = place.from; i < place.to - 1; i += 1) {
        const run = { from: words.at[i] + 1, to: words.at[i + 1] };
        if (words.raw[i] === " " && run.from < run.to && doc.resolve(run.from).sameParent(doc.resolve(run.to))) extra.push(run);
      }
      for (const run of extra.reverse()) tr.delete(run.from, run.to);
      if (extra.length > 0) return;
    }
  }
}
