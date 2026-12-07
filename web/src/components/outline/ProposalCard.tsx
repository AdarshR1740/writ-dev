import { useState } from "react";
import { type FixProposal } from "../../lib/types";
import { FIX_LABELS } from "./ResearchModals";

/** What one Apply did, for Undo: the scope/research/outline snapshot (null when only searches ran), the findings it settled,
 *  the research items its gap searches added, and the gaps that were searched. */
export interface FixBatch {
  snap: unknown;
  resolves: string[];
  researchItems: string[];
  researched: string[];
}

/** One proposed fix as a card: what kind of change, a clear title, the detail, and why. */
export function ProposalCard({ p, checked, busy, costNote, onToggle, onIgnore }: {
  p: FixProposal;
  checked: boolean;
  busy: boolean;
  costNote: string;
  onToggle: (on: boolean) => void;
  onIgnore: () => void;
}) {
  const [more, setMore] = useState(false);
  // What the card is called, and the smaller line under it.
  const title = {
    reject_item: p.item_text,
    edit_point: p.text,
    remove_point: p.point_text,
    add_point: p.text,
    add_section: p.heading,
    research_gap: p.text,
  }[p.type] ?? "";
  const detail = {
    reject_item: "",
    edit_point: p.point_text ? `Now: ${p.point_text}` : "",
    remove_point: "",
    add_point: p.heading ? `With a new section: ${p.heading}` : "",
    add_section: p.purpose ?? "",
    research_gap: `Searches the web and adds up to 3 of the best sources to your research${costNote ? ` (${costNote})` : ""}.`,
  }[p.type];
  // A long statement shows two lines until you ask for more.
  const long = p.type === "reject_item" && (title?.length ?? 0) > 140;
  return (
    <li className={`finding proposal${checked ? "" : " is-off"}`}>
      <div className="row finding-top">
        <label className="row" style={{ gap: 8, flexWrap: "nowrap", alignItems: "center", cursor: "pointer" }}>
          <input type="checkbox" checked={checked} onChange={(e) => onToggle(e.target.checked)} style={{ width: "auto", margin: 0 }} aria-label={`Apply: ${FIX_LABELS[p.type]}`} />
          <span className="tag">{FIX_LABELS[p.type]}</span>
        </label>
        <span className="spacer" />
        <button type="button" className="btn btn-quiet btn-small" disabled={busy} onClick={onIgnore}>Ignore</button>
      </div>
      <p className={`proposal-title${long && !more ? " clamp" : ""}`}>{title}</p>
      {long && <button type="button" className="btn btn-quiet btn-small" style={{ justifySelf: "start" }} onClick={() => setMore((m) => !m)}>{more ? "Show less" : "Show more"}</button>}
      {detail && <div className="small muted">{detail}</div>}
      {p.why && <div className="small muted proposal-why">{p.why}</div>}
    </li>
  );
}
