import { useEffect, useRef, useState } from "react";
import { errorMessage, supabase } from "../../lib/supabase";
import { must } from "../../lib/useLoad";
import { type Section } from "../../lib/types";
import { isDeleting } from "../../lib/deleting";
import { type useEditLock } from "../../lib/locks";

export const SECTION_LOCKED = "Someone else is editing this section. Take over from the banner to save your changes.";
const SECTION_CHANGED = "This section changed while you were editing. Choose which version to keep in the banner above the text.";

/** What the database holds for a section's text. `content_rev` goes up by one each time the text changes. */
export type SavedText = Pick<Section, "content" | "content_rev">;

/** The text being written in one section: saved by itself a moment after typing stops, and on request with `flush`. */
export function useSectionText({ section, written, lock, onSaved, onError }: {
  section: Section;
  written: boolean;
  lock: ReturnType<typeof useEditLock>;
  /** Told what the database now holds, so the text is right when the section is opened again. */
  onSaved: (saved: SavedText) => void;
  onError: (message: string) => void;
}) {
  const [text, showText] = useState(section.content);
  const [savedText, showSaved] = useState(section.content);
  const [saving, setSaving] = useState(false);
  // Someone saved different text while this tab was open (the server's version is kept here): the writer chooses which to keep.
  const [conflict, showConflict] = useState<string | null>(null);
  // The same three as of now, for a save that runs after the screen was last drawn.
  const now = useRef({ text, savedText, conflict, rev: section.content_rev });
  const setText = (value: string) => { now.current.text = value; showText(value); };
  const setConflict = (value: string | null) => { now.current.conflict = value; showConflict(value); };
  const markSaved = (content: string, rev: number) => {
    now.current.savedText = content;
    now.current.rev = rev;
    showSaved(content);
    onSaved({ content, content_rev: rev });
  };

  // Only one write at a time: each one waits for the one before it to end.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  function inTurn<T>(run: () => Promise<T>): Promise<T> {
    const mine = queue.current.then(run);
    queue.current = mine.catch(() => {});
    return mine;
  }

  async function saveNow() {
    const { text: mine, savedText: before } = now.current;
    if (mine === before || isDeleting(section.piece_id)) return;
    if (now.current.conflict !== null) throw new Error(SECTION_CHANGED);
    // Someone else may have taken the section since the last edit: then nothing is saved, and the banner says why.
    if (!(await lock.ensure())) throw new Error(SECTION_LOCKED);
    if (isDeleting(section.piece_id)) return;
    const { data: server } = await supabase.from("piece_sections").select("content, content_rev").eq("id", section.id).single<SavedText>();
    if (server && server.content === mine) return markSaved(mine, server.content_rev);
    if (server && server.content !== before) { setConflict(server.content); throw new Error(SECTION_CHANGED); }
    setSaving(true);
    try {
      const rows = must<Partial<SavedText>[]>(await supabase.from("piece_sections").update({ content: mine }).eq("id", section.id).select("content_rev"));
      if (rows.length === 0) throw new Error("This section could not be saved. It may have been deleted. Copy your text, then reload the page.");
      markSaved(mine, rows[0].content_rev ?? now.current.rev + 1);
    } finally {
      setSaving(false);
    }
  }

  /** Saves the text as it is now, once. Throws with the reason when it can't be saved. */
  const save = () => inTurn(saveNow);

  /** Saves what is on screen, and goes on until nothing is unsaved. Throws with the reason when it can't be saved. */
  async function flush() {
    // Letters typed while a save was under way need one more.
    do await save();
    while (now.current.text !== now.current.savedText && !isDeleting(section.piece_id));
  }

  useEffect(() => {
    if (text !== savedText && !written) void lock.ensure();
  }, [text]);

  // Autosave a moment after typing stops.
  useEffect(() => {
    if (text === savedText || lock.other || conflict !== null) return;
    const timer = window.setTimeout(() => {
      inTurn(saveNow).catch((e) => {
        // The banners above the text already say these two.
        const why = errorMessage(e);
        if (why !== SECTION_LOCKED && why !== SECTION_CHANGED && !isDeleting(section.piece_id)) onError(why);
      });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [text, savedText, section.id, lock.other, conflict]);

  /** Empties the section. `write` does it in the database, and returns the row's new `content_rev`. */
  const clear = (write: () => Promise<number | undefined>) => inTurn(async () => {
    const rev = await write();
    setText("");
    setConflict(null);
    markSaved("", rev ?? now.current.rev + 1);
  });
  /** Someone else saved another version: show it, or keep the one on screen (it is then saved over theirs). */
  const takeTheirs = () => {
    if (conflict === null) return;
    setText(conflict);
    keepMine();
  };
  const keepMine = () => {
    if (conflict === null) return;
    now.current.savedText = conflict;
    showSaved(conflict);
    setConflict(null);
  };

  return { text, setText, unsaved: text !== savedText, saving, conflict, takeTheirs, keepMine, save, flush, clear, inTurn };
}
