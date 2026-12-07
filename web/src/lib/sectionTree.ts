import { countWords } from "./wordCount";
import { type Section } from "./types";

/** The sub-headings that go with a main heading when it is deleted (none for a sub-heading). */
export function subHeadingsOf(all: Section[], s: Section): Section[] {
  const sorted = [...all].sort((a, b) => a.position - b.position);
  const at = sorted.findIndex((x) => x.id === s.id);
  const subs: Section[] = [];
  if (s.level === 2) {
    for (let i = at + 1; i < sorted.length && sorted[i].level === 3; i++) subs.push(sorted[i]);
  }
  return subs;
}

/** Deleting this section (with its sub-headings) would leave the piece with nothing. */
export const coversAll = (all: Section[], s: Section) => 1 + subHeadingsOf(all, s).length >= all.length;

/** What deleting a section removes, in words, for the confirmation. */
export function removedWith(all: Section[], s: Section): string {
  const subs = subHeadingsOf(all, s);
  const words = [s, ...subs].reduce((n, x) => n + countWords(x.content), 0);
  const what = subs.length > 0 ? `"${s.heading}" and its ${subs.length} ${subs.length === 1 ? "sub-heading" : "sub-headings"}` : `"${s.heading}"`;
  return `${what} will be removed from the piece, with ${words} ${words === 1 ? "word" : "words"} of text, its talking points and its research. The other sections stay and are renumbered. To get a section back you would have to add it again in the outline.`;
}
