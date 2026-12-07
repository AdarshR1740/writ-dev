import { useEffect, useState } from "react";
import { errorMessage, supabase } from "../../lib/supabase";
import { must } from "../../lib/useLoad";
import { type Analysis, type Piece, type ResearchItem } from "../../lib/types";
import { AiAction, ErrorText, StopButton, StopNotice } from "../ui";
import { useStoppable } from "../../lib/useStoppable";
import { normalise } from "../../lib/recipes";
import { FixPanel } from "./FixPanel";
import { ItemModal, PendingResearch, PointModal, Ref, ScopeModal } from "./ResearchModals";

export function AnalysisPanel({ piece, onRan, onAnswer, blocked, coveredIds, answeredCount, currentItemIds, currentPointIds, pendingItems, hasOutline, createOutline, onOutlineChanged }: {
  piece: Piece;
  /** The outline already has sections, so creating one asks before it replaces them. */
  hasOutline: boolean;
  /** Has the AI plan the outline from the scope and research; reports what it is doing as it goes. */
  createOutline: (progress: (text: string) => void, signal?: AbortSignal) => Promise<void>;
  /** Research items still waiting for the writer's decision (found by searches for the gaps). */
  pendingItems: ResearchItem[];
  /** The approved research and the scope points as they are now, to tell when the saved check is out of date. */
  currentItemIds: string[];
  currentPointIds: string[];
  /** Expert answers added to the research since this screen opened; each makes the saved check out of date. */
  answeredCount: number;
  /** Scope points that a saved outline section already covers. */
  coveredIds: string[];
  onRan: () => void;
  onAnswer: (q: string) => void;
  /** Why fixes can't be applied right now (unsaved outline edits), or null. */
  blocked: string | null;
  /** Reload the outline and scope after a fix changed them. */
  onOutlineChanged: () => void;
}) {
  const a: Analysis | null = piece.analysis;
  const recipe = normalise(piece.recipe);
  // The references open only while the plan can still change, and only when the check saved what they point to.
  const editable = piece.stage === "outline" && !piece.outline_confirmed_at;
  const [open, setOpen] = useState<{ kind: "item" | "point"; id: string } | { kind: "scope" } | null>(null);
  const [changed, setChanged] = useState(false);
  // "Use AI to address these": also let the AI search the web for the gaps.
  const [useAi, setUseAi] = useState(false);
  useEffect(() => { if (answeredCount > 0) setChanged(true); }, [answeredCount]);
  const itemRef = (n: number) => { const id = a?.item_ids?.[n - 1]; return id && editable ? () => setOpen({ kind: "item", id }) : undefined; };
  const pointRef = (n: number) => { const id = a?.point_ids?.[n - 1]; return id && editable ? () => setOpen({ kind: "point", id }) : undefined; };
  const refs = (items: number[] = [], points: number[] = []) => (
    <span className="refs">
      {points.map((n) => <Ref key={`p${n}`} label={`Point ${n}`} onOpen={pointRef(n)} />)}
      {items.map((n) => <Ref key={`i${n}`} label={`[${n}]`} onOpen={itemRef(n)} />)}
    </span>
  );
  // Fix it has something to work on only for drift, suggested scope changes, a verdict that isn't "aligned", or an open
  // gap about a point no section covers. A gap that is only missing evidence needs the expert, not a fix.
  // After fixes are applied the scope and research have moved on from what the check numbered, so it can't propose
  // more; running the check again is what starts a new round.
  const hidden = (x: { ignored?: boolean; resolved?: boolean }) => Boolean(x.ignored || x.resolved);
  // The check numbered the research and scope as they were then. If either changed since (an answer added, an item
  // edited, a point reworded), fixes can't be proposed from it. After fixes were applied that is expected, so it's not flagged.
  const sameIds = (x: string[] | undefined, y: string[]) => !x || (x.length === y.length && x.every((id) => y.includes(id)));
  const stale = Boolean(a?.alignment) && !a!.fixes_applied
    && (!sameIds(a!.item_ids, currentItemIds) || !sameIds(a!.point_ids, currentPointIds));
  const actionable = Boolean(a?.alignment) && !a!.fixes_applied && !stale && (
    a!.alignment!.verdict !== "aligned"
    || (a!.drift ?? []).some((d) => !hidden(d))
    || (a!.contract_suggestions ?? []).some((c) => !hidden(c))
    || (useAi && a!.gaps.some((g) => !hidden(g) && !g.researched))
    || a!.gaps.some((g) => !hidden(g) && (g.points ?? []).some((n) => {
      const id = a!.point_ids?.[n - 1];
      return Boolean(id) && !coveredIds.includes(id!);
    }))
  );
  const stateSig = JSON.stringify([a, coveredIds, useAi]);
  const [ignoring, setIgnoring] = useState(false);
  const [ignoreErr, setIgnoreErr] = useState<string | null>(null);
  // What the AI is doing while it builds the outline (null when it isn't).
  const [building, setBuilding] = useState<string | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const stoppable = useStoppable();
  /** Has the AI create the outline, then ends the benchmark: it is hidden and the outline editor takes its place. */
  async function buildOutline() {
    if (!a) return;
    setConfirmReplace(false);
    setBuilding("Planning the sections…");
    setIgnoreErr(null);
    try {
      await createOutline(setBuilding, stoppable.begin());
      must(await supabase.from("pieces").update({ analysis: { ...a, benchmark_done: true } }).eq("id", piece.id).select("id"));
      onRan();
    } catch (e) {
      // Stopped while the sections were still being planned: nothing was changed, so the benchmark stays.
      if (!stoppable.handleStop(e, "Stopped creating the outline. Your outline was not changed. If the server had already finished planning, it may have saved sections: reload the page to check.")) setIgnoreErr(errorMessage(e));
    } finally {
      setBuilding(null);
    }
  }
  const showSuggestions = recipe.analysis.contract_suggestions;
  // Drift and suggested scope changes are one kind of finding: something that exists but needs adjusting.
  const needsAdjusting = (a?.drift ?? []).some((d) => !hidden(d))
    || (showSuggestions && (a?.contract_suggestions ?? []).some((c) => !hidden(c)));
  const ignoredCount = (a?.gaps ?? []).filter((g) => g.ignored).length + (a?.drift ?? []).filter((d) => d.ignored).length
    + (a?.contract_suggestions ?? []).filter((c) => c.ignored).length;
  const fixedTexts = [
    ...(a?.drift ?? []).filter((d) => d.resolved && !d.ignored).map((d) => d.text),
    ...(a?.contract_suggestions ?? []).filter((c) => c.resolved && !c.ignored).map((c) => c.change),
    ...(a?.gaps ?? []).filter((g) => g.resolved && !g.ignored).map((g) => g.text),
  ];
  /** Ignore (or restore) one finding. It is saved with the check, and the fix proposals leave it alone. */
  async function setIgnored(kind: "gaps" | "drift" | "contract_suggestions", index: number, value: boolean) {
    if (!a) return;
    setIgnoring(true);
    setIgnoreErr(null);
    try {
      const list = ((a[kind] ?? []) as { ignored?: boolean }[]).map((x, i) => (i === index ? { ...x, ignored: value || undefined } : x));
      must(await supabase.from("pieces").update({ analysis: { ...a, [kind]: list } }).eq("id", piece.id).select("id"));
      onRan();
    } catch (e) {
      setIgnoreErr(errorMessage(e));
    } finally {
      setIgnoring(false);
    }
  }
  return (
    <section className="card stack" aria-label="Analysis">
      <div className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap", gap: 16 }}>
        <div className="stack" style={{ gap: 2, flex: "1 1 auto", minWidth: 0 }}>
          <h2>Benchmark your scope and research against the original topic</h2>
        </div>
        {!piece.outline_confirmed_at && (
          <div style={{ flex: "0 0 auto" }}>
            <AiAction label={a ? "Run again" : "Check alignment"} primary={!a} payload={{ task: "analysis", piece_id: piece.id }} onDone={() => { setChanged(false); onRan(); }} />
          </div>
        )}
      </div>
      <ErrorText>{ignoreErr}</ErrorText>
      <StopNotice>{stoppable.notice}</StopNotice>
      {(changed || stale) && !a?.fixes_applied && <p className="small notice">The scope or research changed since this check. Run it again to refresh it.</p>}
      {a && !a.alignment && (
        <p className="small muted">This result is from an earlier version of the check, which looked at the sources. Run it again for the alignment check.</p>
      )}
      {editable && a?.alignment && (
        <FixPanel piece={piece} includeGaps={useAi} quiet={a.gaps.every((g) => hidden(g))} actionable={actionable} stateSig={stateSig} analysisSig={JSON.stringify(a, (k, v) => (k === "ignored" || k === "resolved" || k === "researched" || k === "fixes_applied" || k === "benchmark_done" ? undefined : v))} blocked={blocked} onChanged={() => { onRan(); onOutlineChanged(); }} />
      )}
      {a?.alignment && (
        <div className="stack analysis" style={{ gap: 14 }}>
          {needsAdjusting && (
            <div>
              <h3>Needs adjusting</h3>
              <ul className="finding-list">
                {(a.drift ?? []).map((d, i) => hidden(d) ? null : (
                  <li key={i} className="finding">
                    <p>{d.text}</p>
                    {d.verify_note && <p className="small muted" style={{ margin: 0 }}>Still open: {d.verify_note}</p>}
                    <div className="row finding-top">
                      {d.points && d.points.length > 0 ? refs([], d.points) : editable && (
                        <button type="button" className="btn btn-small" onClick={() => setOpen({ kind: "scope" })}>Edit manually</button>
                      )}
                      <span className="spacer" />
                      <button type="button" className="btn btn-quiet btn-small" disabled={ignoring} onClick={() => setIgnored("drift", i, true)}>Ignore</button>
                    </div>
                  </li>
                ))}
                {showSuggestions && (a.contract_suggestions ?? []).map((c, i) => hidden(c) ? null : (
                  <li key={i} className="finding">
                    <p>{c.change}</p>
                    <div className="small muted">{c.why}</div>
                    {c.verify_note && <p className="small muted" style={{ margin: 0 }}>Still open: {c.verify_note}</p>}
                    <div className="row finding-top">
                      {editable && <button type="button" className="btn btn-small" onClick={() => setOpen({ kind: "scope" })}>Edit manually</button>}
                      <span className="spacer" />
                      <button type="button" className="btn btn-quiet btn-small" disabled={ignoring} onClick={() => setIgnored("contract_suggestions", i, true)}>Ignore</button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {recipe.analysis.gaps && a.gaps.some((g) => !hidden(g)) && (
            <div>
              <h3>Needs your input</h3>
              {editable && !a.fixes_applied && a.gaps.some((g) => !hidden(g) && !g.researched) && (
                <label className="row" style={{ gap: 8, alignItems: "center", flexWrap: "nowrap", margin: "2px 0 10px" }}>
                  <input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} style={{ width: "auto", margin: 0 }} />
                  <span className="small">Use AI to address these. It searches the web for what is missing and adds the best sources to your research.</span>
                </label>
              )}
              {a.gaps.some((g) => !hidden(g)) ? (
                <ul className="finding-list">
                  {a.gaps.map((g, i) => hidden(g) ? null : (
                    <li key={i} className="finding">
                      <p>{g.text}</p>
                      <div className="row finding-top">
                        {refs([], g.points)}
                        <span className="spacer" />
                        <button type="button" className="btn btn-quiet btn-small" disabled={ignoring} onClick={() => setIgnored("gaps", i, true)}>Ignore</button>
                      </div>
                      <div className="small muted">Ask your expert: {g.expert_question}</div>
                      {g.verify_note && <p className="small muted" style={{ margin: 0 }}>Still open: {g.verify_note}</p>}
                      {g.sectioned && g.researched === undefined && <p className="small notice" style={{ margin: 0 }}>An outline section was added for this. Run the check again to see whether this is closed.</p>}
                      {!g.sectioned && g.researched === undefined && (a.fixes_applied || a.gaps.some((x) => x.sectioned || x.researched !== undefined)) && (
                        <p className="small muted" style={{ margin: 0 }}>Needs your expert: a web search can't answer this one, so nothing was done for it.</p>
                      )}
                      {g.researched !== undefined && (
                        <p className="small notice" style={{ margin: 0 }}>
                          Searched the web: {g.researched} new {g.researched === 1 ? "source" : "sources"} added to the research. Run the check again to see whether this is closed.
                        </p>
                      )}
                      <div className="row finding-actions">
                        <button type="button" className="btn btn-primary btn-small" onClick={() => onAnswer(g.expert_question)}>Record the answer</button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          )}
          {fixedTexts.length > 0 && (
            <details className="small">
              <summary className="muted">{fixedTexts.length} fixed</summary>
              <ul className="finding-list" style={{ marginTop: 8 }}>
                {fixedTexts.map((t, i) => <li key={i} className="finding is-ignored"><p>{t}</p></li>)}
              </ul>
            </details>
          )}
          {ignoredCount > 0 && (
            <details className="small">
              <summary className="muted">{ignoredCount} ignored</summary>
              <ul className="finding-list" style={{ marginTop: 8 }}>
                {a.drift?.map((d, i) => !d.ignored ? null : (
                  <li key={`d${i}`} className="finding is-ignored">
                    <p>{d.text}</p>
                    <div className="row finding-actions"><button type="button" className="btn btn-quiet btn-small" disabled={ignoring} onClick={() => setIgnored("drift", i, false)}>Restore</button></div>
                  </li>
                ))}
                {a.contract_suggestions?.map((c, i) => !c.ignored ? null : (
                  <li key={`c${i}`} className="finding is-ignored">
                    <p>{c.change}</p>
                    <div className="row finding-actions"><button type="button" className="btn btn-quiet btn-small" disabled={ignoring} onClick={() => setIgnored("contract_suggestions", i, false)}>Restore</button></div>
                  </li>
                ))}
                {a.gaps.map((g, i) => !g.ignored ? null : (
                  <li key={`g${i}`} className="finding is-ignored">
                    <p>{g.text}</p>
                    <div className="row finding-actions"><button type="button" className="btn btn-quiet btn-small" disabled={ignoring} onClick={() => setIgnored("gaps", i, false)}>Restore</button></div>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      {editable && a?.alignment && a.gaps.every((g) => hidden(g)) && (
        building ? (
          <div className="applying" role="status" aria-live="polite">
            <div className="applying-ring" aria-hidden="true"><span /></div>
            <strong>{building}</strong>
            <span className="small muted">The AI is working from your scope and research. This can take a minute.</span>
            <StopButton small={false} onClick={stoppable.stop} />
          </div>
        ) : (
          <div className="finalize-bar">
            <div className="stack" style={{ gap: 2 }}>
              <strong>No gaps left.</strong>
              <span className="small muted">
                {stale
                  ? "The scope or research changed since this check. Run it again before you continue."
                  : confirmReplace
                  ? "This replaces the outline you have now. You can undo it afterwards."
                  : needsAdjusting
                  ? "Some adjustments are still listed. You can apply or ignore them first, or let the AI create the outline now."
                  : "Your scope and research are ready. The AI will plan the outline from them, and you can edit it before you confirm."}
              </span>
            </div>
            {confirmReplace ? (
              <div className="row">
                <button type="button" className="btn btn-primary" onClick={buildOutline}>Replace the outline</button>
                <button type="button" className="btn btn-quiet" onClick={() => setConfirmReplace(false)}>Cancel</button>
              </div>
            ) : (
              <button type="button" className="btn btn-primary" disabled={stale} onClick={() => (hasOutline ? setConfirmReplace(true) : buildOutline())}>
                {hasOutline ? "Rebuild outline" : "Create outline"}
              </button>
            )}
          </div>
        )
      )}
      {editable && pendingItems.length > 0 && (
        <PendingResearch items={pendingItems} onDecided={() => { onRan(); onOutlineChanged(); }} onOpen={(id) => setOpen({ kind: "item", id })} />
      )}
      {open?.kind === "item" && <ItemModal id={open.id} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); setChanged(true); onRan(); onOutlineChanged(); }} />}
      {open?.kind === "scope" && <ScopeModal pieceId={piece.id} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); setChanged(true); onRan(); onOutlineChanged(); }} />}
      {open?.kind === "point" && <PointModal pieceId={piece.id} expectationId={open.id} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); setChanged(true); onRan(); onOutlineChanged(); }} />}
    </section>
  );
}
