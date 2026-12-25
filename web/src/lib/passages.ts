import { parseBlocks, parseInline, type Block, type Inline } from "./sectionMarkdown";

/**
 * Finds a passage that a check quotes, in a section's text. It compares the words as they show, without Markdown signs, so the
 * passage is still found after the editor has written the same text in its own form. The marks in the editor use the same words
 * (see lib/flagMarks.ts), so what is counted is what is marked.
 */
export class Words {
  text = "";
  /** The same characters, with the quote marks as they are in the source. */
  raw = "";
  /** The place of each character in the source, for a source that has places. */
  at: number[] = [];
  /** Nothing yet, or the last character is a space. */
  private open = true;
  /** Adds text. Any run of spaces and line breaks counts as one space, and curved quotes as straight ones. */
  add(text: string, from = 0) {
    for (let i = 0; i < text.length; i += 1) {
      const raw = /\s/.test(text[i]) ? " " : text[i];
      if (raw === " " && this.open) continue;
      this.open = raw === " ";
      this.raw += raw;
      this.text += raw.replace(/[‘’]/, "'").replace(/[“”]/, '"');
      this.at.push(from + i);
    }
  }
}

/** The reader knows only web links. The editor also makes links to an email address, say: of those, the words count. */
const wordsOfOtherLinks = (markdown: string) => markdown.replace(/(?<!\\)\[((?:\\.|[^[\]\\\n])+)\]\((?!https?:)[^()\s]+\)/g, "$1");
/** Inline Markdown, for its words. */
export const parseWords = (markdown: string): Inline[] => parseInline(wordsOfOtherLinks(markdown));

export const inlineText = (nodes: Inline[]): string => nodes.map((n) => (n.kind === "text" ? n.text : inlineText(n.children))).join("");
const blockText = (b: Block): string => {
  switch (b.kind) {
    case "ul": case "ol": return b.items.map((item) => item.map(blockText).join(" ")).join(" ");
    case "quote": return b.blocks.map(blockText).join(" ");
    case "table": return b.rows.map((r) => r.map((c) => inlineText(parseWords(c))).join(" ")).join(" ");
    default: return inlineText(parseWords(b.text));
  }
};
/** Text as one line of words, with its own quote marks when `raw` is set. */
export const tidy = (text: string, raw = false) => { const w = new Words(); w.add(text); return (raw ? w.raw : w.text).trim(); };

const wordsIn = (markdown: string, raw = false) => tidy(parseBlocks(markdown).map(blockText).join(" "), raw);
/** A quoted passage as people read it: without Markdown signs, also those that lost their other half, and with its own quote marks. */
export const shownWords = (passage: string) => {
  // An escaped sign is a real character of the text, so it is kept apart from the signs that go.
  const kept = keepYear(passage).replace(/\\([*~])/g, (_, sign) => (sign === "*" ? "\uE000" : "\uE001"));
  return wordsIn(kept, true).replace(/\*\*|~~/g, "").replace(/\uE000/g, "*").replace(/\uE001/g, "~");
};

// Each check asks for the words of the same text several times while the writer types.
const known = new Map<string, string>();
/** The words of a Markdown text as they show. */
export function wordsOf(markdown: string): string {
  let words = known.get(markdown);
  if (words === undefined) {
    words = wordsIn(markdown);
    if (known.size > 100) known.clear();
    known.set(markdown, words);
  }
  return words;
}

/** For a passage cut in the middle of a bold phrase or a table row: without the signs that lost their other half. */
export const stripSigns = (passage: string) => passage.replace(/\*+|~~|<\/?(?:u|em|strong|s)>/g, "").replace(/\|/g, " ");
/** "2026. Then" is a year, not the start of a list: without this, the year would not be looked for. */
export const keepYear = (passage: string) => passage.replace(/^(\s*\d{3,})([.)])/, "$1\\$2");

/** How a passage was read when it was found: as one line, without the list or quote it is in, or without half signs too. */
export type Reading = "line" | "block" | "bare";
/** The words to look for, best first. */
const readings = (passage: string): [Reading, string][] => [
  ["line", tidy(inlineText(parseWords(passage)))],
  ["block", wordsOf(keepYear(passage))],
  ["bare", wordsOf(stripSigns(keepYear(passage)))],
];

/** Every place of a passage in the words of a text, first to last. */
export function findPassage(words: string, passage: string): { from: number; to: number; reading: Reading }[] {
  for (const [reading, look] of readings(passage)) {
    if (!look) continue;
    const found = [];
    for (let i = words.indexOf(look); i >= 0; i = words.indexOf(look, i + 1)) found.push({ from: i, to: i + look.length, reading });
    if (found.length > 0) return found;
  }
  return [];
}

/** How often a passage is in a Markdown text. */
export const timesIn = (markdown: string, passage: string): number => findPassage(wordsOf(markdown), passage).length;
