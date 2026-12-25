import { useEffect, useRef, useState, type RefObject } from "react";
import { errorMessage, supabase } from "../lib/supabase";
import { must, useLoad } from "../lib/useLoad";
import { type Contract, type Piece, type Section, type ThreadMessage } from "../lib/types";
import { ClearButton, ErrorText, Loading, StopButton } from "./ui";
import { ChatPanel } from "./ChatPanel";
import { normalise } from "../lib/recipes";
import { asDepth, coverage, dragRow, groupEnd, moveGroup, moveSub, sectionNumbers, setLevel, type Draft } from "../lib/outlineRows";
import { useEditLock } from "../lib/locks";
import { BeatsStep } from "./BeatsStep";
import { DragGrip, dragRows, useDragId } from "./DragList";
import { LockBanner } from "./LockBanner";
import { MoreMenu, type MenuItem } from "./MoreMenu";
import { AlignmentCheck, useAlignmentCheck } from "./outline/AlignmentCheck";
import { CoverageList } from "./outline/CoverageList";
import { OutlineRow, type RowField } from "./outline/OutlineRow";
import { OUTLINE_LOCKED, useOutlineAutosave } from "../lib/useOutlineAutosave";
import { key, outlineSig } from "../lib/outlineDraft";
import { createOutlineFlow, mergeSuggested, type SuggestedSection } from "../lib/outlineBuild";
import { useStoppable } from "../lib/useStoppable";
import { useDialogs } from "./Dialogs";

type Props = {
  piece: Piece; onAdvanced: () => void; onChanged: () => void;
  /** The title or keyword that is being saved from the page header, or null. It cannot be changed any more once the outline is confirmed. */
  headerSaving?: RefObject<Promise<void> | null>;
};

/** The Outline step: beats for a post, sections for everything else. */
export function OutlineStep(props: Props) {
  return normalise(props.piece.recipe).outline.mode === "beats" ? <BeatsStep {...props} /> : <SectionsOutline {...props} />;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const blankRow = (level: 2 | 3): Draft => ({ key: key(), level, depth: "standard", heading: "", purpose: "", expectation_ids: [], structure: [] });
const named = (s: Draft) => s.heading.trim() !== "";

/** The outline of a piece with sections: where it goes, section by section. What each section contains is decided when it is written. */
function SectionsOutline({ piece, onAdvanced, onChanged, headerSaving }: Props) {
  const { confirm } = useDialogs();
  const { data, error, reload } = useLoad(async () => {
    const [contract, sections, thread, research] = await Promise.all([
      supabase.from("piece_contracts").select("*").eq("piece_id", piece.id).single().then(must<Contract>),
      supabase.from("piece_sections").select("*").eq("piece_id", piece.id).order("position").then(must<Section[]>),
      // The conversation comes with the thread, in one trip.
      supabase.from("threads").select("id, thread_messages(*)").eq("piece_id", piece.id).eq("subject", "outline")
        .order("created_at", { referencedTable: "thread_messages" }).maybeSingle()
        .then(must<{ id: string; thread_messages: ThreadMessage[] } | null>),
      // Which sections have research of their own: it goes when the section goes, so removing one asks first.
      supabase.from("research_items").select("section_key").eq("piece_id", piece.id).eq("scope", "section").then(must<{ section_key: string | null }[]>),
    ]);
    return { contract, sections, messages: thread?.thread_messages ?? [], researched: new Set(research.map((r) => r.section_key)) };
  }, [piece.id]);

  const [draft, setDraftState] = useState<Draft[] | null>(null);
  // The same rows, readable at once: closing a row and what the click was for happen before the next render.
  const now = useRef<Draft[]>([]);
  const setDraft = (next: Draft[] | ((cur: Draft[]) => Draft[])) => {
    now.current = typeof next === "function" ? next(now.current) : next;
    setDraftState(now.current);
  };
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const stoppable = useStoppable();
  const [actionError, setActionError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // The conversation can take over the screen; the outline then shows as a compact bar.
  const [chatOpen, setChatOpen] = useState(false);
  // The outline as it was before the AI's version replaced it, so the change can be undone.
  const [undo, setUndo] = useState<Draft[] | null>(null);
  const [openRow, setOpenRow] = useState<{ key: string; field: RowField } | null>(null);
  const [coverageOpen, setCoverageOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const dragState = useDragId();
  const confirmed = Boolean(piece.outline_confirmed_at);
  // One person (or one Claude) at a time edits the outline. The lock is taken on the first edit.
  const lock = useEditLock(piece.id, "outline", null, !confirmed);
  useEffect(() => {
    if (data && draft && !confirmed && outlineSig(draft) !== outlineSig(data.sections)) void lock.ensure();
  }, [draft]);

  // After a save changes the sections, refresh the draft from the data that arrives next, without blanking the screen.
  // Holds the data that was current when the change was made.
  const resync = useRef<unknown>(null);
  useEffect(() => {
    if (data && (draft === null || (resync.current !== null && data !== resync.current))) {
      resync.current = null;
      setDraft(data.sections.map((s) => ({ key: s.id, level: s.level === 3 ? 3 : 2, depth: asDepth(s.depth), heading: s.heading, purpose: s.purpose, expectation_ids: s.expectation_ids, structure: s.structure ?? [] })));
    }
  }, [data, draft]);

  // Edits are saved by themselves a moment after the writer stops typing.
  const { saveState, conflict, setConflict, keepMine, save, problem, savedRow, idOf } = useOutlineAutosave({
    pieceId: piece.id, data, draft, confirmed, busy, lock, resync, reload, setActionError,
  });

  const check = useAlignmentCheck(piece, data, onChanged);
  // "Go to section" puts the row in the middle of the screen: the bar at the bottom would cover it at the edge.
  const list = useRef<HTMLOListElement>(null);
  const [goTo, setGoTo] = useState<{ row: number } | null>(null);
  useEffect(() => {
    const row = goTo && (list.current?.children[goTo.row] as HTMLElement | undefined);
    if (!row) return;
    row.scrollIntoView({ block: "center" });
    // An open row has the focus in its text box already. One that cannot be edited takes it, so that the keyboard goes on from there.
    if (!row.contains(document.activeElement)) { row.tabIndex = -1; row.focus({ preventScroll: true }); }
  }, [goTo]);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!data || !draft) return <Loading />;
  const { contract, messages, researched } = data;
  const points = contract.expectations;
  // Sub-headings only exist in a free outline. The others are a template: a set of starting headings.
  const canNest = normalise(piece.recipe).outline.mode === "free";
  // Not saved yet (the editor saves by itself shortly after an edit).
  const isDirty = () => outlineSig(now.current) !== outlineSig(data.sections);
  const dirty = isDirty();
  const saving = saveState === "saving";
  // Read-only while confirmed, and while someone else holds the edit lock.
  const locked = confirmed || lock.other !== null;
  const fixed = locked || busy;
  const numbers = sectionNumbers(draft);
  const mains = draft.filter((s) => s.level === 2 && named(s));
  const hasDirection = draft.some((s) => named(s) && s.purpose.trim());
  const covered = coverage(draft, points);
  const coveredCount = covered.filter((p) => p.sections.length > 0).length;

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

  const update = (k: string, patch: Partial<Draft>) => setDraft((cur) => cur.map((s) => (s.key === k ? { ...s, ...patch } : s)));
  /** Applies a change to a row, found by its key in the rows as they are now. */
  const at = (k: string, change: (list: Draft[], i: number) => Draft[]) => setDraft((cur) => {
    const i = cur.findIndex((s) => s.key === k);
    return i < 0 ? cur : change(cur, i);
  });

  /** Closing a row keeps its text. An emptied heading gets its saved one back, and a new row with nothing in it goes. */
  function closeRow(k: string) {
    setOpenRow((cur) => (cur?.key === k ? null : cur));
    const i = now.current.findIndex((s) => s.key === k);
    const row = now.current[i];
    if (!row || named(row)) return;
    const before = savedRow(k)?.heading;
    if (before) update(k, { heading: before });
    // With sub-headings under it, taking the row away would give them to the section above.
    else if (row.level === 2 && now.current[i + 1]?.level === 3) return;
    else if (!row.purpose.trim() && row.expectation_ids.length === 0) setDraft((cur) => cur.filter((s) => s.key !== k));
  }
  /** One row is open at a time. */
  function openAt(k: string, field: RowField) {
    if (openRow && openRow.key !== k) closeRow(openRow.key);
    setOpenRow({ key: k, field });
  }
  function addRow(row: Draft, change: (list: Draft[]) => Draft[]) {
    openAt(row.key, "heading");
    setDraft(change);
  }
  function goToSection(id: string) {
    const row = now.current.findIndex((s) => idOf(s.key) === id);
    if (row < 0) return;
    if (!fixed) openAt(now.current[row].key, "heading");
    setGoTo({ row });
  }
  const addSection = () => { const row = blankRow(2); addRow(row, (cur) => [...cur, row]); };

  const hasText = (rows: Draft[]) => rows.some((s) => savedRow(s.key)?.content.trim());
  const hasResearch = (rows: Draft[]) => rows.some((s) => researched.has(idOf(s.key)));

  async function removeRow(k: string) {
    const i = now.current.findIndex((s) => s.key === k);
    if (i < 0) return;
    const gone = (list: Draft[], from: number) => (list[from].level === 3 ? from + 1 : groupEnd(list, from));
    const rows = now.current.slice(i, gone(now.current, i));
    const lost = [
      hasText(rows) && "Its text is deleted.",
      hasResearch(rows) && "Its research is deleted.",
      rows.length > 1 && `Its ${plural(rows.length - 1, "sub-heading")} ${rows.length === 2 ? "goes" : "go"} with it.`,
    ].filter(Boolean);
    if (lost.length > 0 && !(await confirm({ title: `Remove "${rows[0].heading.trim() || "this section"}"?`, message: lost.join(" "), confirmLabel: "Remove", danger: true }))) return;
    // The outline may have changed while the dialog was open: the row is found again by its key.
    at(k, (list, from) => [...list.slice(0, from), ...list.slice(gone(list, from))]);
  }

  async function createOutline(again: boolean) {
    if (again) {
      const plans = now.current.some((s) => s.structure.length > 0) ? " Saved content plans are removed. Undo brings them back." : "";
      const lost = hasText(now.current) || hasResearch(now.current) ? " The others are deleted with their text and research, and Undo can't bring those back." : "";
      const ok = await confirm(canNest ? {
        title: "Replace this outline?",
        message: `Writ makes a new outline from your scope and research. A section that keeps its heading keeps its text and research.${lost}${plans}`,
        confirmLabel: "Replace the outline",
      } : {
        title: "Write new directions?",
        message: `Writ writes a new direction for each section and links your scope points. Your headings, text and research stay.${plans}`,
        confirmLabel: "Write new directions",
      });
      if (!ok) return;
    }
    setNote(null);
    setUndo(null);
    setCreating(true);
    await act(async () => {
      const signal = stoppable.begin();
      try {
        if (!(await lock.ensure())) throw new Error(OUTLINE_LOCKED);
        // In a template format the AI works on the headings as they are saved.
        if (!canNest && isDirty()) await save(now.current);
        await createOutlineFlow({ pieceId: piece.id, draft: now.current, expectations: points, canNest, idOf, save, signal, setUndo, setNote });
        onChanged();
      } catch (err) {
        if (!stoppable.handleStop(err, "Stopped. Your outline was not changed.")) throw err;
      }
    });
    setCreating(false);
  }

  async function takeSuggestion(sections: SuggestedSection[]) {
    const { merged, note: what } = mergeSuggested(now.current, sections, points, canNest);
    const gone = now.current.filter((s) => named(s) && !merged.some((m) => m.key === s.key) && (hasText([s]) || hasResearch([s])));
    if (gone.length > 0 && !(await confirm({
      title: "Use this outline?",
      message: `It leaves out ${gone.map((s) => `"${s.heading.trim()}"`).join(", ")}. The text and research of ${gone.length === 1 ? "that section are" : "those sections are"} deleted, and Undo can't bring them back.`,
      confirmLabel: "Use this outline", danger: true,
    }))) return;
    setUndo(now.current);
    setDraft(merged);
    setNote(what);
    setChatOpen(false);
  }

  const reopen = () => act(async () => {
    const { error: err } = await supabase.rpc("reopen_outline", { target_piece: piece.id });
    if (err) throw err;
    setUndo(null);
    setNote(null);
    onChanged();
  });

  const confirmOutline = () => act(async () => {
    // Leaving it out without a word would lose what was typed under it.
    if (now.current.some((s) => !named(s))) throw new Error("One section has no heading. Give it one, or remove it.");
    await headerSaving?.current;
    if (isDirty()) await save(now.current);
    const { error: err } = await supabase.rpc("confirm_outline", { target_piece: piece.id });
    if (err) throw err;
    onAdvanced();
  });

  const drag = dragRows(dragState, draft.map((s) => s.key), (from, to) => {
    const next = dragRow(now.current, from, to);
    if (next !== now.current) setDraft(next);
  });

  function rowMenu(s: Draft, i: number): MenuItem[] {
    const sub = s.level === 3;
    const move = sub ? moveSub : moveGroup;
    return [
      ...(canNest && !sub ? [{ label: "Add sub-heading", disabled: !named(s), onSelect: () => {
        const row = blankRow(3);
        addRow(row, (cur) => {
          const end = groupEnd(cur, cur.findIndex((x) => x.key === s.key));
          return [...cur.slice(0, end), row, ...cur.slice(end)];
        });
      } }, { label: "Make it a sub-heading", disabled: i === 0, onSelect: () => at(s.key, (list, n) => setLevel(list, n, 3)) }] : []),
      ...(canNest && sub ? [{ label: "Make it a main heading", onSelect: () => at(s.key, (list, n) => setLevel(list, n, 2)) }] : []),
      { label: "Move up", disabled: move(draft!, i, -1) === draft, onSelect: () => at(s.key, (list, n) => move(list, n, -1)) },
      { label: "Move down", disabled: move(draft!, i, 1) === draft, onSelect: () => at(s.key, (list, n) => move(list, n, 1)) },
      { label: "Remove", danger: true, onSelect: () => void removeRow(s.key) },
    ];
  }

  const banners = (
    <>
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
      {note && (
        <p className="notice small row" role="status">
          <span>{note}</span>
          {undo && !locked && <button type="button" className="btn btn-small" disabled={busy || saving || conflict} onClick={() => void act(async () => {
            await save(undo);
            setUndo(null);
            setNote("Reverted to your previous outline.");
          })}>Undo</button>}
        </p>
      )}
      {!creating && stoppable.notice && <p className="notice small" role="status">{stoppable.notice}</p>}
    </>
  );
  const hasBanner = Boolean(lock.other || conflict || note || (!creating && stoppable.notice));
  const planning = creating && (
    <div className="applying">
      <div className="applying-ring" aria-hidden="true"><span /></div>
      <strong role="status">Planning the sections…</strong>
      <span className="small muted">This can take a minute.</span>
      <StopButton onClick={stoppable.stop} />
    </div>
  );

  if (chatOpen && !confirmed) {
    return (
      <div className="workbench chat-open">
        <div className="scope-bar">
          <div className="stack" style={{ gap: 2, minWidth: 0 }}>
            <span className="small muted">Outline · {dirty || saving ? "Saving…" : "Draft"}</span>
            <strong className="clip">{draft.filter(named).map((s) => s.heading.trim()).join(" · ") || "No sections yet"}</strong>
            <span className="small muted">{plural(mains.length, "section")}</span>
          </div>
          <button type="button" className="btn btn-small" onClick={() => setChatOpen(false)}>Edit outline</button>
        </div>
        <ErrorText>{actionError}</ErrorText>
        <ChatPanel
          messages={messages}
          kind="outline"
          pieceId={piece.id}
          placeholder={messages.length ? "Ask anything, or tell the AI what to change" : "Ask for a first outline, or chat about anything"}
          beforeSend={dirty ? () => act(() => save(now.current)) : undefined}
          onSent={() => reload()}
          onMinimize={() => setChatOpen(false)}
          copyText={(m) => [m.content, ...(m.payload?.sections ? ["", ...m.payload.sections.map((s, i) => `${i + 1}. ${s.heading}: ${s.purpose}`)] : [])].join("\n")}
          renderExtra={(m) => m.payload?.sections ? (
            <details>
              <summary className="small">Suggested outline ({m.payload.sections.length} sections)</summary>
              <ol className="small">{m.payload.sections.map((s, i) => <li key={i}><strong>{s.heading}</strong>: {s.purpose}</li>)}</ol>
              <button type="button" className="btn btn-small btn-primary" disabled={locked || busy || saving} onClick={() => void takeSuggestion(m.payload!.sections!)}>
                Use this outline
              </button>
            </details>
          ) : null}
        />
      </div>
    );
  }

  // Nothing yet: start from the AI's plan, or by hand.
  if (draft.length === 0 && !confirmed) {
    return (
      <section className="doc-surface outline-page" aria-label="Outline">
        {hasBanner && <div className="outline-banners">{banners}</div>}
        {planning || (
          <div className="outline-first">
            <div>
              <strong>No outline yet</strong>
              <p className="muted">Start from your scope and research, or write the sections yourself.</p>
            </div>
            <div className="row">
              <button type="button" className="btn" disabled={fixed} onClick={addSection}>Write my own</button>
              <button type="button" className="btn btn-primary" disabled={fixed || saving || conflict} onClick={() => void createOutline(false)}>Create outline</button>
            </div>
          </div>
        )}
        {actionError && <div className="outline-banners"><ErrorText>{actionError}</ErrorText></div>}
      </section>
    );
  }

  const again = canNest || hasDirection;
  const checkBlocked = lock.other ? "Someone else is editing the outline."
    : mains.length === 0 ? "Add a section first."
    : busy ? "Wait until this step is done."
    : dirty || saving || conflict || problem ? "Your last edit is not saved yet."
    : null;
  return (<>
    <AlignmentCheck check={check} confirmed={confirmed} blocked={checkBlocked} onGo={goToSection}
      numberOf={(id) => numbers.get(draft.find((s) => idOf(s.key) === id)?.key ?? "")}
      onRun={() => void check.run(async () => {
        await headerSaving?.current;
        if (!(await lock.ensure())) throw new Error(OUTLINE_LOCKED);
      })} />
    <section className="doc-surface outline-page" aria-label="Outline">
      <header>
        <strong>Outline</strong>
        {confirmed ? <span className="tag ok">Confirmed</span> : <span className="tag">Draft</span>}
        <span className="small muted" role="status">
          {plural(mains.length, "section")}
          {!locked && (saveState === "error" && dirty
            ? <span className="error"> · Couldn't save. Your edits are kept here; change something to try again.</span>
            : problem || conflict ? " · Not saved" : dirty || saving ? " · Saving…" : " · Saved")}
        </span>
        <span className="spacer" />
        {confirmed && piece.stage === "writing" && <button type="button" className="btn btn-small" disabled={busy} onClick={() => void reopen()}>Reopen outline</button>}
        {!locked && !again && <button type="button" className="btn btn-small btn-primary" disabled={busy || saving || conflict} onClick={() => void createOutline(false)}>Create outline</button>}
        {!locked && <button type="button" className="btn btn-small" disabled={busy} onClick={() => setChatOpen(true)}>Ask AI</button>}
        {!locked && (
          <MoreMenu label="More actions" disabled={busy} items={[
            ...(again ? [{ label: "Create again", disabled: saving || conflict, onSelect: () => void createOutline(true) }] : []),
            { label: "Clear outline…", danger: true, disabled: saving, title: saving ? "Wait for the save to finish" : undefined, onSelect: () => setClearing(true) },
          ]} />
        )}
        <ClearButton what="the outline" hideButton open={clearing} onOpenChange={setClearing}
          consequence={`Every section and sub-heading is removed.${data.sections.some((s) => s.content.trim()) ? " Text already written in those sections is deleted with them." : ""}${hasResearch(draft) ? " So is the research of those sections." : ""} The scope and the piece's own research stay.`}
          onConfirm={async () => {
            await save([]);
            setDraft([]);
            setUndo(null);
            setNote(null);
            onChanged();
          }} />
      </header>
      {(hasBanner || (confirmed && actionError)) && <div className="outline-banners">{banners}{confirmed && <ErrorText>{actionError}</ErrorText>}</div>}
      {planning}
      <ol className="outline-rows" ref={list} {...drag.list} style={creating ? { opacity: 0.45 } : undefined}>
        {draft.map((s, i) => (
          <OutlineRow key={s.key} row={s} number={numbers.get(s.key)} open={!fixed && openRow?.key === s.key ? openRow.field : null} fixed={fixed}
            saved={savedRow(s.key) !== null} points={points} menu={rowMenu(s, i)} drag={drag.row(s.key)}
            grip={fixed ? null : <DragGrip {...drag.grip(s.key)} disabled={false} />}
            onOpen={(field) => openAt(s.key, field)} onClose={() => closeRow(s.key)} onChange={(patch) => update(s.key, patch)} />
        ))}
      </ol>
      {!locked && (
        <div className="outline-add">
          <button type="button" className="btn btn-small" disabled={busy} onClick={addSection}>+ Add section</button>
        </div>
      )}
      {!confirmed && <>
        {coverageOpen && points.length > 0 && (
          <CoverageList points={covered} fixed={fixed} sections={mains.map((row) => ({ row, number: numbers.get(row.key)! }))}
            onLink={(k, id) => at(k, (list, n) => list.map((s, j) => (j === n ? { ...s, expectation_ids: [...s.expectation_ids, id] } : s)))} />
        )}
        <div className="writer-bar outline-bar">
          {points.length > 0 && (
            <button type="button" className="btn btn-small" aria-expanded={coverageOpen} onClick={() => setCoverageOpen((o) => !o)}>
              {coveredCount === points.length && points.length > 1 ? `All ${plural(points.length, "point")} covered` : `${coveredCount} of ${plural(points.length, "point")} covered`} <span aria-hidden="true">{coverageOpen ? "⌃" : "⌄"}</span>
            </button>
          )}
          <ErrorText>{actionError}</ErrorText>
          <span className="spacer" />
          <button type="button" className="btn btn-primary" disabled={fixed || saving || conflict || mains.length === 0} onClick={() => void confirmOutline()}>Confirm outline</button>
        </div>
      </>}
    </section>
  </>);
}
