import { parseBlocks, parseInline, type Block, type Inline } from "./sectionMarkdown";

/**
 * Finds a passage that a check quotes, in a section's text. It compares the words as they show, without Markdown signs, so the
 * passage is still found after the editor has written the same text in its own form. The marks in the editor use the same words
 * (see lib/flagMarks.ts), so what is counted is what is marked.
 */
export class Words {
  text = "";
  /** The place of each character in the source, for a source that has places. */
  at: number[] = [];
  /** Adds text. Any run of spaces and line breaks counts as one space, and curved quotes as straight ones. */
  add(text: string, from = 0) {
    for (let i = 0; i < text.length; i += 1) {
      const c = /\s/.test(text[i]) ? " " : text[i].replace(/[‘’]/, "'").replace(/[“”]/, '"');
      if (c === " " && (!this.text || this.text.endsWith(" "))) continue;
      this.text += c;
      this.at.push(from + i);
    }
  }
}

const inlineText = (nodes: Inline[]): string => nodes.map((n) => (n.kind === "text" ? n.text : inlineText(n.children))).join("");
const blockText = (b: Block): string => {
  switch (b.kind) {
    case "ul": case "ol": return b.items.map((item) => item.map(blockText).join(" ")).join(" ");
    case "quote": return b.blocks.map(blockText).join(" ");
    case "table": return b.rows.map((r) => r.map((c) => inlineText(parseInline(c))).join(" ")).join(" ");
    default: return inlineText(parseInline(b.text));
  }
};
const tidy = (text: string) => { const w = new Words(); w.add(text); return w.text.trim(); };

// Each check asks for the words of the same text several times while the writer types.
const known = new Map<string, string>();
/** The words of a Markdown text as they show. */
export function wordsOf(markdown: string): string {
  let words = known.get(markdown);
  if (words === undefined) {
    words = tidy(parseBlocks(markdown).map(blockText).join(" "));
    if (known.size > 100) known.clear();
    known.set(markdown, words);
  }
  return words;
}

/** For a passage cut in the middle of a bold phrase or a table row: without the signs that lost their other half. */
const stripSigns = (passage: string) => passage.replace(/\*+|~~|<\/?(?:u|em|strong|s)>/g, "").replace(/\|/g, " ");
/** "2026. Then" is a year, not the start of a list: without this, the year would not be looked for. */
const keepYear = (passage: string) => passage.replace(/^(\s*\d{3,})([.)])/, "$1\\$2");

/** The words to look for, best first. */
const readings = (passage: string): string[] => [...new Set([
  tidy(inlineText(parseInline(passage))),
  wordsOf(keepYear(passage)),
  wordsOf(stripSigns(keepYear(passage))),
])].filter(Boolean);

/** Every place of a passage in the words of a text, first to last. */
export function findPassage(words: string, passage: string): { from: number; to: number }[] {
  for (const reading of readings(passage)) {
    const found = [];
    for (let i = words.indexOf(reading); i >= 0; i = words.indexOf(reading, i + 1)) found.push({ from: i, to: i + reading.length });
    if (found.length > 0) return found;
  }
  return [];
}

/** How often a passage is in a Markdown text. */
export const timesIn = (markdown: string, passage: string): number => findPassage(wordsOf(markdown), passage).length;
