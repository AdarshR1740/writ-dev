import { useEffect, useRef, useState } from "react";
import { callFunction, errorMessage, supabase } from "../lib/supabase";
import { must, useLoad } from "../lib/useLoad";
import { type Analysis, type Block, type Contract, type Piece, type ResearchItem, type Section, type ThreadMessage } from "../lib/types";
import { AiAction, ClearButton, ErrorText, Loading } from "./ui";
import { SeoGeoPanel, type OutlineFix, type SeoGeoResult } from "./SeoGeoPanel";
import { ChatPanel } from "./ChatPanel";
import { normalise } from "../lib/recipes";
import { asDepth, blankMainWithSubs, groupEnd, type Draft } from "../lib/outlineRows";
import { outlineView } from "../lib/stepViews";
import { useEditLock } from "../lib/locks";
import { BeatsStep } from "./BeatsStep";
import { LockBanner } from "./LockBanner";
import { AnalysisPanel } from "./outline/AnalysisPanel";
import { OutlineRow } from "./outline/OutlineRow";
import { ExpertAnswerModal } from "./outline/ExpertAnswerModal";
import { TitleFields } from "./outline/TitleFields";
import { useOutlineAutosave } from "../lib/useOutlineAutosave";
import { key, outlineSig } from "../lib/outlineDraft";
import { claimKeys, createOutlineFlow, draftFromFix, mergeSuggested } from "../lib/outlineBuild";
import { useDialogs } from "./Dialogs";

type Props = { piece: Piece; onAdvanced: () => void; onChanged: () => void };

/** The Outline step: beats for a post, sections for everything else. */
export function OutlineStep(props: Props) {
  return normalise(props.piece.recipe).outline.mode === "beats" ? <BeatsStep {...props} /> : <SectionsOutline {...props} />;
}

/** Analysis of the reviewed research, then the outline (writer-owned, AI-suggested). */
function SectionsOutline({ piece, onAdvanced, onChanged }: Props) {
  const { confirm } = useDialogs();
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
  const { saveState, conflict, setConflict, keepMine, save } = useOutlineAutosave({
    pieceId: piece.id, data, draft, confirmed, busy, lock, resync, reload, setActionError,
  });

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

  const update = (k: string, patch: Partial<Draft>) => setDraft(draft.map((s) => (s.key === k ? { ...s, ...patch } : s)));
  // Sub-headings only exist in a free outline; the other kinds keep their fixed or single-section shape.
  const canNest = recipe.outline.mode === "free";
  const removeRow = async (i: number) => {
    const end = draft[i].level === 3 ? i + 1 : groupEnd(draft, i);
    const gone = draft.slice(i, end);
    // A main heading takes its sub-headings with it, and each may have research and text waiting: ask first.
    const name = draft[i].heading.trim() || "this section";
    if (gone.length > 1 && !(await confirm({ title: `Remove "${name}"?`, message: `Its ${gone.length - 1} ${gone.length === 2 ? "sub-heading goes" : "sub-headings go"} with it.`, confirmLabel: "Remove", danger: true }))) return;
    // The writer may have edited while the dialog was open: remove from the current draft, found again by its key.
    const rowKey = draft[i].key;
    setDraft((cur) => {
      if (!cur) return cur;
      const at = cur.findIndex((s) => s.key === rowKey);
      if (at < 0) return cur;
      return [...cur.slice(0, at), ...cur.slice(cur[at].level === 3 ? at + 1 : groupEnd(cur, at))];
    });
  };

  const createOutline = (progress: (text: string) => void, signal?: AbortSignal) => createOutlineFlow({
    pieceId: piece.id, draft, expectations: contract.expectations, canNest, seoGeoCheck: recipe.outline.seo_geo_check, save, progress, signal,
    setUndo, clearUndoTitle: () => setUndoTitle(null), openSeo: () => setSeoOpen(true), onChanged, setNote: setFixReply,
  });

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

  const outlineFromFix = (fix: OutlineFix): Draft[] => draftFromFix(fix, contract.expectations, claimKeys(draft));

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
                <button type="button" className="btn btn-quiet btn-small" onClick={keepMine}>Keep my version</button>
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
              {draft.map((s, i) => (
                <OutlineRow key={s.key} draft={draft} i={i} locked={locked} canNest={canNest} expectations={contract.expectations}
                  setDraft={setDraft} update={update} removeRow={removeRow} />
              ))}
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
                  const r = mergeSuggested(draft, m.payload!.sections!, contract.expectations, canNest);
                  setUndo(draft);
                  setUndoTitle(null);
                  setDraft(r.merged);
                  setFixReply(r.note);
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
        <ExpertAnswerModal question={answering.question} pieceId={piece.id} companyId={piece.company_id} error={actionError} setError={setActionError}
          onClose={() => setAnswering(null)}
          onAdded={async () => { setAnsweredCount((n) => n + 1); onChanged(); await reload(); setAnswering(null); }} />
      )}
    </div>
  );
}
