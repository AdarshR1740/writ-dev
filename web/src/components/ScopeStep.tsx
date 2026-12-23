import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { errorMessage, supabase } from "../lib/supabase";
import { must, useLoad } from "../lib/useLoad";
import { type Contract, type Expectation, type Piece, type ThreadMessage } from "../lib/types";
import { type Recipe } from "../lib/recipes";
import { useEditLock, withShortLock } from "../lib/locks";
import { ChatPanel } from "./ChatPanel";
import { useDialogs } from "./Dialogs";
import { LockBanner } from "./LockBanner";
import { ClearButton, CleanTextarea, ErrorText, Loading } from "./ui";

type Draft = { core_question: string; expectations: Expectation[] };
const draftOf = (c: Contract): Draft => ({ core_question: c.core_question, expectations: c.expectations });
const same = (a: Draft, b: Draft) => a.core_question === b.core_question && JSON.stringify(a.expectations) === JSON.stringify(b.expectations);
const newId = () => Math.random().toString(36).slice(2, 9);
const plural = (n: number) => `${n} ${n === 1 ? "point" : "points"}`;

/** A text box as tall as its text. */
function GrowTextarea(props: ComponentProps<typeof CleanTextarea>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const el = ref.current;
      if (!el) return;
      el.style.height = "auto";
      // One pixel more than measured: the browser rounds these numbers, and a box short by a fraction shows a scrollbar.
      el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight + 1}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [props.value]);
  return <CleanTextarea rows={1} {...props} ref={ref} />;
}

/** The scope (called "contract" in the data): a form while it is open, plain text once it is confirmed. */
export function ScopeStep({ piece, recipe, onAdvanced, onReopened, next }: {
  piece: Piece;
  recipe: Recipe;
  onAdvanced: () => void;
  /** The scope was reopened: the piece is back at this step, and this step stays on screen. */
  onReopened: () => void;
  /** The step the piece is at now, when that is a later one. */
  next: { label: string; onOpen: () => void } | null;
}) {
  const { confirm } = useDialogs();
  const lite = recipe.contract.mode === "lite";
  const maxExpectations = lite ? 2 : 7;
  const { data, error, reload, setData } = useLoad(async () => {
    const [contract, thread] = await Promise.all([
      supabase.from("piece_contracts").select("*").eq("piece_id", piece.id).single().then(must<Contract>),
      // The conversation comes with the thread, in one trip.
      supabase.from("threads").select("id, thread_messages(*)").eq("piece_id", piece.id).eq("subject", "contract")
        .order("created_at", { referencedTable: "thread_messages" }).single()
        .then(must<{ id: string; thread_messages: ThreadMessage[] }>),
    ]);
    return { contract, messages: thread.thread_messages };
  }, [piece.id]);

  // Unsaved edits only. With none, the page shows what is saved, so a reload never makes someone else's change look like an edit made here.
  const [edits, setEdits] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  // The point being dragged by its handle.
  const [dragId, setDragId] = useState<string | null>(null);
  // The conversation can take over the screen; the scope then shows as a compact bar.
  const [chatOpen, setChatOpen] = useState(false);

  // One person (or one Claude) at a time edits the scope. The lock is taken on the first edit.
  const lock = useEditLock(piece.id, "scope", null, true);
  const dirty = Boolean(data && edits && !data.contract.confirmed_at && !same(edits, draftOf(data.contract)));
  useEffect(() => { if (dirty) void lock.ensure(); }, [dirty, edits, lock.ensure]);
  const lockedOut = lock.other !== null;

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!data) return <Loading />;
  const { contract, messages } = data;
  const confirmed = Boolean(contract.confirmed_at);
  const saved = draftOf(contract);
  const draft = confirmed ? saved : edits ?? saved;
  const setDraft = (d: Draft) => setEdits(same(d, saved) ? null : d);
  const points = draft.expectations.filter((e) => e.text.trim());
  const usesOutline = recipe.outline.mode !== "off";

  async function save(to = draft) {
    const clean = { core_question: to.core_question.trim(), expectations: to.expectations.filter((e) => e.text.trim()) };
    if (!(await lock.ensure())) throw new Error("Someone else is editing the scope. Take over from the banner to save your changes.");
    must(await supabase.from("piece_contracts").update(clean).eq("piece_id", piece.id).select("piece_id"));
    setEdits(clean);
    await reload();
    // Keep anything typed while it was saving.
    setEdits((e) => (e === clean ? null : e));
  }

  /** Runs one action. Returns whether it worked; a failure shows under the scope. */
  async function run(fn: () => Promise<void>): Promise<boolean> {
    setBusy(true);
    setActionError(null);
    try {
      await fn();
      return true;
    } catch (err) {
      setActionError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  /** Makes sure the scope can be edited. A confirmed one is reopened, after the writer accepts what that undoes. */
  async function openForEditing(): Promise<boolean> {
    if (!confirmed) return true;
    const blocked = piece.stage === "done" ? "This piece is signed off. Revise it to change its scope."
      : piece.stage === "writing" && usesOutline ? "Writing has started. Reopen the outline first, then edit the scope." : null;
    if (blocked) {
      await confirm({ title: "The scope can't be edited now", message: blocked, confirmLabel: "OK", noCancel: true });
      return false;
    }
    const again = [
      "confirm the scope",
      ...(recipe.research.enabled && piece.stage !== "research" ? ["finish the research step"] : []),
      ...(usesOutline && piece.outline_confirmed_at ? ["confirm the outline"] : []),
    ];
    const list = again.length > 1 ? `${again.slice(0, -1).join(", ")} and ${again[again.length - 1]}` : again[0];
    if (!(await confirm({
      title: "Edit the confirmed scope?",
      message: `This scope is already confirmed. Editing it reopens it and takes the piece back to this step. You will then need to ${list} again. Nothing you have written or collected is deleted.`,
      confirmLabel: "OK",
    }))) return false;
    return run(async () => {
      if (!(await lock.ensure())) throw new Error("Someone else is editing the scope. Take over from the banner to continue.");
      // Reopening the scope also unconfirms the outline, which is outline work.
      const { error: err } = await withShortLock(piece.id, "outline", async () => await supabase.rpc("reopen_contract", { target_piece: piece.id }));
      if (err) throw !usesOutline && /writing has started/.test(err.message) ? new Error("Writing has started. Clear the text in the Writing step first, then edit the scope.") : err;
      // It is open from here on, even if the read below fails.
      setEdits(null);
      setData({ contract: { ...contract, confirmed_at: null }, messages });
      onReopened();
      // Start from what is saved now, not from what this page loaded earlier.
      const fresh = must<Contract>(await supabase.from("piece_contracts").select("*").eq("piece_id", piece.id).single());
      setData({ contract: fresh, messages });
    });
  }

  const setExp = (id: string, text: string) =>
    setDraft({ ...draft, expectations: draft.expectations.map((e) => (e.id === id ? { ...e, text } : e)) });

  /** Moves the dragged point to the place of the point under the pointer, once the pointer is past that point's middle. */
  function dragOver(overId: string, y: number, box: DOMRect) {
    const from = draft.expectations.findIndex((e) => e.id === dragId);
    const to = draft.expectations.findIndex((e) => e.id === overId);
    if (from < 0 || from === to) return;
    const middle = box.top + box.height / 2;
    if (from < to ? y < middle : y > middle) return;
    const list = [...draft.expectations];
    list.splice(to, 0, ...list.splice(from, 1));
    setDraft({ ...draft, expectations: list });
  }

  const banner = lock.other && (
    <LockBanner holder={lock.other} what="the scope" unsaved={dirty} problem={lock.problem} onTakeOver={() => void lock.takeOver()}
      onDiscard={() => setEdits(null)} />
  );
  const askAi = recipe.contract.ai_thread && <button type="button" className="btn btn-small" onClick={() => setChatOpen(true)}>Ask AI</button>;
  const isEmpty = !draft.core_question.trim() && points.length === 0 && !dirty;
  const lockedReason = lockedOut ? "Someone else is editing the scope" : undefined;

  return (
    <div className={`workbench${chatOpen && recipe.contract.ai_thread ? " chat-open" : " no-rail"}`}>
      {chatOpen ? (
        <div className="stack" style={{ gap: 12 }}>
          <div className="scope-bar">
            <div className="stack" style={{ gap: 2, minWidth: 0 }}>
              <span className="small muted">Scope · {confirmed ? "Confirmed" : dirty ? "Unsaved edits" : "Draft"}</span>
              <strong className="clip">{draft.core_question || "No core question yet"}</strong>
              <span className="small muted">{plural(points.length)} to include</span>
            </div>
            <button type="button" className="btn btn-small" onClick={() => setChatOpen(false)}>{confirmed ? "Show scope" : "Edit scope"}</button>
          </div>
          <ErrorText>{actionError}</ErrorText>
        </div>
      ) : confirmed ? (
        <section className="doc-surface" aria-label="Scope">
          <header>
            <strong>Scope</strong>
            <span className="tag ok">Confirmed</span>
            <span className="spacer" />
            {askAi}
            <button type="button" className="btn btn-small" disabled={busy || lockedOut} title={lockedReason} onClick={() => void openForEditing()}>Edit</button>
            <span className="more-menu" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setMoreOpen(false); }}
              onKeyDown={(e) => { if (e.key === "Escape") setMoreOpen(false); }}>
              <button type="button" className="btn btn-quiet btn-small" aria-haspopup="menu" aria-expanded={moreOpen} aria-label="More actions" title="More actions" onClick={() => setMoreOpen((o) => !o)}>…</button>
              {moreOpen && (
                <div className="more-menu-list" role="menu">
                  <button type="button" role="menuitem" className="btn btn-quiet btn-small btn-danger" disabled={busy || lockedOut} title={lockedReason}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={async () => { setMoreOpen(false); if (await openForEditing()) setClearOpen(true); }}>Clear scope…</button>
                </div>
              )}
            </span>
          </header>
          {(banner || actionError) && <div className="scope-part">{banner}<ErrorText>{actionError}</ErrorText></div>}
          <div className="scope-part">
            <h3 className="scope-label">Core question</h3>
            <p className="scope-question">{contract.core_question}</p>
          </div>
          <div className="scope-part">
            <div className="row"><h3 className="scope-label">Key points to include</h3><span className="spacer" /><span className="small muted">{plural(contract.expectations.length)}</span></div>
            <ol className="scope-points">
              {contract.expectations.map((e, i) => <li key={e.id}><span className="scope-n" aria-hidden="true">{i + 1}</span><span>{e.text}</span></li>)}
            </ol>
          </div>
          <div className="writer-bar">
            <span className="small muted">{piece.stage === "done" ? "Scope is locked. This piece is signed off." : next ? `Scope is locked while you work on ${next.label}.` : "Scope is locked."}</span>
            <span className="spacer" />
            {next && <button type="button" className="btn btn-small btn-primary" onClick={next.onOpen}>Go to {next.label} →</button>}
          </div>
        </section>
      ) : (
        <section className="doc-surface" aria-label="Scope">
          <header>
            <strong>Scope</strong>
            <span className="tag">Editing</span>
            <span className="spacer" />
            {askAi}
          </header>
          <div className="stack scope-part" style={{ gap: 20 }}>
            {banner}
            {lite && <p className="small muted">A short format: one point to land, plus up to two more to cover.</p>}
            <label className="field">
              <span className="scope-label">Core question</span>
              <GrowTextarea className="scope-question" value={draft.core_question} disabled={lockedOut} placeholder="The one question a reader wants answered"
                onChange={(e) => setDraft({ ...draft, core_question: e.target.value.replace(/\n+/g, " ") })} />
            </label>
            <div className="field">
              <div className="row"><span className="scope-label">Key points to include</span><span className="spacer" />{draft.expectations.length > 1 && <span className="small muted">Drag to reorder</span>}</div>
              <ol className="scope-edit" onDragOver={(e) => { if (dragId) e.preventDefault(); }} onDrop={(e) => { if (dragId) e.preventDefault(); }}>
                {draft.expectations.map((e, i) => (
                  <li key={e.id} className={dragId === e.id ? "dragging" : undefined}
                    onDragOver={(ev) => { if (dragId) dragOver(e.id, ev.clientY, ev.currentTarget.getBoundingClientRect()); }}>
                    <span className="scope-grip" draggable={!lockedOut} title="Drag to reorder" aria-hidden="true"
                      onDragStart={(ev) => {
                        ev.dataTransfer.effectAllowed = "move";
                        // Firefox starts a drag only when it carries data. Not plain text, or a drop could type it into a box.
                        ev.dataTransfer.setData("application/x-writ-point", e.id);
                        const row = ev.currentTarget.closest("li")!;
                        ev.dataTransfer.setDragImage(row, 10, row.offsetHeight / 2);
                        setDragId(e.id);
                      }}
                      onDragEnd={() => setDragId(null)}>⋮⋮</span>
                    <span className="scope-n" aria-hidden="true">{i + 1}</span>
                    <GrowTextarea value={e.text} disabled={lockedOut} onChange={(ev) => setExp(e.id, ev.target.value)} placeholder="e.g. A checklist to test whether your messaging is ready" aria-label={`Point ${i + 1}`} />
                    <button type="button" className="btn btn-quiet btn-small scope-remove" disabled={lockedOut} aria-label={`Remove point ${i + 1}`} title="Remove"
                      onClick={() => setDraft({ ...draft, expectations: draft.expectations.filter((x) => x.id !== e.id) })}>×</button>
                  </li>
                ))}
              </ol>
              <div>
                <button type="button" className="btn btn-quiet btn-small" disabled={lockedOut || draft.expectations.length >= maxExpectations}
                  title={draft.expectations.length >= maxExpectations ? `This format takes up to ${maxExpectations} points` : undefined}
                  onClick={() => setDraft({ ...draft, expectations: [...draft.expectations, { id: newId(), text: "" }] })}>+ Add point</button>
              </div>
            </div>
            <ErrorText>{actionError}</ErrorText>
          </div>
          <div className="writer-bar">
            <button type="button" className="btn btn-quiet btn-small btn-danger" disabled={busy || lockedOut || isEmpty}
              title={lockedReason ?? (isEmpty ? "The scope is already empty" : undefined)} onClick={() => setClearOpen(true)}>Clear scope</button>
            <span className="spacer" />
            {dirty && <>
              <button type="button" className="btn btn-small" disabled={busy} onClick={async () => {
                if (await confirm({ title: "Discard your unsaved changes?", message: "The scope goes back to what was last saved.", confirmLabel: "Discard", danger: true })) setEdits(null);
              }}>Discard changes</button>
              <button type="button" className="btn btn-small" disabled={busy || lockedOut} onClick={() => void run(() => save())}>Save changes</button>
            </>}
            <button type="button" className="btn btn-small btn-primary" disabled={busy || lockedOut} onClick={() => void run(async () => {
              if (!(await lock.ensure())) throw new Error("Someone else is editing the scope. Take over from the banner to continue.");
              if (dirty) await save();
              const { error: err } = await supabase.rpc("confirm_contract", { target_piece: piece.id });
              if (err) throw err;
              onAdvanced();
            })}>Confirm scope</button>
          </div>
        </section>
      )}
      <ClearButton what="the scope" hideButton open={clearOpen} onOpenChange={setClearOpen}
        consequence="The core question and every point to include are removed. The conversation with the AI stays."
        onConfirm={() => save({ core_question: "", expectations: [] })} />

      {recipe.contract.ai_thread && chatOpen && (
        <ChatPanel
          messages={messages}
          kind="scope"
          pieceId={piece.id}
          placeholder={messages.length ? "Ask anything, or tell the AI what to change" : "Ask for a first scope, or chat about anything"}
          beforeSend={dirty ? () => save() : undefined}
          onSent={() => reload()}
          onMinimize={() => setChatOpen(false)}
          copyText={(m) => [m.content, ...(m.payload?.expectations ? ["", m.payload.core_question ?? "", ...m.payload.expectations.map((x, i) => `${i + 1}. ${x}`)] : [])].join("\n")}
          renderExtra={(m) => m.payload?.expectations ? (
            <details>
              <summary className="small">Suggested scope ({m.payload.expectations.length} points)</summary>
              <p className="small"><strong>{m.payload.core_question}</strong></p>
              <ol className="small">{m.payload.expectations.map((x, i) => <li key={i}>{x}</li>)}</ol>
              <button type="button" className="btn btn-small btn-primary" disabled={busy} onClick={async () => {
                // Ask first when this would replace edits that aren't saved yet.
                if (dirty && !(await confirm({ title: "Replace your unsaved edits?", message: "The scope will take this suggestion instead.", confirmLabel: "Replace", danger: true }))) return;
                if (!(await openForEditing())) return;
                setEdits({
                  core_question: m.payload!.core_question ?? draft.core_question,
                  expectations: m.payload!.expectations!.map((text) => ({ id: newId(), text })),
                });
                setChatOpen(false);
              }}>
                Use this suggestion
              </button>
            </details>
          ) : null}
        />
      )}
    </div>
  );
}
