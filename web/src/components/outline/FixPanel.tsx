import { useEffect, useRef, useState } from "react";
import { callFunction, errorMessage, StoppedError, supabase } from "../../lib/supabase";
import { useStoppable } from "../../lib/useStoppable";
import { formatCost } from "../../lib/format";
import { useShowCosts } from "../../lib/showCosts";
import { must } from "../../lib/useLoad";
import { type Analysis, type FixProposal, type Piece } from "../../lib/types";
import { AiAction, ErrorText, StopButton } from "../ui";
import { withShortLock } from "../../lib/locks";
import { type FixBatch, ProposalCard } from "./ProposalCard";

/**
 * "Fix it": the AI proposes changes for what the check found; the writer ticks the ones to apply, and one Undo
 * puts them all back. Rejecting research, rewording, removing or adding scope points, and adding outline sections.
 */
export function FixPanel({ piece, includeGaps, quiet, analysisSig, actionable, stateSig, blocked, onChanged }: {
  piece: Piece;
  /** The "use AI to address these" tick: also propose a web search for each open gap that one could fill. */
  includeGaps: boolean;
  /** No open gaps remain: the finalize bar says so, so this panel stays silent about having nothing to fix. */
  quiet: boolean;
  analysisSig: string;
  /** Whether there is anything a fix could act on. */
  actionable: boolean;
  /** Everything the proposals depend on; when it changes, an empty result is no longer known to still hold. */
  stateSig: string;
  blocked: string | null;
  onChanged: () => void;
}) {
  const showCosts = useShowCosts();
  // What one gap search is estimated to cost, shown on the proposals before anything runs.
  const [gapCost, setGapCost] = useState<number | null>(null);
  // An empty result is remembered (for this browser tab) until what it was based on changes.
  const emptyKey = `writ.fixEmpty.${piece.id}`;
  const [emptySig, setEmptySigState] = useState<string | null>(() => {
    try { return sessionStorage.getItem(emptyKey); } catch { return null; }
  });
  const setEmptySig = (v: string | null) => {
    setEmptySigState(v);
    try { if (v === null) sessionStorage.removeItem(emptyKey); else sessionStorage.setItem(emptyKey, v); } catch { /* storage unavailable */ }
  };
  const knownEmpty = emptySig === stateSig;
  const [proposals, setProposals] = useState<FixProposal[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // One snapshot per applied batch, so each Apply can be undone, latest first. Kept for this browser tab, so a
  // reload doesn't lose the Undo.
  const storeKey = `writ.fixUndo.${piece.id}`;
  const [snapshots, setSnapshotList] = useState<unknown[]>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(storeKey) ?? "[]") as unknown[];
    } catch {
      return []; // storage unavailable or the saved Undo list is unreadable: start with none (Undo only lasts for this tab anyway)
    }
  });
  const setSnapshots = (update: (s: unknown[]) => unknown[]) => setSnapshotList((s) => {
    const next = update(s);
    try {
      sessionStorage.setItem(storeKey, JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
    return next;
  });
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // A new check makes old proposals wrong (the numbers they were built on have changed). Applied batches stay undoable.
  const lastSig = useRef(analysisSig);
  useEffect(() => {
    setProposals(null);
    setPicked(new Set());
    setNote(null);
    setAskForce(false);
    // The finding positions saved with older batches belong to the previous check; undoing them must not touch the new one.
    if (lastSig.current !== analysisSig) {
      lastSig.current = analysisSig;
      setSnapshots((s) => s.map((b) => (b && typeof b === "object" && "snap" in b ? { ...(b as object), resolves: [], researched: [] } : b)));
    }
  }, [analysisSig]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  /** Rewrites the saved check, for marking findings as settled (or bringing them back). */
  async function writeAnalysis(change: (a: Analysis) => Analysis) {
    // Read the saved check again, so an ignore or a re-run made a moment ago isn't overwritten.
    const { data: row } = await supabase.from("pieces").select("analysis").eq("id", piece.id).single();
    const a = (row?.analysis ?? null) as Analysis | null;
    if (!a) return;
    must(await supabase.from("pieces").update({ analysis: change(a) }).eq("id", piece.id).select("id"));
  }
  /** Marks the findings named by refs such as "drift-0", "suggestion-1", "gap-2" as resolved, or clears that. */
  function setResolved(a: Analysis, refs: string[], value: boolean): Analysis {
    const next = { ...a };
    const mark = <T extends { resolved?: boolean }>(list: T[] | undefined, prefix: string): T[] | undefined =>
      list?.map((x, i) => (refs.includes(`${prefix}-${i}`) ? { ...x, resolved: value || undefined } : x));
    next.drift = mark(a.drift, "drift");
    next.gaps = mark(a.gaps, "gap") ?? a.gaps;
    next.contract_suggestions = mark(a.contract_suggestions, "suggestion");
    return next;
  }

  const [applying, setApplying] = useState(false);
  // "applying" while changes go in, then "rechecking" while the check runs again.
  const [applyPhase, setApplyPhase] = useState<"applying" | "rechecking">("applying");
  const stoppable = useStoppable();
  const apply = async () => {
    setApplyPhase("applying");
    setApplying(true);
    try {
      await applyChanges(stoppable.begin());
    } finally {
      setApplying(false);
    }
  };
  const applyChanges = (signal: AbortSignal) => run(async () => {
    const chosenAll = (proposals ?? []).filter((p) => picked.has(p.id));
    // Searches for gaps run after the scope, research and outline changes; they work differently (see below).
    const chosenGaps = chosenAll.filter((p) => p.type === "research_gap");
    const chosen = chosenAll.filter((p) => p.type !== "research_gap");
    const removed = new Set(chosen.filter((p) => p.type === "remove_point").map((p) => p.point_id!));
    let skipped = 0;
    // The writer pressed Stop during the gap searches or the re-check.
    let wasStopped = false;
    // A section that is skipped (all its points were removed) settles nothing.
    const notApplied = new Set<string>();
    const sections = chosen.flatMap((p) => {
      if (p.type === "add_point" && p.heading) return [{ heading: p.heading, purpose: p.purpose ?? "", expectation_ids: [p.new_point_id!] }];
      if (p.type === "add_section") {
        const ids = (p.point_ids ?? []).filter((x) => !removed.has(x));
        if (!ids.length) notApplied.add(p.id);
        if (!ids.length && (p.point_ids ?? []).length > 0) skipped += 1;
        return ids.length ? [{ heading: p.heading!, purpose: p.purpose ?? "", expectation_ids: ids }] : [];
      }
      return [];
    });
    const fixes = {
      reject_items: chosen.filter((p) => p.type === "reject_item").map((p) => p.item_id),
      edit_points: chosen.filter((p) => p.type === "edit_point").map((p) => ({ id: p.point_id, text: p.text })),
      remove_points: [...removed],
      add_points: chosen.filter((p) => p.type === "add_point").map((p) => ({ id: p.new_point_id, text: p.text })),
      add_sections: sections,
    };
    let message = "";
    // Everything this Apply did, kept as one batch so one Undo reverses all of it.
    const batch: FixBatch = { snap: null, resolves: [], researchItems: [], researched: [] };
    if (chosen.length > 0) {
      // It changes the scope and the research as well as the outline, so it needs those locks too.
      const { data, error: e } = await withShortLock(piece.id, "scope", () => withShortLock(piece.id, "research",
        async () => await supabase.rpc("apply_alignment_fixes", { target_piece: piece.id, fixes })));
      if (e) throw e;
      // The findings these changes settle drop out of the list. The scope and research have moved on from what the check
      // numbered, so the check also stops offering more proposals until it is run again.
      const resolves = [...new Set(chosen.filter((p) => !notApplied.has(p.id)).flatMap((p) => p.resolves ?? []))];
      batch.snap = data;
      batch.resolves = resolves;
      // The changes are already in; if the list can't be updated, say so rather than undoing anything.
      // A gap whose scope point now has an outline section is marked, so the card can say what was done for it.
      const sectionPointIds = new Set(chosen.filter((p) => p.type === "add_section" && !notApplied.has(p.id)).flatMap((p) => p.point_ids ?? []));
      try {
        await writeAnalysis((a) => ({
          ...setResolved(a, resolves, true),
          gaps: setResolved(a, resolves, true).gaps.map((g) => ((g.points ?? []).some((n) => sectionPointIds.has(a.point_ids?.[n - 1] ?? "")) ? { ...g, sectioned: true } : g)),
          fixes_applied: true,
        }));
      } catch (we) {
        setErr(`The changes were applied, but the list of findings couldn't be updated: ${errorMessage(we)} Run the check again to refresh it.`);
      }
      const done = chosen.length - skipped;
      message = `Applied ${done} ${done === 1 ? "change" : "changes"}.${skipped ? ` ${skipped} ${skipped === 1 ? "section was" : "sections were"} skipped because ${skipped === 1 ? "its point was" : "their points were"} removed.` : ""}`;
    }
    if (chosenGaps.length > 0) {
      // A search adds sources to the research. It does not close the gap: only the next check can say that, so the gap
      // is marked as researched, not settled. The sources are remembered in the batch, so Undo can remove them again.
      const added: Record<string, number> = {};
      const failures: string[] = [];
      for (const g of chosenGaps) {
        try {
          const r = await callFunction<{ added: number; item_ids?: string[] }>("research", { action: "search", piece_id: piece.id, focus: g.text }, { signal });
          added[g.resolves![0]] = r.added;
          batch.researchItems.push(...(r.item_ids ?? []));
          batch.researched.push(g.resolves![0]);
        } catch (ge) {
          if (ge instanceof StoppedError) { wasStopped = true; break; }
          failures.push(errorMessage(ge));
        }
      }
      const total = Object.values(added).reduce((n, x) => n + x, 0);
      if (Object.keys(added).length > 0) {
        try {
          await writeAnalysis((a) => ({
            ...a,
            gaps: a.gaps.map((x, i) => (`gap-${i}` in added ? { ...x, researched: (x.researched ?? 0) + added[`gap-${i}`] } : x)),
          }));
        } catch (we) {
          failures.push(`the gaps couldn't be marked as researched (${errorMessage(we)})`);
        }
      }
      message += ` Searched for ${Object.keys(added).length} ${Object.keys(added).length === 1 ? "gap" : "gaps"}: ${total} new ${total === 1 ? "source" : "sources"} added to the research.`;
      if (failures.length > 0) message += ` ${failures.length === 1 ? "One problem" : `${failures.length} problems`}: ${failures.join("; ")}`;
      if (wasStopped) message += ` Stopped: ${Object.keys(added).length} of ${chosenGaps.length} searches finished. Their sources are kept, and Undo can remove them. A search the server had already started may still add sources: reload to check. The findings were not checked again; run the check to see what is left.`;
    }
    // After sections or searches, check only whether the findings from the first check are now closed. It is not a new
    // check: it looks at those findings and nothing else, and the ones it closes drop out of the list.
    const sectionsAdded = chosen.some((p) => (p.type === "add_section" && !notApplied.has(p.id)) || (p.type === "add_point" && p.heading));
    if (!wasStopped && (sectionsAdded || batch.researchItems.length > 0)) {
      setApplyPhase("rechecking");
      try {
        const v = await callFunction<{ closed_refs: string[]; open: number }>("ai", { task: "analysis_verify", piece_id: piece.id }, { signal });
        // Undo brings these findings back, the same as the ones the fixes settled directly.
        batch.resolves = [...new Set([...batch.resolves, ...v.closed_refs])];
        const closed = v.closed_refs.length;
        message += ` Checked the findings again: ${closed} closed, ${v.open} still open.`;
      } catch (ce) {
        if (ce instanceof StoppedError) message += " Stopped the re-check. The changes stay applied; run the check again to see what is left.";
        else message += ` Couldn't check the findings again (${errorMessage(ce)}). Run the check again to see what is left.`;
      }
    }
    if (batch.snap !== null || batch.researchItems.length > 0) setSnapshots((s) => [...s, batch]);
    setEmptySig(null);
    setNote(message.trim());
    setProposals((proposals ?? []).filter((p) => !picked.has(p.id)));
    setPicked(new Set());
    onChanged();
  });

  // Set when the piece changed after the fixes were applied: Undo then waits for the writer to say it may reverse those too.
  const [askForce, setAskForce] = useState(false);
  const undo = (force = false) => run(async () => {
    const latest = snapshots[snapshots.length - 1] as Partial<FixBatch> | undefined;
    // Batches saved before findings were tracked are the bare snapshot.
    const batch: FixBatch = latest && "snap" in latest
      ? { snap: latest.snap ?? null, resolves: latest.resolves ?? [], researchItems: latest.researchItems ?? [], researched: latest.researched ?? [] }
      : { snap: latest ?? null, resolves: [], researchItems: [], researched: [] };
    // A batch of only gap searches has no scope, research or outline change to put back.
    if (batch.snap !== null) {
      const { error: e } = await withShortLock(piece.id, "scope", () => withShortLock(piece.id, "research",
        async () => await supabase.rpc("undo_alignment_fixes", { target_piece: piece.id, snapshot: batch.snap, force })));
      if (e) {
        if (e.message.includes("changed_since_apply")) { setAskForce(true); return; }
        throw e;
      }
    }
    setAskForce(false);
    // The sources the searches added are removed again.
    let removed = 0;
    if (batch.researchItems.length > 0) {
      const { data: n, error: re } = await withShortLock(piece.id, "research",
        async () => await supabase.rpc("remove_gap_research", { target_piece: piece.id, item_ids: batch.researchItems }));
      if (re) throw re;
      removed = Number(n ?? 0);
    }
    // The findings come back, and once every batch is undone the check can propose again.
    await writeAnalysis((a) => {
      const back = setResolved(a, batch.resolves, false);
      back.gaps = back.gaps.map((x, i) => (batch.researched.includes(`gap-${i}`) ? { ...x, researched: undefined } : x));
      return snapshots.length <= 1 ? { ...back, fixes_applied: undefined } : back;
    });
    setSnapshots((s) => s.slice(0, -1));
    setEmptySig(null);
    setNote(`Put the last changes back as they were.${removed > 0 ? ` Removed the ${removed} ${removed === 1 ? "source" : "sources"} the search added.` : ""}`);
    setProposals(null);
    onChanged();
  });

  // Nothing a fix could act on, or an empty result that still holds: no button to click, just the way forward.
  const idle = !actionable || knownEmpty;
  const hasList = Boolean(proposals && proposals.length > 0);
  if (idle && !hasList && snapshots.length === 0 && !note) {
    return quiet ? null : <p className="small muted">Nothing left to fix here. Record an expert's answer to a gap, restore something you ignored, or run the check again.</p>;
  }

  const undoButton = snapshots.length > 0
    ? <button type="button" className="btn btn-small" disabled={busy || Boolean(blocked)} onClick={() => undo()}>Undo last fixes</button>
    : null;
  // The action bar: what Fix it does on the left, the button on the right. While proposals are listed, Undo moves next to Apply.
  const showBar = !hasList && (!idle || snapshots.length > 0);

  return (
    <div className="stack" style={{ gap: 8 }}>
      {showBar && (
        <div className="fix-bar">
          <p className="small muted">{!proposals && !note && !idle ? "Suggests changes for what the check found. Nothing changes until you apply them, and you can undo them." : ""}</p>
          <div className="row" style={{ flexShrink: 0 }}>
            {!idle && (
              <AiAction<{ proposals: FixProposal[] }>
                label="Propose fixes"
                primary
                disabled={Boolean(blocked) || busy}
                reason={blocked ?? ""}
                payload={{ task: "analysis_fix", piece_id: piece.id, include_gaps: includeGaps }}
                onDone={(r) => {
                  setProposals(r.proposals);
                  setPicked(new Set(r.proposals.map((p) => p.id)));
                  setNote(null);
                  setGapCost(null);
                  const firstSearch = r.proposals.find((p) => p.type === "research_gap");
                  if (firstSearch) {
                    void callFunction<{ cost_usd: number | null }>("research", { action: "search", mode: "estimate", piece_id: piece.id, focus: firstSearch.text })
                      .then((est) => setGapCost(est.cost_usd))
                      .catch(() => setGapCost(null));
                  }
                  setEmptySig(r.proposals.length === 0 ? stateSig : null);
                }}
              />
            )}
            {undoButton}
          </div>
        </div>
      )}
      {note && <p className="small muted">{note}</p>}
      {askForce && (
        <div className="notice stack" style={{ gap: 6 }}>
          <span className="small">You changed things after applying these fixes (scope, research or an added section). Undo will reverse those changes too, and anything typed into the added sections is lost.</span>
          <div className="row">
            <button type="button" className="btn btn-small btn-primary" disabled={busy} onClick={() => undo(true)}>Undo anyway</button>
            <button type="button" className="btn btn-small btn-quiet" onClick={() => setAskForce(false)}>Keep my changes</button>
          </div>
        </div>
      )}
      <ErrorText>{err}</ErrorText>
      {idle && !quiet && !hasList && !note && <p className="small muted">Nothing left to fix here. Record an expert's answer to a gap, restore something you ignored, or run the check again.</p>}
      {applying && (
        <div className="applying" role="status" aria-live="polite">
          <div className="applying-ring" aria-hidden="true"><span /></div>
          <strong>{applyPhase === "rechecking" ? "Checking what was found…" : "Applying your changes…"}</strong>
          {(applyPhase === "rechecking" || (proposals ?? []).some((p) => picked.has(p.id) && p.type === "research_gap")) && <StopButton small={false} onClick={stoppable.stop} />}
          <span className="small muted">
            {applyPhase === "rechecking" ? "Seeing which of the earlier findings the changes closed." : (() => {
              const n = (proposals ?? []).filter((p) => picked.has(p.id) && p.type === "research_gap").length;
              return n > 0 ? `Searching the web for ${n} ${n === 1 ? "gap" : "gaps"}. This can take a minute.` : "This only takes a moment.";
            })()}
          </span>
        </div>
      )}
      {!applying && proposals && proposals.length > 0 && (
        <>
          <ul className="finding-list">
            {proposals.map((p) => (
              <ProposalCard key={p.id} p={p} checked={picked.has(p.id)} busy={busy}
                costNote={p.type === "research_gap" && showCosts && gapCost !== null ? `about ${formatCost(gapCost)}` : ""}
                onToggle={(on) => setPicked((s) => { const n = new Set(s); if (on) n.add(p.id); else n.delete(p.id); return n; })}
                onIgnore={() => { setProposals((list) => (list ?? []).filter((x) => x.id !== p.id)); setPicked((s) => { const n = new Set(s); n.delete(p.id); return n; }); }} />
            ))}
          </ul>
          {/* Stays at the bottom of the screen while the cards scroll. */}
          <div className="apply-bar">
            <button type="button" className="btn btn-primary" disabled={busy || picked.size === 0 || Boolean(blocked)} onClick={apply}>
              {busy ? "Applying…" : `Apply ${picked.size} ${picked.size === 1 ? "change" : "changes"}`}
            </button>
            <span className="small muted">
              {blocked ?? (proposals.some((p) => picked.has(p.id) && p.type !== "reject_item" && p.type !== "add_section" && p.type !== "research_gap") ? "Scope changes confirm the scope again." : "")}
            </span>
            <span className="spacer" />
            {undoButton}
          </div>
        </>
      )}
    </div>
  );
}
