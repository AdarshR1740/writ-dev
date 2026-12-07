import { BLOCK_LABELS, type Contract } from "../../lib/types";
import { asDepth, DEPTH_LABELS, groupEnd, moveGroup, moveSub, setLevel, type Draft } from "../../lib/outlineRows";
import { key } from "../../lib/outlineDraft";
import { StructureEditor } from "./StructureEditor";

/** One card per section: the heading with its controls, what it is for, the points it serves, and what goes in it. A sub-heading is a smaller card under its main heading. */
export function OutlineRow({ draft, i, locked, canNest, expectations, setDraft, update, removeRow }: {
  draft: Draft[];
  i: number;
  locked: boolean;
  canNest: boolean;
  expectations: Contract["expectations"];
  setDraft: (list: Draft[]) => void;
  update: (key: string, patch: Partial<Draft>) => void;
  removeRow: (i: number) => void;
}) {
  const s = draft[i];
  const sub = s.level === 3;
  // A main heading moves with its sub-headings, so "last" and "first" are about main headings.
  const canUp = (sub ? moveSub(draft, i, -1) : moveGroup(draft, i, -1)) !== draft;
  const canDown = (sub ? moveSub(draft, i, 1) : moveGroup(draft, i, 1)) !== draft;
  return (
    <li className={sub ? "outline-sub" : undefined}>
      <div className={`outline-card${sub ? " sub" : ""}`}>
        <div className="section-head">
          {sub && <span className="level-tag" title="Sub-heading (H3)">H3</span>}
          <input type="text" value={s.heading} disabled={locked} onChange={(e) => update(s.key, { heading: e.target.value })}
            placeholder={sub ? "Sub-heading" : "Section heading"} aria-label={`${sub ? "Sub-heading" : "Section"} ${i + 1} heading`} className="heading-input" />
          {!locked && (
            <div className="row" style={{ gap: 2, flexWrap: "nowrap" }}>
              <button type="button" className="btn btn-quiet btn-small" disabled={!canUp}
                onClick={() => setDraft(sub ? moveSub(draft, i, -1) : moveGroup(draft, i, -1))} aria-label={sub ? "Move sub-heading up" : "Move section up"}>↑</button>
              <button type="button" className="btn btn-quiet btn-small" disabled={!canDown}
                onClick={() => setDraft(sub ? moveSub(draft, i, 1) : moveGroup(draft, i, 1))} aria-label={sub ? "Move sub-heading down" : "Move section down"}>↓</button>
              {canNest && sub && (
                <button type="button" className="btn btn-quiet btn-small" title="Make this a main heading (H2)" onClick={() => setDraft(setLevel(draft, i, 2))}>→ H2</button>
              )}
              {canNest && !sub && i > 0 && (
                <button type="button" className="btn btn-quiet btn-small" title="Make this a sub-heading (H3) under the main heading above" onClick={() => setDraft(setLevel(draft, i, 3))}>→ H3</button>
              )}
              <button type="button" className="btn btn-quiet btn-small btn-danger" onClick={() => removeRow(i)}>Remove</button>
            </div>
          )}
        </div>
        {sub && (
          <label className="depth-pick small muted">
            How much it should say
            <select value={s.depth} disabled={locked} onChange={(e) => update(s.key, { depth: asDepth(e.target.value) })}>
              {(Object.keys(DEPTH_LABELS) as Draft["depth"][]).map((d) => <option key={d} value={d}>{DEPTH_LABELS[d]}</option>)}
            </select>
          </label>
        )}
        {/* A box that grows with its text, so a long purpose is never cut off. */}
        <textarea className="purpose-input" value={s.purpose} disabled={locked} rows={Math.max(1, Math.ceil(s.purpose.length / 100))}
          onChange={(e) => update(s.key, { purpose: e.target.value })}
          placeholder={sub ? "What this part tells the reader" : "What this section does for the reader"} aria-label={`${sub ? "Sub-heading" : "Section"} ${i + 1} purpose`} />
        {/* A sub-heading owes no contract points: its main heading does. */}
        {!sub && <div className="owed">
          {expectations.map((e, n) => (
            <label key={e.id} className={`chip${s.expectation_ids.includes(e.id) ? " on" : ""}`} title={e.text}>
              <input type="checkbox" disabled={locked} checked={s.expectation_ids.includes(e.id)} onChange={(ev) => update(s.key, {
                expectation_ids: ev.target.checked ? [...s.expectation_ids, e.id] : s.expectation_ids.filter((x) => x !== e.id),
              })} />
              Point {n + 1}
            </label>
          ))}
        </div>}
        {/* Closed by default, with the kinds of block in the summary, so the whole outline can be read at a glance. */}
        <details className="structure">
          <summary className="small">
            <span className="structure-title">Content plan</span>
            <span className="clip">
              {s.structure.length > 0
                ? `· ${s.structure.length}: ${s.structure.map((b) => BLOCK_LABELS[b.type] ?? b.type).join(" · ")}`
                : "· none yet"}
            </span>
          </summary>
          <StructureEditor blocks={s.structure} disabled={locked} onChange={(structure) => update(s.key, { structure })} />
        </details>
        {/* A section made of parallel items (each tool, each step) gets a sub-heading for each, so each is researched and written on its own. */}
        {canNest && !sub && !locked && (
          <div>
            <button type="button" className="btn btn-quiet btn-small" onClick={() => {
              const at = groupEnd(draft, i);
              setDraft([...draft.slice(0, at), { key: key(), level: 3, depth: "standard", heading: "", purpose: "", expectation_ids: [], structure: [] }, ...draft.slice(at)]);
            }}>+ Add sub-heading</button>
          </div>
        )}
      </div>
    </li>
  );
}
