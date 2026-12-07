import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { errorMessage, supabase } from "./supabase";
import { type Section } from "./types";
import { blankMainWithSubs, type Draft } from "./outlineRows";
import { outlineSig, savable, savedOutlineSig } from "./outlineDraft";
import { isDeleting } from "./deleting";
import { type useEditLock } from "./locks";

/**
 * Saves the outline editor's draft. Edits are saved by themselves a moment after the writer stops typing. The draft is left
 * as it is (not reloaded from the server) so nothing typed while a save runs is lost.
 */
export function useOutlineAutosave(o: {
  pieceId: string;
  /** What is saved now. */
  data: { sections: Section[] } | null | undefined;
  draft: Draft[] | null;
  confirmed: boolean;
  /** An AI action is running: nothing is saved until it ends. */
  busy: boolean;
  lock: ReturnType<typeof useEditLock>;
  /** Holds the data that was current when a change was made, so the draft is refreshed from the data that arrives next. */
  resync: MutableRefObject<unknown>;
  reload: () => Promise<unknown>;
  setActionError: (message: string) => void;
}) {
  const { pieceId, data, draft, confirmed, busy, lock, resync, reload, setActionError } = o;
  const [saveState, setSaveState] = useState<"idle" | "saving" | "error">("idle");
  // Someone saved a different outline while this tab was open: the writer chooses which one to keep.
  const [conflict, setConflict] = useState(false);
  const forceSave = useRef(false);
  // The outline as it was when a save last failed: it isn't tried again until the writer changes something.
  const failedSig = useRef<string | null>(null);

  useEffect(() => {
    if (!data || !draft || confirmed || saveState === "saving" || busy || blankMainWithSubs(draft) || lock.other || conflict) return;
    const sig = outlineSig(draft);
    // Nothing left to save: a "keep my version" choice is spent.
    if (sig === outlineSig(data.sections)) forceSave.current = false;
    if (sig === outlineSig(data.sections) || sig === failedSig.current) return;
    const t = window.setTimeout(async () => {
      if (isDeleting(pieceId)) return;
      // Someone else may have taken the outline since the last edit: then nothing is saved, and the banner says why.
      if (!(await lock.ensure())) { forceSave.current = false; return; }
      if (isDeleting(pieceId)) return;
      // Is what is saved still what this tab loaded? If not, someone saved in between and this tab must not overwrite it unasked.
      if (!forceSave.current) {
        const saved = await savedOutlineSig(pieceId);
        if (saved !== null && saved !== outlineSig(data.sections)) { setConflict(true); return; }
      }
      forceSave.current = false;
      setSaveState("saving");
      try {
        const { error: err } = await supabase.rpc("save_outline", { target_piece: pieceId, sections: savable(draft) });
        if (err) throw err;
        failedSig.current = null;
        await reload();
        setSaveState("idle");
      } catch (e) {
        failedSig.current = sig;
        if (isDeleting(pieceId)) { setSaveState("idle"); return; }
        setActionError(errorMessage(e));
        setSaveState("error");
      }
    }, 1200);
    return () => window.clearTimeout(t);
  }, [draft, data, confirmed, saveState, busy, lock.other, conflict]);

  /** Saves a list now (for the AI actions), waiting its turn behind the lock. The automatic save pauses while this runs. */
  async function save(list: Draft[] = draft as Draft[]) {
    if (!(await lock.ensure())) throw new Error("Someone else is editing the outline. Take over from the banner to save your changes.");
    if (blankMainWithSubs(list)) throw new Error("Give the main heading above the sub-headings a name first (or remove it).");
    // While this runs, the automatic save waits, so the two never write at once.
    setSaveState("saving");
    try {
      const { error: err } = await supabase.rpc("save_outline", { target_piece: pieceId, sections: savable(list) });
      if (err) throw err;
      failedSig.current = null;
      resync.current = data;
      await reload();
    } finally {
      setSaveState("idle");
    }
  }

  /** "Keep my version": the next save goes over the one someone else made. */
  const keepMine = () => { forceSave.current = true; setConflict(false); };

  return { saveState, conflict, setConflict, keepMine, save };
}
