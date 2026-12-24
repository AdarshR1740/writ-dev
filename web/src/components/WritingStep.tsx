import { useEffect, useRef, useState, type RefObject } from "react";
import { errorMessage, supabase } from "../lib/supabase";
import { must, useLoad } from "../lib/useLoad";
import { type Contract, type Piece, type Section } from "../lib/types";
import { ErrorText, Loading, Modal } from "./ui";
import { normalise } from "../lib/recipes";
import { hasOutlineStep, writingState } from "../lib/stepViews";
import { AiWritePanel, DraftOverview, FullDraft, PreparePanel, StartChoice, isUnprepared } from "./SectionPrep";
import { STATUS_LABEL } from "./writing/CheckStatus";
import { SectionWork } from "./writing/SectionWork";
import { type SavedText } from "./writing/useSectionText";
import { subHeadingsOf } from "../lib/sectionTree";

/** Sections: research -> review -> brief -> write, one section at a time or research up front. */
export function WritingStep({ piece, onChanged, onContinue, onBusyChange, finishLabel, leaving }: {
  piece: Piece;
  onChanged: () => void;
  /** Told when a prepare or AI-writing run starts and stops. */
  onBusyChange?: (busy: boolean) => void;
  /** Opens the next step (image prompts or sign-off). */
  onContinue?: () => void;
  finishLabel?: string;
  /** Holds the way out of this step while it is open: it saves the text first, then goes on. */
  leaving?: RefObject<((go: () => void) => void) | null>;
}) {
  const { data, error, reload } = useLoad(async () => {
    const [sections, contract] = await Promise.all([
      supabase.from("piece_sections").select("*").eq("piece_id", piece.id).order("position").then(must<Section[]>),
      supabase.from("piece_contracts").select("*").eq("piece_id", piece.id).single().then(must<Contract>),
    ]);
    return { sections, contract };
  }, [piece.id]);
  // A section id, "all" for the overview of every section, or null for the first one still to do.
  const [selected, setSelected] = useState<string | null>(null);
  // Sections the writer chose to work through by hand (the old research and brief steps) instead of the prepare run.
  const [manual, setManual] = useState<Set<string>>(new Set());
  // The prepare run is going: its progress stays on screen, whatever is selected, and the section list waits.
  const [preparing, setPreparing] = useState(false);
  // "Write using AI" has been chosen: the AI is writing every section from its points (or paused part way).
  const [aiWriting, setAiWriting] = useState(false);
  const [aiRunning, setAiRunning] = useState(false);
  // Tell the page while a run is going, so the step tabs can't take the writer away from it.
  useEffect(() => { onBusyChange?.(preparing || aiRunning); }, [preparing, aiRunning]);
  useEffect(() => () => onBusyChange?.(false), []);

  // Texts saved here since the sections were loaded. The newest one wins, also over a load that was already under way.
  const [saved, setSaved] = useState<Record<string, SavedText>>({});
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

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!data) return <Loading />;
  const { contract } = data;
  const sections = data.sections.map((s) => (saved[s.id]?.content_rev > s.content_rev ? { ...s, ...saved[s.id] } : s));
  if (sections.length === 0) return <p className="notice">This piece has no sections. Reopen the outline and add some.</p>;
  // One section: no list to choose from, so the text has the whole page.
  const single = sections.length === 1;
  const showAll = selected === "all";
  const showDraft = selected === "draft";
  const current = sections.find((s) => s.id === selected) ?? sections.find((s) => s.status !== "written") ?? sections[0];
  const recipe = normalise(piece.recipe);
  const targetLabel = finishLabel ?? (recipe.image_prompts.enabled ? "image prompts" : recipe.signoff.required ? "Sign-off" : "Finish");
  // Formats with an outline are prepared by the AI: a web search and talking points for each section, in turn.
  // A post planned in beats is ready to write as soon as its beats are confirmed, so nothing is left to prepare.
  const autoPrepare = hasOutlineStep(recipe.outline.mode);
  const post = recipe.outline.mode === "beats";
  const unprepared = sections.filter(isUnprepared);
  const noText = sections.filter((s) => s.status === "writing" && !s.content.trim());
  // Once every section is prepared and no one has started writing, the choice is how: by hand, or using the AI.
  const { startable } = writingState(sections, autoPrepare);
  const showStart = startable && (selected === null || selected === "start");
  const busyRun = preparing || aiRunning;
  const upFront = piece.section_timing === "up_front" && recipe.sections.research;
  const researchOpen = sections.filter((s) => s.status === "research").length;

  // Up front: no briefs until every section's research is reviewed.
  // One at a time: a section's research waits for the earlier sections to be written.
  const blockedResearch = (s: Section) =>
    !upFront && sections.some((x) => x.position < s.position && x.status !== "written")
      ? "Write the earlier sections first. This piece researches one section at a time."
      : null;
  const blockedBrief = upFront && researchOpen > 0
    ? `Review the research for all sections first (${researchOpen} still open). This piece researches every section up front.`
    : null;

  const refresh = () => { reload(); onChanged(); };
  const open = (id: string) => void leave(() => setSelected(id));
  const nextSection = sections.filter((x) => x.position > current.position).sort((a, b) => a.position - b.position)[0];

  const writtenCount = sections.filter((x) => x.status === "written").length;
  const allWritten = writtenCount === sections.length;
  const left = sections.length - writtenCount;

  return (
    <div className="writing-wrap">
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
    {onContinue && piece.stage === "writing" && (
      <div className="writing-bar" role="region" aria-label="Finish writing">
        <span className="small">
          {allWritten
            ? <><strong>Writing is complete.</strong> You can still reopen a section to edit it.</>
            : single ? "Not marked as written yet" : <>{writtenCount} of {sections.length} sections written</>}
        </span>
        <span className="spacer" />
        <button type="button" className="btn btn-primary btn-small" disabled={busyRun}
          title={!allWritten ? `${left} ${left === 1 ? "section is" : "sections are"} not marked written yet. ${targetLabel.toLowerCase() === "image prompts" ? "Image prompts shows" : "Sign-off shows"} what is still missing, and you can come back here.` : undefined}
          onClick={() => void leave(onContinue)}>
          Send to {targetLabel.toLowerCase()} →
        </button>
      </div>
    )}
    <div className={`writing${single ? " single" : ""}`}>
      {!single && <nav className="section-nav" aria-label="Sections">
        <p className="small faint section-progress" aria-live="polite">
          {writtenCount} of {sections.length} written
        </p>
        {sections.some((s) => s.points) && (
          <button type="button" className={`section-link${showAll ? " active" : ""}`} disabled={busyRun} onClick={() => open("all")}>
            <span className="dot" />
            <span className="stack" style={{ gap: 0 }}>
              <span>All sections</span>
              <span className="small faint">{sections.filter((s) => s.points).length} of {sections.length} prepared</span>
            </span>
          </button>
        )}
        {sections.some((s) => s.content.trim()) && (
          <button type="button" className={`section-link${showDraft ? " active" : ""}`} disabled={busyRun} onClick={() => open("draft")}>
            <span className="dot" />
            <span className="stack" style={{ gap: 0 }}>
              <span>Complete draft</span>
              <span className="small faint">{sections.filter((s) => s.content.trim()).length} of {sections.length} with text</span>
            </span>
          </button>
        )}
        {sections.map((s) => (
          <button key={s.id} type="button" className={`section-link${s.level === 3 ? " is-sub" : ""}${!showAll && !showDraft && !showStart && s.id === current.id ? " active" : ""}`} disabled={busyRun} onClick={() => open(s.id)}>
            <span className={`dot ${s.status === "written" ? "done" : s.id === current.id ? "pending" : ""}`} />
            <span className="stack" style={{ gap: 0 }}>
              <span>{s.level === 3 ? "" : `${s.position}. `}{s.heading}</span>
              <span className="small faint">{autoPrepare && isUnprepared(s) && !manual.has(s.id) ? "Not prepared" : STATUS_LABEL[s.status]}</span>
            </span>
          </button>
        ))}
      </nav>}
      <div className="stack-lg" style={{ minWidth: 0 }}>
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
          <FullDraft title={piece.title} sections={sections} onOpen={(id) => setSelected(id)} />
        ) : showAll && !preparing ? (
          <DraftOverview sections={sections} onOpen={(id) => setSelected(id)} />
        ) : showStart && !preparing ? (
          <StartChoice
            post={post}
            canUseAi={recipe.writing.ai_draft}
            onStart={() => setSelected(sections[0].id)}
            onAi={() => setAiWriting(true)}
            onAll={() => setSelected("all")}
          />
        ) : preparing || (autoPrepare && isUnprepared(current) && !manual.has(current.id)) ? (
          <PreparePanel
            pieceId={piece.id}
            sections={sections}
            manual={manual}
            onRunningChange={setPreparing}
            onProgress={refresh}
            onFinished={() => { refresh(); setSelected("start"); }}
            onManual={(id) => setManual((m) => new Set(m).add(id))}
          />
        ) : (
          <>
            {/* A section being done by hand can go back to the prepare run at any time. */}
            {autoPrepare && isUnprepared(current) && manual.has(current.id) && (
              <p className="notice small row">
                <span>You're working through this section by hand.</span>
                <span className="spacer" />
                <button type="button" className="btn btn-small btn-primary" onClick={() => setManual((m) => { const next = new Set(m); next.delete(current.id); return next; })}>
                  Back to preparing with AI
                </button>
              </p>
            )}
            {/* Part way through an AI run (some sections have an AI draft, others are still empty): a way to carry on. */}
            {recipe.writing.ai_draft && unprepared.length === 0 && sections.some((s) => s.ai_draft) && noText.length > 0 && (
              <p className="notice small row">
                <span>{noText.length} {noText.length === 1 ? "section has" : "sections have"} no text yet.</span>
                <span className="spacer" />
                <button type="button" className="btn btn-small" onClick={() => void leave(() => setAiWriting(true))}>Write the rest using AI</button>
              </p>
            )}
            {autoPrepare && unprepared.some((s) => !manual.has(s.id)) && (
              <p className="notice small row">
                <span>{unprepared.length} {unprepared.length === 1 ? "section is" : "sections are"} not prepared yet.</span>
                <span className="spacer" />
                <button type="button" className="btn btn-small" onClick={() => open(unprepared.find((s) => !manual.has(s.id))!.id)}>Prepare them</button>
              </p>
            )}
            <SectionWork
              key={current.id}
              piece={piece}
              section={current}
              contract={contract}
              recipe={recipe}
              blockedResearch={blockedResearch(current)}
              blockedBrief={blockedBrief}
              onChanged={refresh}
              onSaved={(now) => {
                setSaved((all) => ({ ...all, [current.id]: now }));
                // The writer is at work here: emptying the only text must not bring back the choice of how to start.
                setSelected((id) => id ?? current.id);
              }}
              flushRef={flushRef}
              onNext={nextSection ? () => open(nextSection.id) : undefined}
              onDeleted={() => {
                const others = sections.filter((x) => x.id !== current.id && !subHeadingsOf(sections, current).some((c) => c.id === x.id));
                const before = others.filter((x) => x.position < current.position).pop();
                setSelected((before ?? others[0])?.id ?? null);
              }}
              nextDisabled={busyRun}
              busyRun={busyRun}
              allSections={sections}
            />
          </>
        )}
      </div>
    </div>
    </div>
  );
}

export { ContractResults } from "./writing/ContractResults";
