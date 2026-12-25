import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { errorMessage } from "../../lib/supabase";
import { toLookAt } from "../../lib/checkFlags";
import { normalise } from "../../lib/recipes";
import { remember, remembered } from "../../lib/remember";
import { useSize } from "../../lib/useSize";
import { nextUnwritten, sectionMark, sectionName } from "../../lib/sectionList";
import { subHeadingsOf } from "../../lib/sectionTree";
import { hasOutlineStep, writingState } from "../../lib/stepViews";
import { type Contract, type Piece, type Section } from "../../lib/types";
import { AiWritePanel, DraftOverview, FullDraft, PreparePanel, StartChoice, isUnprepared } from "../SectionPrep";
import { Modal } from "../ui";
import { type SectionPlace } from "./SectionHead";
import { SectionList } from "./SectionList";
import { hasPanel } from "./SectionPanel";
import { SectionCard, SectionWork } from "./SectionWork";
import { itemScope, useItems } from "./useItems";
import { type SavedText } from "./useSectionText";

/** The Writing step of a piece with its sections loaded: the list, and the section or the screen that is open. */
export function WritingBoard({ piece, loaded, contract, reload, onChanged, onContinue, onBusyChange, finishLabel, leaving }: {
  piece: Piece;
  /** The sections as the database last gave them, in order. */
  loaded: Section[];
  contract: Contract;
  /** Loads the sections again, and returns them (null when that failed). */
  reload: () => Promise<Section[] | null>;
  onChanged: () => void;
  onBusyChange?: (busy: boolean) => void;
  onContinue?: () => void;
  finishLabel?: string;
  leaving?: RefObject<((go: () => void) => void) | null>;
}) {
  // A section id, "all" for the points of every section, "draft" for the full draft, "start" for the choice of how to write, or null for the first one still to do.
  const [selected, setSelected] = useState<string | null>(null);
  // Sections the writer chose to work through by hand (the old research and brief steps) instead of the prepare run.
  const [manual, setManual] = useState<Set<string>>(new Set());
  // The prepare run is going: its progress stays on screen, whatever is selected, and the section list waits.
  const [preparing, setPreparing] = useState(false);
  // "Write using AI" has been chosen: the AI is writing every section from its points (or paused part way).
  const [aiWriting, setAiWriting] = useState(false);
  const [aiRunning, setAiRunning] = useState(false);
  // The open section is being marked written or reopened.
  const [marking, setMarking] = useState(false);
  const busyRun = preparing || aiRunning || marking;
  // Tell the page while something is going on, so the step tabs can't take the writer away from it.
  useEffect(() => { onBusyChange?.(busyRun); }, [busyRun]);
  useEffect(() => () => onBusyChange?.(false), []);

  const listKey = `writ.list.${piece.id}`;
  const [folded, setFoldedState] = useState(() => remembered(listKey) === "folded");
  const setFolded = (fold: boolean) => { setFoldedState(fold); remember(listKey, fold ? "folded" : "open"); };

  // "Points and sources". Until the writer chooses, it is open for a section with no AI draft.
  const panelKey = `writ.rail.${piece.id}`;
  const [panelChoice, setPanelChoice] = useState(() => remembered(panelKey));
  // The section whose panel was opened to show one source. That is not a choice for the whole piece.
  const [peek, setPeek] = useState<string | null>(null);
  const setPanel = (open: boolean) => { setPeek(null); setPanelChoice(open ? "open" : "closed"); remember(panelKey, open ? "open" : "closed"); };
  const boardRef = useRef<HTMLDivElement>(null);
  const size = useSize(boardRef);

  // Texts saved here since the sections were loaded. The newest one wins, also over a load that was already under way.
  const [saved, setSaved] = useState<Record<string, SavedText>>({});
  const sections = useMemo(() => loaded.map((s) => (saved[s.id]?.content_rev > s.content_rev ? { ...s, ...saved[s.id] } : s)), [loaded, saved]);

  // Before the page opens anything else, the text on screen is saved. If that fails, the writer decides.
  const flushRef = useRef<(() => Promise<void>) | null>(null);
  const [unsaved, setUnsaved] = useState<{ why: string; go: () => void } | null>(null);
  async function leave(go: () => void) {
    try {
      await flushRef.current?.();
    } catch (e) {
      setUnsaved({ why: errorMessage(e), go });
      return;
    }
    go();
  }
  useEffect(() => {
    if (!leaving) return;
    leaving.current = (go) => void leave(go);
    return () => { leaving.current = null; };
  });

  const showAll = selected === "all";
  const showDraft = selected === "draft";
  const current = sections.find((s) => s.id === selected) ?? sections.find((s) => s.status !== "written") ?? sections[0];
  const at = sections.indexOf(current);
  const recipe = useMemo(() => normalise(piece.recipe), [piece.recipe]);
  // One section: no list to choose from, so the text has the whole page.
  const single = sections.length === 1;
  // Formats with an outline are prepared by the AI: a web search and talking points for each section, in turn.
  // A post planned in beats is ready to write as soon as its beats are confirmed, so nothing is left to prepare.
  const autoPrepare = hasOutlineStep(recipe.outline.mode);
  const post = recipe.outline.mode === "beats";
  const byAi = (s: Section) => autoPrepare && isUnprepared(s) && !manual.has(s.id);
  // Once every section is prepared and no one has started writing, the choice is how: by hand, or using the AI.
  const { startable } = writingState(sections, autoPrepare);
  const showStart = startable && (selected === null || selected === "start");
  const allWritten = sections.every((s) => s.status === "written");
  const targetLabel = finishLabel ?? (recipe.image_prompts.enabled ? "image prompts" : recipe.signoff.required ? "Sign-off" : "Finish");

  const upFront = piece.section_timing === "up_front" && recipe.sections.research;
  const researchOpen = sections.filter((s) => s.status === "research").length;
  // Up front: no briefs until every section's research is reviewed.
  // One at a time: a section's research waits for the earlier sections to be written.
  const blockedResearch = !upFront && sections.slice(0, at).some((s) => s.status !== "written")
    ? "Write the earlier sections first. This piece researches one section at a time."
    : null;
  const blockedBrief = upFront && researchOpen > 0
    ? `Review the research for all sections first (${researchOpen} still open). This piece researches every section up front.`
    : null;

  // Where the keyboard goes once another section is on screen: to its header, or to the same arrow for a click on an arrow.
  const headRef = useRef<HTMLDivElement>(null);
  const arrive = useRef<"head" | "previous" | "next" | null>(null);
  useEffect(() => {
    const how = arrive.current;
    const head = headRef.current;
    arrive.current = null;
    if (!how || !head) return;
    const arrow = how === "head" ? null : head.querySelector<HTMLButtonElement>(`[data-go="${how}"]:not(:disabled)`);
    (arrow ?? head).focus({ preventScroll: true });
    if (how === "head") head.scrollIntoView({ block: "start" });
  }, [selected]);
  const goTo = (id: string, how: "head" | "previous" | "next") => {
    if (id !== selected) arrive.current = how;
    setSelected(id);
  };
  const open = (view: string) => void leave(() => setSelected(view));
  const step = (by: 1 | -1) => {
    const to = sections[at + by];
    return to && !busyRun ? () => void leave(() => goTo(to.id, by === 1 ? "next" : "previous")) : undefined;
  };
  const place: SectionPlace = { name: single ? undefined : sectionName(sections, current), onPrevious: step(-1), onNext: step(1), ref: headRef };

  const refresh = async () => { onChanged(); return (await reload()) !== null; };
  // What is open now, for work that ends after the writer may have opened something else.
  const openNow = useRef(selected);
  openNow.current = selected;
  /** Loads a section's new state while it stays the open one. Says whether the writer is still on it. */
  async function stayOn(id: string) {
    const here = [null, "start", id].includes(openNow.current);
    if (here) { openNow.current = id; setSelected(id); }
    const fresh = await reload();
    onChanged();
    return { here: here && openNow.current === id, fresh: fresh ?? sections };
  }
  async function written(id: string) {
    const { here, fresh } = await stayOn(id);
    const next = nextUnwritten(fresh, id);
    if (here && next) goTo(next.id, "head");
  }
  function deleted() {
    const gone = [current, ...subHeadingsOf(sections, current)].map((s) => s.id);
    const others = sections.filter((s) => !gone.includes(s.id));
    const before = others.filter((s) => s.position < current.position).pop();
    const to = before ?? others[0];
    if (to) goTo(to.id, "head");
    void refresh();
  }

  // Flags to look at. The open section counts its own, with the text as it is now.
  const [openCount, setOpenCount] = useState<{ id: string; count: number } | null>(null);
  const counts = useMemo(() => new Map(sections.map((s) => [s.id, toLookAt(s, s.content, recipe)])), [sections, recipe]);
  const marks = sections.map((s) => sectionMark(s, openCount?.id === s.id ? openCount.count : counts.get(s.id) ?? 0, autoPrepare && !manual.has(s.id)));

  const toPrepare = sections.filter(byAi);
  const noText = sections.filter((s) => s.status === "writing" && !s.content.trim());
  // Part way through an AI run (some sections have an AI draft, others are still empty): a way to carry on.
  const canCarryOn = recipe.writing.ai_draft && noText.length > 0 && !sections.some(isUnprepared) && sections.some((s) => s.ai_draft);
  const hasText = sections.some((s) => s.content.trim());
  const hasPoints = sections.some((s) => s.points);

  const otherScreen = aiWriting || showDraft || showAll || showStart;
  // The points of the scope that the open section covers.
  const owed = contract.expectations.filter((e) => current.expectation_ids.includes(e.id));
  const items = useItems(piece.id, itemScope(recipe, current.id), current.status);
  const panel = !hasPanel(current, owed, items) ? "none"
    : peek !== current.id && (panelChoice ?? (current.ai_draft ? "closed" : "open")) !== "open" ? "closed"
    : size === "wide" ? "beside" : "below";
  // The panel needs the room of the list, so the list shows as a strip for as long as both are there.
  const besideNow = panel === "beside" && !isUnprepared(current) && !otherScreen && !preparing;
  const listFolded = folded || besideNow;

  return (
    <>
      {unsaved && (
        <Modal title="Your latest edits are not saved." onClose={() => setUnsaved(null)}>
          <div className="stack" style={{ gap: 14 }}>
            <p>{unsaved.why}</p>
            <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="btn btn-danger" onClick={() => { setUnsaved(null); unsaved.go(); }}>Leave without saving</button>
              <button type="button" className="btn btn-primary" autoFocus onClick={() => setUnsaved(null)}>Stay here</button>
            </div>
          </div>
        </Modal>
      )}
      {allWritten && onContinue && piece.stage === "writing" && (
        <div className="writing-done" role="region" aria-label="Finish writing">
          <span className="mark ok" aria-hidden="true">✓</span>
          <span role="status"><strong>Writing is complete.</strong> You can still reopen a section to edit it.</span>
          <span className="spacer" />
          <button type="button" className="btn btn-primary btn-small" disabled={busyRun} onClick={() => void leave(onContinue)}>Send to {targetLabel.toLowerCase()} →</button>
        </div>
      )}
      <div ref={boardRef} className={`writing ${size}${single ? " single" : listFolded ? " folded" : ""}`}>
        {!single && (
          <SectionList sections={sections} marks={marks} openId={otherScreen && !preparing ? null : current.id} folded={listFolded} disabled={busyRun} onOpen={open}
            onFold={(fold) => { setFolded(fold); if (besideNow) setPanel(false); }}>
            {toPrepare.length > 0 && (
              <div className="sections-foot">
                <span className="muted">{toPrepare.length} not prepared</span>
                <button type="button" className="link-button" disabled={busyRun} onClick={() => open(toPrepare[0].id)}>Prepare them</button>
              </div>
            )}
            {canCarryOn && (
              <div className="sections-foot">
                <span className="muted">{noText.length} without text</span>
                <button type="button" className="link-button" disabled={busyRun} onClick={() => void leave(() => setAiWriting(true))}>Write them using AI</button>
              </div>
            )}
            {(hasText || hasPoints) && (
              <div className="sections-foot">
                {hasText && <button type="button" className="link-button" disabled={busyRun} aria-current={showDraft || undefined} onClick={() => open("draft")}>Read the full draft</button>}
                {hasPoints && <button type="button" className="link-button" disabled={busyRun} aria-current={showAll || undefined} onClick={() => open("all")}>All points</button>}
              </div>
            )}
          </SectionList>
        )}
        <div className="writing-main">
          {aiWriting ? (
            <AiWritePanel
              sections={sections}
              onRunningChange={setAiRunning}
              onProgress={refresh}
              post={post}
              onFinished={async () => {
                // The new text first: the editor keeps the text it opens with, so opened too early it would stay empty.
                await reload();
                onChanged();
                setAiWriting(false);
                setSelected(single ? sections[0].id : "draft");
              }}
              onBack={() => { setAiWriting(false); setSelected("start"); }}
            />
          ) : showDraft && !preparing ? (
            <FullDraft title={piece.title} sections={sections} onOpen={(id) => goTo(id, "head")} />
          ) : showAll && !preparing ? (
            <DraftOverview sections={sections} onOpen={(id) => goTo(id, "head")} />
          ) : showStart && !preparing ? (
            <StartChoice
              post={post}
              canUseAi={recipe.writing.ai_draft}
              onStart={() => goTo(sections[0].id, "head")}
              onAi={() => setAiWriting(true)}
              onAll={() => setSelected("all")}
            />
          ) : preparing || byAi(current) ? (
            <div className="stack-lg">
              {!preparing && <SectionCard key={current.id} piece={piece} section={current} place={place} owed={owed} allSections={sections} onDeleted={deleted} />}
              <PreparePanel
                key="prepare"
                pieceId={piece.id}
                sections={sections}
                manual={manual}
                onRunningChange={setPreparing}
                onProgress={refresh}
                onFinished={() => { void refresh(); setSelected("start"); }}
                onManual={(id) => setManual((m) => new Set(m).add(id))}
              />
            </div>
          ) : (
            <>
              {/* A section being done by hand can go back to the prepare run at any time. */}
              {autoPrepare && isUnprepared(current) && (
                <p className="notice small row">
                  <span>You're working through this section by hand.</span>
                  <span className="spacer" />
                  <button type="button" className="btn btn-small btn-primary" onClick={() => setManual((m) => { const next = new Set(m); next.delete(current.id); return next; })}>
                    Back to preparing with AI
                  </button>
                </p>
              )}
              <SectionWork
                key={current.id}
                piece={piece}
                section={current}
                recipe={recipe}
                place={place}
                owed={owed}
                items={items}
                panel={panel}
                onPanel={setPanel}
                onPeek={() => setPeek(current.id)}
                blockedResearch={blockedResearch}
                blockedBrief={blockedBrief}
                onChanged={refresh}
                onSaved={(now) => {
                  setSaved((all) => ({ ...all, [current.id]: now }));
                  // The writer is at work here: emptying the only text must not bring back the choice of how to start.
                  setSelected((id) => (id === null || id === "start" ? current.id : id));
                }}
                onWritten={() => written(current.id)}
                onReopened={async () => { await stayOn(current.id); }}
                onDeleted={deleted}
                onLookAt={(count) => setOpenCount(count === null ? null : { id: current.id, count })}
                onBusyChange={setMarking}
                flushRef={flushRef}
                allSections={sections}
              />
            </>
          )}
        </div>
      </div>
    </>
  );
}
