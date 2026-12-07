import { useEffect, useRef, useState } from "react";
import { callFunction, errorMessage, supabase } from "../lib/supabase";
import { must, useLoad } from "../lib/useLoad";
import { BLOCK_LABELS, type Analysis, type Block, type Contract, type Piece, type ResearchItem, type Section, type ThreadMessage } from "../lib/types";
import { CardForm, emptyCard } from "./CardForm";
import { AiAction, ClearButton, ErrorText, Loading, Modal } from "./ui";
import { cardDetail } from "../lib/cards";
import { SeoGeoPanel, type OutlineFix, type SeoGeoResult } from "./SeoGeoPanel";
import { ChatPanel } from "./ChatPanel";
import { normalise } from "../lib/recipes";
import { asDepth, blankMainWithSubs, DEPTH_LABELS, groupEnd, moveGroup, moveSub, setLevel, type Draft } from "../lib/outlineRows";
import { outlineView } from "../lib/stepViews";
import { useEditLock, withShortLock } from "../lib/locks";
import { isDeleting } from "../lib/deleting";
import { LockBanner } from "./LockBanner";
import { AnalysisPanel } from "./outline/AnalysisPanel";
import { StructureEditor } from "./outline/StructureEditor";
import { TitleFields } from "./outline/TitleFields";
import { key, outlineSig, savable, savedOutlineSig } from "../lib/outlineDraft";

/** Analysis of the reviewed research, then the outline (writer-owned, AI-suggested). */
export function OutlineStep({ piece, onAdvanced, onChanged }: { piece: Piece; onAdvanced: () => void; onChanged: () => void }) {
  const { data, error, reload } = useLoad(async () => {
    const [contract, sections, thread, approved, pending] = await Promise.all([
      supabase.from("piece_contracts").select("*").eq("piece_id", piece.id).single().then(must<Contract>),
      supabase.from("piece_sections").select("*").eq("piece_id", piece.id).order("position").then(must<Section[]>),
      // The conversation comes with the thread, in one trip.
      supabase.from("threads").select("id, thread_messages(*)").eq("piece_id", piece.id).eq("subject", "outline")
        .order("created_at", { referencedTable: "thread_messages" }).maybeSingle()
        .then(must<{ id: string; thread_messages: ThreadMessage[] } | null>),
      // The approved research as it is now, to tell when the saved check no longer matches it.
      supabase.from("research_items").select("id").eq("piece_id", piece.id).eq("scope", "piece").eq("status", "approved").then(must<{ id: string }[]>),
      // Research found for the gaps and waiting for the writer's decision.
      supabase.from("research_items").select("*, sources(id, url, title, published, in_library)").eq("piece_id", piece.id)
        .eq("scope", "piece").eq("status", "unreviewed").order("created_at").then(must<ResearchItem[]>),
    ]);
    const messages = thread?.thread_messages ?? [];
    return { contract, sections, messages, itemIds: approved.map((r) => r.id), pendingItems: pending };
  }, [piece.id]);

  const [draft, setDraft] = useState<Draft[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [answering, setAnswering] = useState<{ question: string } | null>(null);
  // Counts expert answers added to the research, so the check can say it is out of date.
  const [answeredCount, setAnsweredCount] = useState(0);
  const savedCard = useRef<string | null>(null);
  const savedQuote = useRef("");
  const [fixReply, setFixReply] = useState<string | null>(null);
  // The conversation can take over the screen; the outline then shows as a compact bar.
  const [chatOpen, setChatOpen] = useState(false);
  // The benchmark opened by hand over an outline that already exists.
  const [benchmarkOpen, setBenchmarkOpen] = useState(false);
  // The outline as it was before "Fix now" changed it, so the change can be undone.
  const [undo, setUndo] = useState<Draft[] | null>(null);
  const confirmed = Boolean(piece.outline_confirmed_at);
  // One person (or one Claude) at a time edits the outline. The lock is taken on the first edit.
  const lock = useEditLock(piece.id, "outline", null, !confirmed);
  // Someone saved a different outline while this tab was open: the writer chooses which one to keep.
  const [conflict, setConflict] = useState(false);
  const forceSave = useRef(false);
  useEffect(() => {
    if (data && draft && !confirmed && outlineSig(draft) !== outlineSig(data.sections)) void lock.ensure();
  }, [draft]);
  const recipe = normalise(piece.recipe);
  const aiThread = recipe.outline.mode === "free" && recipe.outline.ai_thread;

  // After a save or a fix changes the scope or sections, refresh the draft from the data that arrives next, without
  // blanking the screen (blanking remounts the analysis panel, which loses its undo information, and re-seeding from
  // the old data would show the previous outline again). Holds the data that was current when the change was made.
  const resync = useRef<unknown>(null);
  useEffect(() => {
    if (data && (draft === null || (resync.current !== null && data !== resync.current))) {
      resync.current = null;
      setDraft(data.sections.map((s) => ({ key: s.id, level: s.level === 3 ? 3 : 2, depth: asDepth(s.depth), heading: s.heading, purpose: s.purpose, expectation_ids: s.expectation_ids, structure: s.structure ?? [] })));
    }
  }, [data, draft]);

  // Edits are saved by themselves a moment after the writer stops typing. The draft is left as it is (not reloaded
  // from the server) so nothing typed while a save runs is lost.
  // The SEO & GEO results appear (at the top) only after the writer runs the checks.
  const [seoOpen, setSeoOpen] = useState(false);
  // What an AI action in the outline's header is doing right now, for the animation (null when none is).
  const [working, setWorking] = useState<string | null>(null);
  // Same for the Fix it chain in the SEO & GEO panel, which has several steps.
  const [fixWorking, setFixWorking] = useState<string | null>(null);
  const fixChain = useRef(false);
  // The working title before the SEO/GEO fix changed it, so Undo can put it back.
  // `to` is the title the fix set; Undo restores `from` only if the title is still `to` (not edited by hand since).
  const [undoTitle, setUndoTitle] = useState<{ from: string; to: string } | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "error">("idle");
  // The outline as it was when a save last failed: it isn't tried again until the writer changes something.
  const failedSig = useRef<string | null>(null);
  useEffect(() => {
    if (!data || !draft || confirmed || saveState === "saving" || busy || blankMainWithSubs(draft) || lock.other || conflict) return;
    const sig = outlineSig(draft);
    // Nothing left to save: a "keep my version" choice is spent.
    if (sig === outlineSig(data.sections)) forceSave.current = false;
    if (sig === outlineSig(data.sections) || sig === failedSig.current) return;
    const t = window.setTimeout(async () => {
      if (isDeleting(piece.id)) return;
      // Someone else may have taken the outline since the last edit: then nothing is saved, and the banner says why.
      if (!(await lock.ensure())) { forceSave.current = false; return; }
      if (isDeleting(piece.id)) return;
      // Is what is saved still what this tab loaded? If not, someone saved in between and this tab must not overwrite it unasked.
      if (!forceSave.current) {
        const saved = await savedOutlineSig(piece.id);
        if (saved !== null && saved !== outlineSig(data.sections)) { setConflict(true); return; }
      }
      forceSave.current = false;
      setSaveState("saving");
      try {
        const { error: err } = await supabase.rpc("save_outline", { target_piece: piece.id, sections: savable(draft) });
        if (err) throw err;
        failedSig.current = null;
        await reload();
        setSaveState("idle");
      } catch (e) {
        failedSig.current = sig;
        if (isDeleting(piece.id)) { setSaveState("idle"); return; }
        setActionError(errorMessage(e));
        setSaveState("error");
      }
    }, 1200);
    return () => window.clearTimeout(t);
  }, [draft, data, confirmed, saveState, busy, lock.other, conflict]);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!data || !draft) return <Loading />;
  const { contract, messages } = data;
  // Not saved yet (the editor saves by itself shortly after an edit).
  const dirty = outlineSig(draft) !== outlineSig(data.sections);
  // Read-only while confirmed, and while someone else holds the edit lock.
  const locked = confirmed || lock.other !== null;
  // Every section with a heading already has a content plan, so there is nothing for Plan section contents to do.
  const allPlanned = draft.filter((s) => s.heading.trim()).every((s) => s.structure.length > 0);
  const uncovered = contract.expectations.filter((e) => !draft.some((s) => s.expectation_ids.includes(e.id)));

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function save(list: Draft[] = draft!) {
    if (!(await lock.ensure())) throw new Error("Someone else is editing the outline. Take over from the banner to save your changes.");
    if (blankMainWithSubs(list)) throw new Error("Give the main heading above the sub-headings a name first (or remove it).");
    // While this runs, the automatic save waits, so the two never write at once.
    setSaveState("saving");
    try {
      const { error: err } = await supabase.rpc("save_outline", { target_piece: piece.id, sections: savable(list) });
      if (err) throw err;
      failedSig.current = null;
      resync.current = data;
      await reload();
    } finally {
      setSaveState("idle");
    }
  }

  // A section the AI keeps under the same heading stays the same section, so its text and research are kept. Each existing
  // section is matched once, so two headings that are the same stay two sections.
  const claimKeys = () => {
    const used = new Set<string>();
    return (heading: string) => {
      const k = draft.find((d) => !used.has(d.key) && d.heading.trim().toLowerCase() === heading.trim().toLowerCase())?.key ?? key();
      used.add(k);
      return k;
    };
  };
  const update = (k: string, patch: Partial<Draft>) => setDraft(draft.map((s) => (s.key === k ? { ...s, ...patch } : s)));
  // Sub-headings only exist in a free outline; the other kinds keep their fixed or single-section shape.
  const canNest = recipe.outline.mode === "free";
  const removeRow = (i: number) => {
    const end = draft[i].level === 3 ? i + 1 : groupEnd(draft, i);
    const gone = draft.slice(i, end);
    // A main heading takes its sub-headings with it, and each may have research and text waiting: ask first.
    if (gone.length > 1 && !window.confirm(`Remove "${draft[i].heading.trim() || "this section"}" and its ${gone.length - 1} ${gone.length === 2 ? "sub-heading" : "sub-headings"}?`)) return;
    setDraft([...draft.slice(0, i), ...draft.slice(end)]);
  };

  /**
   * "Create outline": the AI plans the sections from the confirmed scope and research, then what goes inside each one.
   * The result lands in the editor as a draft (saved, not confirmed); the outline it replaces can be put back with Undo.
   */
  async function createOutline(progress: (text: string) => void) {
    const before = draft ?? [];
    progress("Planning the sections…");
    const built = await callFunction<{ sections: { heading: string; purpose: string; expectations: number[]; sub_headings?: { heading: string; purpose: string; depth: string }[] }[] }>("ai", { task: "outline_build", piece_id: piece.id });
    // A section that is a set of items comes with a sub-heading for each, in order, right after it.
    const keyFor = claimKeys();
    const planned: Draft[] = built.sections.flatMap((s): Draft[] => [
      {
        key: keyFor(s.heading), level: 2, depth: "standard", heading: s.heading, purpose: s.purpose,
        expectation_ids: s.expectations.map((n) => contract.expectations[n - 1]?.id).filter((x): x is string => Boolean(x)),
        structure: [],
      },
      ...(canNest ? s.sub_headings ?? [] : []).map((h): Draft => ({
        key: keyFor(h.heading), level: 3, depth: asDepth(h.depth), heading: h.heading, purpose: h.purpose, expectation_ids: [], structure: [],
      })),
    ]);
    await save(planned);
    if (before.some((s) => s.heading.trim())) setUndo(before);
    setUndoTitle(null);
    progress("Planning what goes in each section…");
    const subCount = planned.filter((s) => s.level === 3).length;
    let note = subCount > 0
      ? `The outline is ready, with ${subCount} ${subCount === 1 ? "sub-heading" : "sub-headings"} under ${planned.filter((s, i) => s.level === 2 && planned[i + 1]?.level === 3).length} of its sections. Each gets its own research and writing. Edit it as you like, then confirm it.`
      : "The outline is ready. Edit it as you like, then confirm it.";
    let structured = true;
    try {
      const st = await callFunction<{ sections: { position: number; blocks: Block[] }[] }>("ai", { task: "outline_structure", piece_id: piece.id });
      await save(planned.map((s, i) => ({ ...s, structure: st.sections.find((x) => x.position === i + 1)?.blocks ?? [] })));
    } catch (e) {
      // The sections are saved; only the planning inside them is missing.
      structured = false;
      note = `The sections are ready, but planning what goes in each one didn't finish (${errorMessage(e)}). Use Plan section contents to try again.`;
    }
    // The search and answer-engine checks run here, once, and what they find is fixed. After this the writer edits the
    // outline and runs the checks again themselves, from the button at the top.
    if (structured && recipe.outline.seo_geo_check) {
      let fixed = 0;
      try {
        progress("Checking the outline for search and answer engines…");
        await callFunction("ai", { task: "seo_geo_check", piece_id: piece.id, scope: "outline" });
        const { data: row } = await supabase.from("pieces").select("seo_geo_outline").eq("id", piece.id).single();
        const improve = ((row?.seo_geo_outline as SeoGeoResult | null)?.checks ?? []).filter((c) => c.status === "improve").length;
        if (improve > 0) {
          progress(`Fixing ${improve} ${improve === 1 ? "thing" : "things"} the checks found…`);
          const fix = await callFunction<OutlineFix>("ai", { task: "seo_fix", piece_id: piece.id, scope: "outline" });
          await save(outlineFromFix(fix));
          fixed = improve;
          // Only the issues that were flagged are checked again, not the whole outline.
          progress("Checking the fixed issues again…");
          const v = await callFunction<{ closed: number; open: number }>("ai", { task: "seo_geo_verify", piece_id: piece.id });
          note = `The outline is ready. The search and answer-engine checks flagged ${improve} ${improve === 1 ? "issue" : "issues"}; the AI made small changes, and ${v.closed} ${v.closed === 1 ? "is" : "are"} now fixed${v.open > 0 ? `, ${v.open} still open` : ""}. Edit the outline as you like, then run the checks again yourself.`;
          if (v.open > 0) setSeoOpen(true);
        } else {
          note = "The outline is ready, and it passed the search and answer-engine checks. Edit it as you like, then run the checks again yourself.";
        }
      } catch (e) {
        // The fix is in but the check on it didn't finish: show the panel so the writer can see where things stand.
        if (fixed > 0) setSeoOpen(true);
        note = fixed > 0
          ? `The outline is ready, and the AI made small changes for ${fixed} ${fixed === 1 ? "thing" : "things"} the search and answer-engine checks found. The final check didn't finish (${errorMessage(e)}); use Run SEO & GEO Checks to see where it stands.`
          : `The outline is ready, but the search and answer-engine checks didn't finish (${errorMessage(e)}). Use Run SEO & GEO Checks to try again.`;
      }
    }
    onChanged();
    setFixReply(note);
  }

  /** Ignores (or brings back) one issue in the SEO and GEO results. Fix it and the re-check leave ignored ones alone. */
  async function ignoreSeo(check: string, value: boolean) {
    await act(async () => {
      // Read the saved results again, so a quick second click doesn't overwrite the first.
      const { data: row } = await supabase.from("pieces").select("seo_geo_outline").eq("id", piece.id).single();
      const cur = row?.seo_geo_outline as SeoGeoResult | null;
      if (!cur) return;
      must(await supabase.from("pieces").update({
        seo_geo_outline: { ...cur, checks: cur.checks.map((c) => (c.check === check ? { ...c, ignored: value || undefined } : c)) },
      }).eq("id", piece.id).select("id"));
      onChanged();
    });
  }

  /** The AI's revised outline from the SEO/GEO fix, as editor sections. */
  function outlineFromFix(fix: OutlineFix): Draft[] {
    const keyFor = claimKeys();
    return fix.sections.map((s) => ({
      key: keyFor(s.heading),
      level: s.level === 3 ? 3 : 2,
      depth: asDepth(s.depth),
      heading: s.heading,
      purpose: s.purpose,
      expectation_ids: s.expectations.map((n) => contract.expectations[n - 1]?.id).filter((x): x is string => Boolean(x)),
      structure: s.blocks,
    }));
  }

  // The benchmark comes first. Once the writer finalizes it, it gives way to the outline editor. A format with no
  // benchmark, or an outline that is already confirmed, goes straight to the editor.
  const benchmarkDone = Boolean((piece.analysis as Analysis | null)?.benchmark_done);
  const { showBenchmark, showOutline, offerBenchmark, offerBack } = outlineView({
    analysisEnabled: recipe.analysis.enabled, confirmed, benchmarkDone, hasOutline: data.sections.length > 0, benchmarkOpen,
  });

  return (
    <div className="stack-lg">
      {recipe.analysis.enabled && !confirmed && benchmarkDone && (
        <div className="row notice" style={{ alignItems: "center" }}>
          <span className="small">The benchmark of your scope and research is finished.</span>
          <span className="spacer" />
          <button type="button" className="btn btn-small" disabled={busy} onClick={() => act(async () => {
            const { benchmark_done: _done, ...rest } = (piece.analysis ?? {}) as Analysis;
            must(await supabase.from("pieces").update({ analysis: rest }).eq("id", piece.id).select("id"));
            // The outline stays saved, so the benchmark is opened over it by hand.
            setBenchmarkOpen(true);
            onChanged();
          })}>Show the benchmark</button>
        </div>
      )}
      {offerBenchmark && (
        <div className="row notice" style={{ alignItems: "center" }}>
          <span className="small">The benchmark of your scope and research against the topic hasn't been run for this outline.</span>
          <span className="spacer" />
          <button type="button" className="btn btn-small" disabled={busy} onClick={() => setBenchmarkOpen(true)}>Run the benchmark</button>
        </div>
      )}
      {offerBack && (
        <div className="row notice" style={{ alignItems: "center" }}>
          <span className="small">Your outline is saved. Creating a new one from the benchmark replaces it.</span>
          <span className="spacer" />
          <button type="button" className="btn btn-small" onClick={() => setBenchmarkOpen(false)}>Back to the outline</button>
        </div>
      )}
      {showBenchmark && (
        <AnalysisPanel
          piece={piece}
          onRan={onChanged}
          onAnswer={(q) => setAnswering({ question: q })}
          blocked={dirty ? "Save your outline edits first" : null}
          coveredIds={data.sections.flatMap((s) => s.expectation_ids)}
          answeredCount={answeredCount}
          currentItemIds={data.itemIds}
          pendingItems={data.pendingItems}
          currentPointIds={contract.expectations.map((e) => e.id)}
          hasOutline={draft.some((s) => s.heading.trim())}
          createOutline={createOutline}
          onOutlineChanged={() => { resync.current = data; void reload(); }}
        />
      )}

      {showOutline && <>
      {/* Shown at the top after the checks are run: only what needs improving, with Fix it. */}
      {seoOpen && !confirmed && recipe.outline.seo_geo_check && piece.seo_geo_outline && (
        <SeoGeoPanel piece={piece} scope="outline" result={piece.seo_geo_outline} hideRun
          disabled={dirty || saveState === "saving" || data.sections.length === 0} reason="Saving…" onDone={onChanged}
          onClose={() => setSeoOpen(false)}
          working={fixWorking}
          // The animation starts with the AI's work; if that fails, nothing else follows, so it stops here.
          onFixBusy={(b) => { if (b) setFixWorking("Finding small changes to make…"); else if (!fixChain.current) setFixWorking(null); }}
          onFixOutline={(fix) => {
            const before = draft;
            const next = outlineFromFix(fix);
            const oldTitle = piece.title;
            // The AI's small changes are applied and saved in one step (the previous outline, and title, are kept for Undo);
            // then only the flagged issues are checked again, and the panel shows what is left.
            fixChain.current = true;
            void act(async () => {
              try {
                setFixWorking("Applying the changes…");
                await save(next);
                setUndo(before);
                if (fix.title) {
                  must(await supabase.from("pieces").update({ title: fix.title }).eq("id", piece.id).select("id"));
                  setUndoTitle({ from: oldTitle, to: fix.title });
                } else {
                  setUndoTitle(null);
                }
                setFixWorking("Checking the flagged issues again…");
                try {
                  await callFunction("ai", { task: "seo_geo_verify", piece_id: piece.id });
                } catch (e) {
                  setActionError(`Couldn't check the flagged issues again (${errorMessage(e)}). Run the checks again to see where they stand.`);
                }
                onChanged();
                const s = fix.summary;
                const changed = Boolean(fix.title) || Boolean(s && (s.edited || s.added || s.moved || s.blocks));
                setFixReply(changed ? "The outline is updated." : "Nothing in the outline could be changed for these issues.");
              } finally {
                fixChain.current = false;
                setFixWorking(null);
              }
            });
          }}
          onIgnore={ignoreSeo} />
      )}
      <div className={`workbench${chatOpen && !confirmed && aiThread ? " chat-open" : " no-rail"}`}>
        {chatOpen && !confirmed && aiThread ? (
          <div className="scope-bar">
            <div className="stack" style={{ gap: 2, minWidth: 0 }}>
              <span className="small muted">Outline · {dirty || saveState === "saving" ? "Saving…" : "Draft"}</span>
              <strong className="clip">{draft.filter((s) => s.heading.trim()).map((s) => s.heading.trim()).join(" · ") || "No sections yet"}</strong>
              <span className="small muted">{draft.filter((s) => s.heading.trim()).length} sections</span>
            </div>
            <button type="button" className="btn btn-small" onClick={() => setChatOpen(false)}>Edit outline</button>
          </div>
        ) : (
        <section className="doc-surface" aria-label="Outline">
          <header>
            <strong>Outline</strong>
            {confirmed ? <span className="tag ok">Confirmed</span> : <span className="tag">Draft</span>}
            <span className="spacer" />
            {confirmed && piece.stage === "writing" && recipe.outline.mode !== "off" && (
              <button type="button" className="btn btn-small" disabled={busy} onClick={() => {
                void act(async () => {
                  const { error: err } = await supabase.rpc("reopen_outline", { target_piece: piece.id });
                  if (err) throw err;
                  setUndo(null);
                  setFixReply(null);
                  setSeoOpen(false);
                  onChanged();
                });
              }}>Reopen outline</button>
            )}
            <ClearButton what="the outline" label="Clear outline"
                consequence={`Every section and sub-heading is removed.${data.sections.some((s) => s.content.trim()) ? " Text already written in those sections is deleted with them." : ""} The scope and the research stay.`}
                disabledReason={confirmed ? "Reopen the outline to clear it" : lock.other ? "Someone else is editing the outline" : busy || saveState === "saving" ? "Wait for the save to finish"
                  : draft.length === 0 && data.sections.length === 0 ? "The outline is already empty" : null}
                onConfirm={async () => {
                  await save([]);
                  setDraft([]);
                  setUndo(null);
                  setFixReply(null);
                  setSeoOpen(false);
                  onChanged();
                }} />
            {!locked && (saveState === "error" && dirty
              ? <span className="small" style={{ color: "var(--flag, #b3261e)" }}>Couldn't save. Your edits are kept here; change something to try again.</span>
              : (dirty || saveState === "saving") && <span className="small faint">Saving…</span>)}
            {!locked && recipe.outline.mode !== "off" && draft.some((s) => s.heading.trim()) && (
              <AiAction<{ sections: { position: number; blocks: Block[] }[] }>
                label="Plan section contents"
                primary={false}
                small
                reasonAsTitle
                disabled={dirty || saveState === "saving" || allPlanned}
                reason={saveState === "error" ? "Your last edit couldn't be saved" : allPlanned ? "Every section has a content plan" : "Saving…"}
                // Only sections that have none are planned; the plans you already have are left as they are.
                payload={{ task: "outline_structure", piece_id: piece.id, only_missing: true }}
                onBusyChange={(b) => setWorking(b ? "Planning what goes in each section…" : null)}
                onDone={(r) => {
                  // Sections the AI planned get their blocks; they are saved by themselves like any other edit. The
                  // positions count only sections with a heading, as the server does.
                  let n = 0;
                  setDraft(draft.map((s) => {
                    if (!s.heading.trim()) return s;
                    n += 1;
                    const blocks = r.sections.find((x) => x.position === n)?.blocks;
                    return blocks?.length ? { ...s, structure: blocks } : s;
                  }));
                  setUndo(null);
                  setFixReply(null);
                }}
              />
            )}
            {!locked && recipe.outline.seo_geo_check && (
              <AiAction label="Run SEO & GEO Checks" primary={false} small reasonAsTitle disabled={dirty || saveState === "saving" || data.sections.length === 0}
                reason="Saving…" payload={{ task: "seo_geo_check", piece_id: piece.id, scope: "outline" }} onDone={() => { setSeoOpen(true); onChanged(); }}
                onBusyChange={(b) => setWorking(b ? "Running the search and answer-engine checks…" : null)} />
            )}
            {!locked && aiThread && <button type="button" className="btn btn-small btn-primary" onClick={() => setChatOpen(true)}>Ask AI</button>}
          </header>
          <div className="stack" style={{ padding: "18px 20px 22px" }}>
            {recipe.outline.mode === "fixed" && (
              <p className="small muted">This format starts from a fixed outline. Adjust the headings if this piece needs it.</p>
            )}
            {/* The working title and primary keyword, here so anything the SEO & GEO checks say about them can be fixed in place. */}
            {(recipe.outline.seo_geo_check || piece.primary_keyword) && <TitleFields piece={piece} disabled={locked} onSaved={onChanged} ensure={lock.ensure} />}
            {lock.other && (
              <LockBanner holder={lock.other} what="the outline" unsaved={dirty} problem={lock.problem} onTakeOver={() => void lock.takeOver()}
                onDiscard={() => { resync.current = data; void reload(); }} />
            )}
            {conflict && (
              <div className="notice row" role="alert" style={{ alignItems: "center", flexWrap: "wrap" }}>
                <span className="small"><strong>The outline changed while you were editing.</strong> Someone else saved a different version. Your edits are not saved yet.</span>
                <span className="spacer" />
                <button type="button" className="btn btn-small" onClick={() => { setConflict(false); resync.current = data; void reload(); }}>Use the saved version</button>
                <button type="button" className="btn btn-quiet btn-small" onClick={() => { forceSave.current = true; setConflict(false); }}>Keep my version</button>
              </div>
            )}
            <p className="small muted">
              Each section says which contract expectations it is responsible for. Those are what it gets checked
              against after you write it.
            </p>
            {working && (
              <div className="applying" role="status" aria-live="polite">
                <div className="applying-ring" aria-hidden="true"><span /></div>
                <strong>{working}</strong>
                <span className="small muted">This can take a minute.</span>
              </div>
            )}
            <ol className="expectations outline-list" style={working ? { opacity: 0.45, pointerEvents: "none" } : undefined}>
              {draft.map((s, i) => {
                const sub = s.level === 3;
                // A main heading moves with its sub-headings, so "last" and "first" are about main headings.
                const canUp = (sub ? moveSub(draft, i, -1) : moveGroup(draft, i, -1)) !== draft;
                const canDown = (sub ? moveSub(draft, i, 1) : moveGroup(draft, i, 1)) !== draft;
                return (
                <li key={s.key} className={sub ? "outline-sub" : undefined}>
                  {/* One card per section: the heading with its controls, what it is for, the points it serves, and what goes in it. A sub-heading is a smaller card under its main heading. */}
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
                      {contract.expectations.map((e, n) => (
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
              })}
            </ol>
            {!locked && (
              <div>
                <button type="button" className="btn btn-small" onClick={() => setDraft([...draft, { key: key(), level: 2, depth: "standard", heading: "", purpose: "", expectation_ids: [], structure: [] }])}>
                  Add section
                </button>
              </div>
            )}
            {fixReply && (
              <p className="notice small row">
                <span>{fixReply}</span>
                {undo && <button type="button" className="btn btn-small" disabled={busy} onClick={() => act(async () => {
                  await save(undo);
                  if (undoTitle !== null) {
                    // Put the old title back only if nobody has changed it since the fix did.
                    if (piece.title === undoTitle.to) {
                      must(await supabase.from("pieces").update({ title: undoTitle.from }).eq("id", piece.id).select("id"));
                    }
                    setUndoTitle(null);
                    onChanged();
                  }
                  setUndo(null);
                  setFixReply("Reverted to your previous outline.");
                })}>Undo</button>}
              </p>
            )}
            {blankMainWithSubs(draft) && (
              <p className="notice small">A main heading with sub-headings needs a name before the outline can be saved. Name it, or remove it.</p>
            )}
            {uncovered.length > 0 && draft.length > 0 && (
              <p className="notice small">
                Not covered by any section: {uncovered.map((e) => `"${e.text}"`).join("; ")}
              </p>
            )}
            <ErrorText>{actionError}</ErrorText>
            {!locked && (
              <div className="row">
                <button type="button" className="btn btn-primary" disabled={busy || draft.length === 0} onClick={() => act(async () => {
                  if (dirty) await save();
                  const { error: err } = await supabase.rpc("confirm_outline", { target_piece: piece.id });
                  if (err) throw err;
                  setSeoOpen(false);
                  onAdvanced();
                })}>
                  Confirm outline
                </button>
                <span className="small muted">Then each section is researched, briefed and written in turn.</span>
              </div>
            )}
          </div>
        </section>
        )}

        {!confirmed && aiThread && chatOpen && (
          <ChatPanel
            messages={messages}
            kind="outline"
            pieceId={piece.id}
            placeholder={messages.length ? "Ask anything, or tell the AI what to change" : "Ask for a first outline, or chat about anything"}
            beforeSend={dirty ? () => act(save) : undefined}
            onSent={() => reload()}
            onMinimize={() => setChatOpen(false)}
            copyText={(m) => [m.content, ...(m.payload?.sections ? ["", ...m.payload.sections.map((s, i) => `${i + 1}. ${s.heading}: ${s.purpose}`)] : [])].join("\n")}
            renderExtra={(m) => m.payload?.sections ? (
              <details>
                <summary className="small">Suggested outline ({m.payload.sections.length} sections)</summary>
                <ol className="small">{m.payload.sections.map((s, i) => <li key={i}><strong>{s.heading}</strong>: {s.purpose}</li>)}</ol>
                <button type="button" className="btn btn-small btn-primary" onClick={() => {
                  // Only what changed is updated: a section the AI left as it was stays exactly as it is, including the
                  // content plan. A changed section keeps its content plan too, unless it is new.
                  const norm = (h: string) => h.trim().toLowerCase();
                  const sameSet = (x: string[], y: string[]) => x.length === y.length && x.every((id) => y.includes(id));
                  const incoming = m.payload!.sections!.map((s, n) => {
                    // The first section is always a main heading; sub-headings only in a free outline.
                    const level: 2 | 3 = n > 0 && canNest && s.level === 3 ? 3 : 2;
                    return {
                      level,
                      depth: asDepth(s.depth),
                      heading: s.heading,
                      purpose: s.purpose,
                      expectation_ids: level === 3 ? [] : s.expectations.map((x) => contract.expectations[x - 1]?.id).filter((x): x is string => Boolean(x)),
                    };
                  });
                  let changed = 0;
                  // Each existing section is matched once, so two sections with the same heading stay two sections.
                  const used = new Set<string>();
                  const merged: Draft[] = incoming.map((inc) => {
                    const old = draft.find((d) => !used.has(d.key) && norm(d.heading) === norm(inc.heading));
                    if (old) used.add(old.key);
                    if (old && old.purpose.trim() === inc.purpose.trim() && sameSet(old.expectation_ids, inc.expectation_ids) && old.level === inc.level && old.depth === inc.depth) return old;
                    changed += 1;
                    return { ...inc, key: old?.key ?? key(), structure: old?.structure ?? [] };
                  });
                  const dropped = draft.filter((d) => d.heading.trim() && !incoming.some((inc) => norm(inc.heading) === norm(d.heading))).length;
                  const before = draft;
                  setUndo(before);
                  setUndoTitle(null);
                  setDraft(merged);
                  setFixReply(`Updated ${changed} of ${merged.length} sections${dropped ? ` and removed ${dropped}` : ""}. The others are untouched.`);
                  setChatOpen(false);
                }}>
                  Use this outline
                </button>
              </details>
            ) : null}
          />
        )}
      </div>

      </>}

      {answering && (
        <Modal title="Add the expert's answer to this piece's research" onClose={() => { savedCard.current = null; setActionError(null); setAnswering(null); }}>
          <p className="small muted">Question: {answering.question}</p>
          <ErrorText>{actionError}</ErrorText>
          <p className="small muted">The answer is saved as an insight card in your library and added to this piece's research as an approved item, so the next check counts it.</p>
          <CardForm
            initial={{ ...emptyCard("opinion"), detail: "" }}
            submitLabel="Save and add to research"
            onCancel={() => { savedCard.current = null; setActionError(null); setAnswering(null); }}
            onSubmit={async (f) => {
              setActionError(null);
              try {
                // The card is saved once; if adding it to the research fails, a retry reuses it instead of making a copy.
                if (!savedCard.current) {
                  const { data: auth } = await supabase.auth.getUser();
                  const card = must(await supabase.from("cards").insert({ ...f, company_id: piece.company_id, created_by: auth.user!.id, origin: "manual" }).select("id, claim, detail").single()) as { id: string; claim: string; detail: string };
                  savedCard.current = card.id;
                  savedQuote.current = cardDetail(card.claim, card.detail);
                }
                // The writer is the one giving this answer, so it is added as approved.
                await withShortLock(piece.id, "research", async () => {
                  const { error: e } = await supabase.rpc("add_answer_to_research", { target_piece: piece.id, card: savedCard.current, item_quote: savedQuote.current });
                  if (e) throw e;
                });
                savedCard.current = null;
                setAnsweredCount((n) => n + 1);
                onChanged();
                await reload();
                setAnswering(null);
              } catch (e) {
                // Keep the form open so nothing typed is lost.
                setActionError(`${savedCard.current ? "The answer is saved as an insight card, but it isn't in the research yet: " : ""}${errorMessage(e)}`);
              }
            }}
          />
        </Modal>
      )}
    </div>
  );
}
