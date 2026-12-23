import { Extension, type Editor } from "@tiptap/react";
import { closeHistory } from "@tiptap/pm/history";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

/**
 * Find and replace in the section editor. The search lives in the editor's own state, so the matches follow every edit.
 * Matches are only highlighted on screen: the text, and what is saved, never holds them.
 */
interface Match { from: number; to: number }
interface Find {
  query: string;
  matches: Match[];
  /** Where the search has got to: the current match is the first one from here on, or the first of all. */
  at: number;
  /** Goes up each time the box is opened or asked for again, so it takes the focus. */
  opened: number;
}

const key = new PluginKey<Find | null>("findReplace");

/** Every match in the text, ignoring case. Formatting inside a match doesn't matter; a match never spans two blocks. */
function matchesIn(doc: Node, query: string): Match[] {
  if (!query) return [];
  const pattern = new RegExp(query.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&"), "giu");
  const found: Match[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    // A line break stands as one character, so a place in this string is a place in the block.
    const text = node.textBetween(0, node.content.size, "", "\ufffc");
    for (const m of text.matchAll(pattern)) found.push({ from: pos + 1 + m.index, to: pos + 1 + m.index + m[0].length });
    return false;
  });
  return found;
}

function currentIndex(find: Find): number {
  return Math.max(0, find.matches.findIndex((m) => m.from >= find.at));
}

export const FindReplace = Extension.create({
  name: "findReplace",
  addProseMirrorPlugins: () => [
    new Plugin<Find | null>({
      key,
      state: {
        init: () => null,
        apply(tr, old) {
          const meta = tr.getMeta(key) as Partial<Find> | null | undefined;
          if (meta === null) return null;
          if (!meta && (!old || !tr.docChanged)) return old;
          const query = meta?.query ?? old?.query ?? "";
          const at = meta?.at ?? tr.mapping.map(old?.at ?? 0);
          const same = old && !tr.docChanged && query === old.query;
          return { query, at, opened: meta?.opened ?? old?.opened ?? 0, matches: same ? old.matches : matchesIn(tr.doc, query) };
        },
      },
      props: {
        decorations(state) {
          const find = key.getState(state);
          if (!find?.matches.length) return null;
          const current = currentIndex(find);
          return DecorationSet.create(state.doc, find.matches.map((m, i) => Decoration.inline(m.from, m.to, { class: i === current ? "find-match current" : "find-match" })));
        },
      },
    }),
  ],
});

/** What the box shows, or null when it is closed. `current` counts from 1. */
export function findStatus(editor: Editor): { query: string; total: number; current: number; opened: number } | null {
  const find = key.getState(editor.state);
  return find ? { query: find.query, total: find.matches.length, current: find.matches.length ? currentIndex(find) + 1 : 0, opened: find.opened } : null;
}

function send(editor: Editor, find: Partial<Find> | null, tr: Transaction = editor.state.tr) {
  editor.view.dispatch(tr.setMeta(key, find));
}

/** Brings the current match to the middle of the screen, clear of the toolbar and the box. */
function reveal(editor: Editor) {
  editor.view.dom.querySelector(".find-match.current")?.scrollIntoView?.({ block: "center" });
}

/** Opens the box, searching for the selected words if there are any. `keep` leaves an open search as it is. */
export function openFind(editor: Editor, keep = false) {
  const { from, to, $from, $to } = editor.state.selection;
  const old = key.getState(editor.state);
  const selected = !keep && $from.parent.isTextblock && $from.sameParent($to) ? editor.state.doc.textBetween(from, to) : "";
  send(editor, { opened: (old?.opened ?? 0) + 1, ...(selected ? { query: selected, at: from } : old ? {} : { query: "", at: from }) });
}

/** Closes the box and its highlights. `select` puts the cursor back in the text, on the current match. */
export function closeFind(editor: Editor, select = false) {
  const find = key.getState(editor.state);
  if (!find) return;
  const match = find.matches[currentIndex(find)];
  send(editor, null);
  if (!select) return;
  if (match) editor.chain().setTextSelection(match).focus().run();
  else editor.commands.focus();
}

export function setFindQuery(editor: Editor, query: string) {
  send(editor, { query });
  reveal(editor);
}

/** Goes to the next match (1) or the one before (-1), around the ends. */
export function stepFind(editor: Editor, step: 1 | -1) {
  const find = key.getState(editor.state);
  if (!find?.matches.length) return;
  const count = find.matches.length;
  send(editor, { at: find.matches[(currentIndex(find) + step + count) % count].from });
  reveal(editor);
}

/** Puts `text` in place of a match, with the formatting and link of the match's first letter. */
function put(tr: Transaction, { from, to }: Match, text: string) {
  if (text) tr.replaceWith(from, to, tr.doc.type.schema.text(text, tr.doc.resolve(from).nodeAfter?.marks));
  else tr.delete(from, to);
}

/** Replaces the current match and moves on to the next. */
export function replaceCurrent(editor: Editor, text: string) {
  const find = key.getState(editor.state);
  if (!find?.matches.length || !editor.isEditable) return;
  const match = find.matches[currentIndex(find)];
  // Each replacement is its own step to undo, apart from any typing just before it.
  const tr = closeHistory(editor.state.tr);
  put(tr, match, text);
  send(editor, { at: match.from + text.length }, tr);
  reveal(editor);
}

/** Replaces every match in one step, so one undo brings them all back. Says how many it replaced. */
export function replaceAll(editor: Editor, text: string): number {
  const find = key.getState(editor.state);
  if (!find?.matches.length || !editor.isEditable) return 0;
  const tr = closeHistory(editor.state.tr);
  // From the last to the first, so the places of the ones still to do don't move.
  for (const match of [...find.matches].reverse()) put(tr, match, text);
  send(editor, {}, tr);
  return find.matches.length;
}
