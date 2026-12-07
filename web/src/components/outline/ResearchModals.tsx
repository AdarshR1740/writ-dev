import { useState } from "react";
import { errorMessage, supabase } from "../../lib/supabase";
import { must, useLoad } from "../../lib/useLoad";
import { type Contract, type FixProposal, type ResearchItem } from "../../lib/types";
import { CleanTextarea, ErrorText, Loading, Modal } from "../ui";
import { withShortLock } from "../../lib/locks";

/** A reference in the check's text, such as [3] or "Point 2": a link while it can still be edited. */
export function Ref({ label, onOpen }: { label: string; onOpen?: () => void }) {
  return onOpen
    ? <button type="button" className="ref-link" onClick={onOpen}>{label}</button>
    : <span className="faint mono">{label}</span>;
}

/** One research item, opened from the check: edit its statement, reject it, or approve it again. */
export function ItemModal({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved: () => void }) {
  const { data, error } = useLoad(async () => must<ResearchItem>(
    await supabase.from("research_items").select("*, sources(id, url, title, published, in_library)").eq("id", id).single()), [id]);
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const value = text ?? data?.statement ?? "";

  async function decide(decision: "approved" | "rejected") {
    setBusy(true);
    setErr(null);
    try {
      const pieceId = data?.piece_id;
      const write = async () => {
        const { error: e } = await supabase.rpc("review_item", { item: id, decision, new_statement: decision === "approved" ? value.trim() : null });
        if (e) throw e;
      };
      await (pieceId ? withShortLock(pieceId, "research", write) : write());
      onSaved();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Research item" onClose={onClose}>
      {error ? <ErrorText>{error}</ErrorText> : !data ? <Loading /> : (
        <div className="stack">
          <CleanTextarea rows={4} value={value} onChange={(e) => setText(e.target.value)} aria-label="Statement" />
          {data.quote && <blockquote className="quote">{data.quote}</blockquote>}
          {data.sources?.url && <a className="small" href={data.sources.url} target="_blank" rel="noreferrer">{data.sources.title || data.sources.url}</a>}
          {data.status !== "approved" && <p className="small muted">This item is currently {data.status === "rejected" ? "rejected" : "not approved"}.</p>}
          <p className="small muted">Changing research after the check makes it out of date. Run the check again to refresh it.</p>
          <ErrorText>{err}</ErrorText>
          <div className="row">
            <button type="button" className="btn btn-primary" disabled={busy || !value.trim() || (data.status === "approved" && value.trim() === data.statement)}
              onClick={() => decide("approved")}>{data.status === "approved" ? "Save" : "Save and approve"}</button>
            {data.status === "approved" && <button type="button" className="btn" disabled={busy} onClick={() => decide("rejected")}>Reject</button>}
            <button type="button" className="btn btn-quiet" onClick={onClose}>Cancel</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** One point of the scope, opened from the check. Saving confirms the scope again; the outline keeps its link to the point. */
export function PointModal({ pieceId, expectationId, onClose, onSaved }: { pieceId: string; expectationId: string; onClose: () => void; onSaved: () => void }) {
  const { data, error } = useLoad(async () => must<Contract>(await supabase.from("piece_contracts").select("*").eq("piece_id", pieceId).single()), [pieceId]);
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const point = data?.expectations.find((e) => e.id === expectationId);
  const value = text ?? point?.text ?? "";

  async function saveAndConfirm() {
    if (!data) return;
    setBusy(true);
    setErr(null);
    let saved = false;
    try {
      await withShortLock(pieceId, "scope", async () => {
        must(await supabase.from("piece_contracts").update({
          expectations: data.expectations.map((e) => (e.id === expectationId ? { ...e, text: value.trim() } : e)),
        }).eq("piece_id", pieceId).select("piece_id"));
        saved = true;
        const { error: e } = await supabase.rpc("confirm_contract", { target_piece: pieceId });
        if (e) throw e;
      });
      onSaved();
    } catch (e) {
      setErr(saved ? `Your edit is saved, but the scope isn't confirmed yet: ${errorMessage(e)} Confirm it again from the Scope step.` : errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Scope point" onClose={onClose}>
      {error ? <ErrorText>{error}</ErrorText> : !data ? <Loading /> : !point ? <p className="small muted">This point is no longer in the scope.</p> : (
        <div className="stack">
          <CleanTextarea rows={3} value={value} onChange={(e) => setText(e.target.value)} aria-label="Scope point" />
          <p className="small muted">Saving confirms the scope again. The outline keeps its link to this point.</p>
          <ErrorText>{err}</ErrorText>
          <div className="row">
            <button type="button" className="btn btn-primary" disabled={busy || !value.trim() || value.trim() === point.text} onClick={saveAndConfirm}>
              {busy ? "Saving…" : "Save and re-confirm"}
            </button>
            <button type="button" className="btn btn-quiet" onClick={onClose}>Cancel</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Research a search for the gaps found: approve or reject each item. Approved items count the next time the check runs. */
export function PendingResearch({ items, onDecided, onOpen }: { items: ResearchItem[]; onDecided: () => void; onOpen: (id: string) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function decide(id: string, decision: "approved" | "rejected") {
    setBusy(id);
    setErr(null);
    try {
      const write = async () => {
        const { error: e } = await supabase.rpc("review_item", { item: id, decision, new_statement: null });
        if (e) throw e;
      };
      const pieceId = items.find((it) => it.id === id)?.piece_id;
      await (pieceId ? withShortLock(pieceId, "research", write) : write());
      onDecided();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="stack" style={{ gap: 8 }}>
      <h3>New research to review ({items.length})</h3>
      <p className="small muted">Found by the search for the gaps above. Approve what you want to keep, then run the check again.</p>
      <ErrorText>{err}</ErrorText>
      <ul className="finding-list">
        {items.map((it) => (
          <li key={it.id} className="finding">
            <p>{it.statement}</p>
            {it.quote && <blockquote className="quote small">{it.quote}</blockquote>}
            {it.sources?.url && <a className="small" href={it.sources.url} target="_blank" rel="noreferrer">{it.sources.title || it.sources.url}</a>}
            <div className="row finding-actions">
              <button type="button" className="btn btn-primary btn-small" disabled={busy !== null} onClick={() => decide(it.id, "approved")}>Approve</button>
              <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => decide(it.id, "rejected")}>Reject</button>
              <button type="button" className="btn btn-quiet btn-small" onClick={() => onOpen(it.id)}>Open</button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** All the scope points at once, for edits the check couldn't tie to one point. Saving confirms the scope again. */
export function ScopeModal({ pieceId, onClose, onSaved }: { pieceId: string; onClose: () => void; onSaved: () => void }) {
  const { data, error } = useLoad(async () => must<Contract>(await supabase.from("piece_contracts").select("*").eq("piece_id", pieceId).single()), [pieceId]);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const textOf = (id: string, original: string) => texts[id] ?? original;
  const points = data?.expectations ?? [];
  const changed = points.some((p) => textOf(p.id, p.text).trim() !== p.text.trim());
  const empty = points.some((p) => !textOf(p.id, p.text).trim());

  async function saveAndConfirm() {
    if (!data) return;
    setBusy(true);
    setErr(null);
    let saved = false;
    try {
      await withShortLock(pieceId, "scope", async () => {
        must(await supabase.from("piece_contracts").update({
          expectations: data.expectations.map((p) => ({ ...p, text: textOf(p.id, p.text).trim() })),
        }).eq("piece_id", pieceId).select("piece_id"));
        saved = true;
        const { error: e } = await supabase.rpc("confirm_contract", { target_piece: pieceId });
        if (e) throw e;
      });
      onSaved();
    } catch (e) {
      setErr(saved ? `Your edits are saved, but the scope isn't confirmed yet: ${errorMessage(e)} Confirm it again from the Scope step.` : errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Edit the scope points" onClose={onClose}>
      {error ? <ErrorText>{error}</ErrorText> : !data ? <Loading /> : (
        <div className="stack">
          {/* The same look as the points on the Scope step: the number beside the top of each box, boxes sized to their text. */}
          <ol className="expectations">
            {points.map((p, i) => (
              <li key={p.id}>
                <CleanTextarea rows={Math.max(2, Math.ceil(textOf(p.id, p.text).length / 80))} value={textOf(p.id, p.text)}
                  onChange={(e) => setTexts((t) => ({ ...t, [p.id]: e.target.value }))} aria-label={`Scope point ${i + 1}`} />
              </li>
            ))}
          </ol>
          <ErrorText>{err}</ErrorText>
          {/* Stays in view however many points there are. */}
          <div className="modal-footer">
            <button type="button" className="btn btn-primary" disabled={busy || !changed || empty} onClick={saveAndConfirm}>{busy ? "Saving…" : "Save and re-confirm"}</button>
            <button type="button" className="btn btn-quiet" onClick={onClose}>Cancel</button>
            <span className="small muted">Confirms the scope again. The outline keeps its link to each point.</span>
          </div>
        </div>
      )}
    </Modal>
  );
}

export const FIX_LABELS: Record<FixProposal["type"], string> = {
  reject_item: "Remove research",
  edit_point: "Reword point",
  remove_point: "Remove point",
  add_point: "Add point",
  add_section: "Add section",
  research_gap: "Research a gap",
};
