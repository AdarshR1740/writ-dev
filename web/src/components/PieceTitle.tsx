import { type ReactNode, type RefObject } from "react";
import { LockedError, withShortLock } from "../lib/locks";
import { supabase } from "../lib/supabase";
import { must } from "../lib/useLoad";
import { OUTLINE_LOCKED } from "../lib/useOutlineAutosave";
import { type Piece } from "../lib/types";
import { EditInPlace } from "./EditInPlace";

/** The piece's title, and its keyword, at the top of its page. Both can be changed there while the outline is being written. */
export function PieceTitle({ piece, editable, asksKeyword, onSaved, saving, children }: {
  piece: Piece;
  editable: boolean;
  /** The format asks for a keyword, so one can be added. */
  asksKeyword: boolean;
  /** Reloads the piece. The old text would show for a moment if the box closed before this is done. */
  onSaved: () => Promise<unknown>;
  /** The save that is running, or null. What would take the text box away waits for it, so that a failure is still seen. */
  saving: RefObject<Promise<void> | null>;
  /** The buttons at the end of the title's line. */
  children: ReactNode;
}) {
  const keyword = piece.primary_keyword?.trim() ?? "";
  function save(patch: { title?: string; primary_keyword?: string }) {
    const run = write(patch).finally(() => { if (saving.current === run) saving.current = null; });
    saving.current = run;
    return run;
  }
  async function write(patch: { title?: string; primary_keyword?: string }) {
    try {
      // The title and the keyword belong to the outline's lock. The last condition stops a tab that does not know the outline was confirmed.
      const rows = must<{ id: string }[]>(await withShortLock(piece.id, "outline", async () =>
        await supabase.from("pieces").update(patch).eq("id", piece.id).is("outline_confirmed_at", null).select("id")));
      if (rows.length === 0) throw new Error("Not saved: the outline is confirmed. Reload the page to see it.");
    } catch (e) {
      throw e instanceof LockedError ? new Error(OUTLINE_LOCKED) : e;
    }
    await onSaved();
  }

  return (
    <>
      <div className="row" style={{ alignItems: "flex-start" }}>
        {editable ? (
          <EditInPlace className="edit-title" value={piece.title} label="Title" maxLength={160} required onSave={(title) => save({ title })}>
            {(edit) => <><h1>{piece.title}</h1><button type="button" className="btn btn-small" onClick={edit}>Edit title</button></>}
          </EditInPlace>
        ) : <h1 style={{ flex: 1 }}>{piece.title}</h1>}
        <div className="row" style={{ gap: 6 }}>{children}</div>
      </div>
      {editable && (asksKeyword || keyword) && (
        <EditInPlace value={keyword} label="Primary keyword" maxLength={120} placeholder="The phrase people search for" onSave={(k) => save({ primary_keyword: k })}>
          {(edit) => (
            <button type="button" className="btn btn-small keyword-button" onClick={edit}>
              {keyword ? <span><span className="sr-only">Edit the keyword: </span><span className="muted" aria-hidden="true">Keyword</span> <strong>{keyword}</strong> <span className="muted" aria-hidden="true">✎</span></span> : "Add a keyword"}
            </button>
          )}
        </EditInPlace>
      )}
    </>
  );
}
