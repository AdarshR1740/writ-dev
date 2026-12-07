import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { errorMessage, supabase } from "../lib/supabase";
import { isEditorRole } from "../lib/roles";
import { deletePieceById, otherHolders, versionNote, type LockRow } from "../lib/deletePiece";
import { markDeleting, unmarkDeleting } from "../lib/deleting";
import { CLIENT_ID } from "../lib/clientId";
import { must, useLoad } from "../lib/useLoad";
import { useCompany } from "../lib/session";
import type { Piece } from "../lib/types";
import { ErrorText, Modal } from "./ui";

/**
 * The "…" menu in the piece header, on every step of the workflow. It holds the red Delete item, shown only to editors
 * (the database allows only editors to delete a piece). Deleting needs a ticked box.
 */
export function PieceMenu({ piece }: { piece: Piece }) {
  const company = useCompany();
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  if (!isEditorRole(company.role)) return null;
  return (
    <>
      <span className="more-menu" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setMenuOpen(false); }}
        onKeyDown={(e) => { if (e.key === "Escape") setMenuOpen(false); }}>
        <button type="button" className="btn btn-quiet btn-small" aria-haspopup="menu" aria-expanded={menuOpen}
          aria-label="More actions" title="More actions" onClick={() => setMenuOpen((o) => !o)}>…</button>
        {menuOpen && (
          <div className="more-menu-list" role="menu">
            <button type="button" role="menuitem" className="btn btn-quiet btn-small btn-danger" onMouseDown={(e) => e.preventDefault()}
              onClick={() => { setMenuOpen(false); setConfirming(true); }}>Delete piece…</button>
          </div>
        )}
      </span>
      {confirming && <DeleteDialog piece={piece} onClose={() => setConfirming(false)} />}
    </>
  );
}

function DeleteDialog({ piece, onClose }: { piece: Piece; onClose: () => void }) {
  const navigate = useNavigate();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Someone else editing the outline or a section would lose unsaved work, so their live lock blocks the delete.
  const { data: locks } = useLoad(async () => must<LockRow[]>(await supabase.from("edit_locks")
    .select("holder_client, holder_label, expires_at").eq("piece_id", piece.id).gt("expires_at", new Date().toISOString())), [piece.id]);
  const holders = locks ? otherHolders(locks, CLIENT_ID, new Date()) : [];
  const note = versionNote(piece.version, piece.revised_by);
  const close = () => { if (!busy) onClose(); };
  return (
    <Modal title={`Delete ${piece.code} v${piece.version}?`} onClose={close}>
      <div className="stack" style={{ gap: 14 }}>
        <p><strong>{piece.title}</strong></p>
        <p>
          This removes the piece with its contract, research, outline, text, conversations and version history. Links to
          other pieces (for example "Split from" and "Revised") are removed. Other pieces, your sources and your cards stay.
        </p>
        {note && <p className="small">{note}</p>}
        {holders.length > 0 && <p className="notice small">{holders.join(", ")} {holders.length === 1 ? "is" : "are"} editing this piece right now. Deleting it now would lose unsaved work. Wait until they finish.</p>}
        <p className="small muted">This can't be undone.</p>
        <label className="check-label small">
          <input type="checkbox" checked={sure} disabled={busy} onChange={(e) => setSure(e.target.checked)} />
          <span>I understand this piece will be deleted for good.</span>
        </label>
        <ErrorText>{error}</ErrorText>
        <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="btn" disabled={busy} onClick={close} autoFocus>Cancel</button>
          <button type="button" className="btn btn-danger" disabled={!sure || busy || !locks || holders.length > 0} onClick={async () => {
            setBusy(true);
            setError(null);
            markDeleting(piece.id);
            try {
              await deletePieceById(supabase, piece.id);
              navigate("/pieces", { replace: true });
            } catch (e) {
              unmarkDeleting(piece.id);
              setError(errorMessage(e));
              setBusy(false);
            }
          }}>{busy ? "Deleting…" : "Delete piece"}</button>
        </div>
      </div>
    </Modal>
  );
}
