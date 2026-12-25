import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { BLOCK_LABELS, type Expectation, type ResearchItem, type Section } from "../../lib/types";
import { beatsOf } from "../../lib/beats";
import { PointsList } from "../SectionPrep";
import { SourceRef } from "../ui";
import { ItemList } from "./ItemList";

/** Whether the "Points" tab has anything in it. */
const hasPoints = (section: Section, owed: Expectation[]) =>
  Boolean(section.points) || (section.brief ?? []).length > 0 || (section.structure ?? []).length > 0 || owed.length > 0;

/** Whether there is anything to show in the panel. */
export const hasPanel = (section: Section, owed: Expectation[], items: ResearchItem[] | null) => hasPoints(section, owed) || (items ?? []).length > 0;

/** The points, brief or plan of a section, and its approved research, so it can be written without leaving the screen. */
export function SectionPanel({ section, owed, items, source, onSource, onClose }: {
  section: Section;
  /** The points of the scope this section covers. */
  owed: Expectation[];
  items: ResearchItem[] | null;
  /** The research item to show, after a click on its number. A new object each time, so the same one can be asked for again. */
  source: { id: string } | null;
  onSource: (id: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"points" | "research">(source || !hasPoints(section, owed) ? "research" : "points");
  const id = useId();
  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => { if (source) setTab("research"); }, [source]);
  // Once the tab is on screen and its list has loaded. Only once for each click: coming back to this tab later moves nothing.
  const shown = useRef<object | null>(null);
  useEffect(() => {
    if (!source || tab !== "research" || shown.current === source) return;
    const row = document.getElementById(`ref-${source.id}`);
    if (!row) return;
    shown.current = source;
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: "nearest" });
  }, [source, tab, items]);

  const beats = beatsOf(section.structure);
  const brief = section.points ? [] : section.brief ?? [];
  const plan = beats.length > 0 ? [] : section.structure ?? [];
  const count = section.points?.points.length || brief.length || beats.length || plan.length;
  const number = (item: string) => (items ?? []).findIndex((i) => i.id === item) + 1;

  function onKeyDown(e: KeyboardEvent) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const other = tab === "points" ? "research" : "points";
    setTab(other);
    tabs.current?.querySelector<HTMLElement>(`[data-tab="${other}"]`)?.focus();
  }
  const face = (key: "points" | "research", label: string, n: number | undefined) => (
    <button type="button" role="tab" id={`${id}-${key}`} data-tab={key} className="tab" aria-selected={tab === key} aria-controls={`${id}-panel`} tabIndex={tab === key ? 0 : -1} onClick={() => setTab(key)}>
      {label}{n !== undefined && <> <span className="faint">{n}</span></>}
    </button>
  );

  return (
    <aside className="panel" aria-label="Points and sources">
      <div className="panel-head">
        <div className="tabs" role="tablist" aria-label="Points and sources" ref={tabs} onKeyDown={onKeyDown}>
          {face("points", "Points", count || undefined)}
          {face("research", "Research", items?.length)}
        </div>
        <button type="button" className="btn btn-small btn-square" aria-label="Close points and sources" title="Close" onClick={onClose}>×</button>
      </div>
      <div className="panel-body" role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${tab}`} tabIndex={0}>
        {tab === "research" ? <ItemList items={items} /> : (
          <>
            {!hasPoints(section, owed) && <p className="small muted">None.</p>}
            {section.points && <PointsList points={section.points} number={number} onSource={onSource} />}
            {/* The brief mirrors the points when the section was prepared, so it is shown only for a hand-made one. */}
            {brief.length > 0 && (
              <>
                <h3>Brief</h3>
                <ul className="brief-view">
                  {brief.map((b, i) => (
                    <li key={i}>
                      <span>{b.text}</span>
                      {b.refs.map((r) => number(r) > 0 && <SourceRef key={r} n={number(r)} onClick={() => onSource(r)} />)}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {beats.length > 0 && (
              <>
                <h3>Beats</h3>
                <ol className="brief-view">{beats.map((b) => <li key={b.id}><span><strong>{b.name}</strong>: {b.note}</span></li>)}</ol>
              </>
            )}
            {plan.length > 0 && (
              <>
                <h3>Planned structure</h3>
                <ol className="brief-view">
                  {plan.map((b, i) => (
                    <li key={i}><span><strong>{BLOCK_LABELS[b.type] ?? b.type}</strong>: {b.note}</span></li>
                  ))}
                </ol>
              </>
            )}
            {owed.length > 0 && (
              <>
                <h3>Covers from your scope</h3>
                <ul className="panel-owed">{owed.map((e) => <li key={e.id}>{e.text}</li>)}</ul>
              </>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
