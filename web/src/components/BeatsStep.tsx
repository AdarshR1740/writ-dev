import { useEffect, useRef, useState } from "react";
import { callFunction, errorMessage, StoppedError, supabase } from "../lib/supabase";
import { must, useLoad } from "../lib/useLoad";
import { type Piece, type Section } from "../lib/types";
import { BEAT_LINE_MAX, BEAT_NAME_MAX, beatsOf, beatsProblem, beatsSig, blankBeat, MAX_BEATS, savableBeats, type Beat } from "../lib/beats";
import { isDeleting } from "../lib/deleting";
import { useEditLock } from "../lib/locks";
import { DragGrip, dragList, useDragId } from "./DragList";
import { GrowTextarea } from "./GrowTextarea";
import { LockBanner } from "./LockBanner";
import { ErrorText, Loading } from "./ui";

const FAILED = "Couldn't suggest beats. Your beats have not changed. Try again, or fill them in yourself.";

/** The Outline step of a post: its order, as a short list of beats. The post itself is one text with no headings. */
export function BeatsStep({ piece, onAdvanced, onChanged }: { piece: Piece; onAdvanced: () => void; onChanged: () => void }) {
  const readSection = async () => must<Section[]>(await supabase.from("piece_sections").select("*").eq("piece_id", piece.id).order("position"))[0] ?? null;
  const { data: section, error, reload } = useLoad(async () => ({ row: await readSection() }), [piece.id]);

  const confirmed = Boolean(piece.outline_confirmed_at);
  // One person (or one Claude) at a time edits the beats. They belong to the outline's lock.
  const lock = useEditLock(piece.id, "outline", null, !confirmed);
  const [draft, setDraft] = useState<Beat[] | null>(null);
  // The beats as last loaded or saved here, to tell what is unsaved and whether someone else saved in between.
  const [saved, setSavedState] = useState("");
  // The same, readable at once by a save that was waiting for another one to end.
  const savedNow = useRef("");
  const setSaved = (sig: string) => { savedNow.current = sig; setSavedState(sig); };
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const [saveState, setSaveState] = useState<"idle" | "saving" | "error">("idle");
  const dragState = useDragId();
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [undo, setUndo] = useState<Beat[] | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // A save that failed isn't tried again until the writer changes something.
  const failedSig = useRef<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const load = (beats: Beat[]) => { setDraft(beats); setSaved(beatsSig(beats)); setConflict(false); };
  useEffect(() => {
    if (section) load(beatsOf(section.row?.structure));
  }, [section]);

  const dirty = draft !== null && beatsSig(draft) !== saved;

  /** Saves a list, unless someone else saved a different one since it was loaded. Returns whether it was saved. One save at a time. */
  function save(list: Beat[], over = false): Promise<boolean> {
    const run = queue.current.then(() => saveNow(list, over));
    queue.current = run.catch(() => {});
    return run;
  }

  async function saveNow(list: Beat[], over: boolean): Promise<boolean> {
    // The save before this one may have been the same list.
    if (!over && beatsSig(list) === savedNow.current) return true;
    if (!(await lock.ensure())) throw new Error("Someone else is editing the outline. Take over from the banner to save your changes.");
    if (!over) {
      const now = await readSection();
      if (beatsSig(beatsOf(now?.structure)) !== savedNow.current) { setConflict(true); return false; }
    }
    setSaveState("saving");
    try {
      const { error: err } = await supabase.rpc("save_outline", { target_piece: piece.id, sections: [{ id: section?.row?.id, heading: piece.title, structure: savableBeats(list) }] });
      if (err) throw err;
      failedSig.current = null;
      setSaved(beatsSig(list));
      setSaveState("idle");
      setActionError(null);
      return true;
    } catch (e) {
      failedSig.current = beatsSig(list);
      setSaveState("error");
      throw e;
    }
  }

  useEffect(() => {
    if (!dirty) return;
    void lock.ensure();
  }, [draft]);

  // Edits are saved by themselves a moment after the writer stops typing.
  useEffect(() => {
    if (!draft || !dirty || confirmed || busy || suggesting || saveState === "saving" || lock.other || conflict || beatsSig(draft) === failedSig.current) return;
    const t = window.setTimeout(() => {
      if (isDeleting(piece.id)) return;
      save(draft).catch((e) => { if (!isDeleting(piece.id)) setActionError(errorMessage(e)); });
    }, 1200);
    return () => window.clearTimeout(t);
  }, [draft, saved, confirmed, busy, suggesting, saveState, lock.other, conflict]);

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

  const locked = confirmed || lock.other !== null;
  // Nothing can be typed while the beats are being suggested or confirmed: it would be lost.
  const still = locked || suggesting || busy;
  const edit = (list: Beat[]) => { setDraft(list); setNote(null); setUndo(null); };
  const drag = dragList(dragState, draft ?? [], edit);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!section || !draft) return <Loading />;
  const set = (id: string, patch: Partial<Beat>) => edit(draft.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  const problem = beatsProblem(draft);
  const full = draft.length >= MAX_BEATS;

  async function suggest() {
    const before = draft!;
    const ctl = new AbortController();
    abort.current = ctl;
    setSuggesting(true);
    setActionError(null);
    setNote(null);
    setUndo(null);
    try {
      // The AI reads the saved beats, so the last edits go first.
      if (dirty && !(await save(before))) return;
      const r = await callFunction<{ beats?: { name: string; note: string }[] }>("ai", { task: "beats_suggest", piece_id: piece.id }, { signal: ctl.signal });
      if (!r.beats?.length) { setActionError(FAILED); return; }
      setDraft(r.beats.map((b) => ({ ...blankBeat(), name: b.name, note: b.note })));
      setUndo(before);
      setNote("The beats are updated.");
    } catch (e) {
      if (e instanceof StoppedError) setNote("Stopped. Your beats have not changed.");
      else {
        const why = errorMessage(e);
        setActionError(/AI budget/.test(why) ? why : `${FAILED} (${why})`);
      }
    } finally {
      abort.current = null;
      setSuggesting(false);
    }
  }

  return (
    <section className="doc-surface" aria-label="Beats">
      <header>
        <strong>Beats</strong>
        {confirmed ? <span className="tag ok">Confirmed</span> : <span className="tag">Draft</span>}
        <span className="spacer" />
        {!locked && (saveState === "error" && dirty
          ? <span className="small error">Couldn't save. Your edits are kept here; change something to try again.</span>
          : (dirty || saveState === "saving") && <span className="small faint">Saving…</span>)}
        {confirmed && piece.stage === "writing" && (
          <button type="button" className="btn btn-small" disabled={busy} onClick={() => void act(async () => {
            const { error: err } = await supabase.rpc("reopen_outline", { target_piece: piece.id });
            if (err) throw err;
            onChanged();
          })}>Reopen outline</button>
        )}
        {!locked && (suggesting
          ? <button type="button" className="btn btn-small" onClick={() => abort.current?.abort()}>Stop</button>
          : <button type="button" className="btn btn-small" disabled={busy || conflict || saveState === "saving"} onClick={() => void suggest()}>Suggest beats</button>)}
      </header>
      <div className="stack scope-part" style={{ gap: 16 }}>
        {lock.other && <LockBanner holder={lock.other} what="the outline" unsaved={dirty} problem={lock.problem} onTakeOver={() => void lock.takeOver()} onDiscard={() => void reload()} />}
        {conflict && (
          <div className="notice row" role="alert" style={{ alignItems: "center", flexWrap: "wrap" }}>
            <span className="small"><strong>The outline changed while you were editing.</strong> Someone else saved a different version. Your edits are not saved yet.</span>
            <span className="spacer" />
            <button type="button" className="btn btn-small" onClick={() => void reload()}>Use the saved version</button>
            <button type="button" className="btn btn-quiet btn-small" onClick={() => void act(async () => { if (await save(draft, true)) setConflict(false); })}>Keep my version</button>
          </div>
        )}
        {confirmed ? (
          <ol className="scope-points">
            {draft.map((b, i) => <li key={b.id}><span className="scope-n" aria-hidden="true">{i + 1}</span><span><strong>{b.name}</strong>: {b.note}</span></li>)}
          </ol>
        ) : <>
          <div className="row">
            <span className="small muted">The order of the post, and what goes in each part. The names never appear in the post.</span>
            <span className="spacer" />
            {draft.length > 1 && <span className="small muted">Drag to reorder</span>}
          </div>
          {suggesting && (
            <div className="applying" role="status" aria-live="polite">
              <div className="applying-ring" aria-hidden="true"><span /></div>
              <strong>Suggesting beats…</strong>
              <span className="small muted">This can take a minute.</span>
            </div>
          )}
          {draft.length === 0 && !suggesting && <p className="muted">No beats yet. Add one, or let AI suggest them.</p>}
          <ol className="scope-edit beats-edit" {...drag.list} style={suggesting ? { opacity: 0.45 } : undefined}>
            {draft.map((b, i) => {
              const nameless = Boolean(b.note.trim()) && !b.name.trim();
              return (
                <li key={b.id} {...drag.row(b.id)}>
                  <DragGrip {...drag.grip(b.id)} disabled={still} />
                  <div className="beat-name">
                    <input type="text" value={b.name} maxLength={BEAT_NAME_MAX} disabled={still} placeholder="Name" aria-label={`Beat ${i + 1} name`} aria-invalid={nameless || undefined}
                      onChange={(e) => set(b.id, { name: e.target.value })} />
                    {nameless && <span className="small error">Give this beat a name.</span>}
                  </div>
                  <GrowTextarea value={b.note} maxLength={BEAT_LINE_MAX} disabled={still} placeholder="What goes here" aria-label={`Beat ${i + 1} line`}
                    onChange={(e) => set(b.id, { note: e.target.value.replace(/\n+/g, " ") })} />
                  <button type="button" className="btn btn-quiet btn-small scope-remove" disabled={still} aria-label={`Remove beat ${i + 1}`} title="Remove"
                    onClick={() => edit(draft.filter((x) => x.id !== b.id))}>×</button>
                </li>
              );
            })}
          </ol>
          <div className="row">
            <button type="button" className="btn btn-quiet btn-small" disabled={still || full} onClick={() => edit([...draft, blankBeat()])}>Add beat</button>
            {full && <span className="small muted">A post can have at most 8 beats.</span>}
          </div>
        </>}
        {note && (
          <p className="notice small row" role="status">
            <span>{note}</span>
            {undo && <button type="button" className="btn btn-small" disabled={busy || locked} onClick={() => edit(undo)}>Undo</button>}
          </p>
        )}
        <ErrorText>{actionError}</ErrorText>
      </div>
      {!confirmed && (
        <div className="writer-bar">
          <span className="spacer" />
          {problem && <span className="small muted">{problem}</span>}
          <button type="button" className="btn btn-small btn-primary" disabled={busy || locked || suggesting || conflict || saveState === "saving" || problem !== null} onClick={() => void act(async () => {
            if (dirty && !(await save(draft))) return;
            const { error: err } = await supabase.rpc("confirm_outline", { target_piece: piece.id });
            if (err) throw err;
            onAdvanced();
          })}>Confirm beats</button>
        </div>
      )}
    </section>
  );
}
