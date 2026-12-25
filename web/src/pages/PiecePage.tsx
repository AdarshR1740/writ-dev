import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { must, useLoad } from "../lib/useLoad";
import { formatDate } from "../lib/format";
import { STAGES, type Piece, type Stage } from "../lib/types";
import { ErrorText, Loading } from "../components/ui";
import { ScopeStep } from "../components/ScopeStep";
import { ResearchStep } from "../components/ResearchStep";
import { normalise, stagesFor } from "../lib/recipes";
import { isOneSection } from "../lib/stepViews";
import { LineagePanel, ReviewDue, ReviseDialog } from "../components/PieceHistory";
import { OutlineStep } from "../components/OutlineStep";
import { WritingStep } from "../components/WritingStep";
import { ImagePromptsStep } from "../components/ImagePromptsStep";
import { SignOffStep } from "../components/SignOffStep";
import { PieceMenu } from "../components/PieceMenu";
import { PieceTitle } from "../components/PieceTitle";

export function PiecePage() {
  const { pieceId } = useParams();
  const { data: piece, error, reload } = useLoad(
    async () => must<Piece>(await supabase.from("pieces").select("*").eq("id", pieceId!).single()),
    [pieceId],
  );
  const [view, setView] = useState<Stage | "image" | null>(null);
  // The title or keyword that is being saved from the header, or null.
  const titleSaving = useRef<Promise<void> | null>(null);
  // While the Writing step is open: saves its text, then goes on.
  const leavingWriting = useRef<((go: () => void) => void) | null>(null);
  const [revising, setRevising] = useState(false);
  // The Writing step is running something long (preparing the sections, or the AI writing them): stay on this step.
  const [runBusy, setRunBusy] = useState(false);
  // Writing is complete when every section is marked written; sign-off then takes over as the current step.
  const { data: sectionStates, reload: reloadSections } = useLoad(
    async () => must<{ status: string }[]>(await supabase.from("piece_sections").select("status").eq("piece_id", pieceId!)),
    [pieceId],
  );

  // Brings the tab of the open step into view when another step opens. Not at any other time: the writer is reading further down.
  const tabs = useRef<HTMLOListElement>(null);
  const step = view ?? piece?.stage;
  useEffect(() => { tabs.current?.querySelector('[aria-current="step"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest" }); }, [step]);

  if (error && piece?.id !== pieceId) return <ErrorText>{error}</ErrorText>;
  if (!piece) return <Loading />;
  const recipe = normalise(piece.recipe);
  // Only the stages this piece's workflow uses (a LinkedIn post has no outline).
  const baseStages = STAGES.filter((s) => stagesFor(recipe).includes(s.key))
    .map((s) => (s.key === "done" && !recipe.signoff.required ? { ...s, label: "Finish" } : s));
  const stages: { key: Stage | "image"; label: string }[] = [];
  for (const s of baseStages) {
    if (s.key === "done" && recipe.image_prompts.enabled) {
      stages.push({ key: "image", label: "Image prompts" });
    }
    stages.push(s);
  }
  const current = stages.findIndex((s) => s.key === piece.stage);
  const shown = view ?? piece.stage;
  // The title and keyword are part of planning the sections: they are fixed once the outline is confirmed. Beats have no such step.
  const titleEditable = shown === "outline" && piece.stage === "outline" && !piece.outline_confirmed_at && !isOneSection(recipe.outline.mode);
  const writingDone = piece.stage === "writing" && (sectionStates?.length ?? 0) > 0 && sectionStates!.every((s) => s.status === "written");

  return (
    <div className="page piece-page">
      <div className="page-head">
        {/* A later load that fails leaves the step, and the text being typed, as it is. */}
        <ErrorText>{error}</ErrorText>
        <span className="eyebrow"><Link to="/pieces">Write</Link> · <span className="id">{piece.code} v{piece.version}</span></span>
        <PieceTitle piece={piece} editable={titleEditable} asksKeyword={recipe.brief.keyword} onSaved={reload} saving={titleSaving}>
          {piece.stage === "done" && (
            <>
              <button type="button" className="btn" onClick={() => setRevising(true)}>Revise</button>
              <Link to={`/repurpose/new?from=${piece.id}`} className="btn">Repurpose</Link>
            </>
          )}
          <PieceMenu piece={piece} />
        </PieceTitle>
        <p className="muted small">
          {piece.primary_keyword && !titleEditable && <><span>{piece.primary_keyword}</span> · </>}
          {recipe.sections.research && <>{piece.section_timing === "up_front" ? "Section research up front" : "Section research one at a time"} · </>}started {formatDate(piece.created_at)}
          {piece.stage === "done" && !piece.revised_by && piece.review_due_at && new Date(piece.review_due_at) > new Date() && (
            <> · next review {formatDate(piece.review_due_at)}{piece.last_reviewed_at ? ` (last ${formatDate(piece.last_reviewed_at)})` : ""}</>
          )}
        </p>
      </div>

      {piece.revised_by && (
        <p className="notice small">This version was revised. <Link to={`/pieces/${piece.revised_by}`}>Open the newer version</Link>.</p>
      )}
      <ReviewDue piece={piece} onChanged={reload} />
      <LineagePanel piece={piece} />
      {piece.origin_notes && piece.stage !== "done" && (
        <details className="notes-strip small" open={piece.stage === "contract" || piece.stage === "research"}>
          <summary>Notes from repurposing</summary>
          <p style={{ whiteSpace: "pre-wrap" }}>{piece.origin_notes}</p>
        </details>
      )}
      {revising && <ReviseDialog piece={piece} onClose={() => setRevising(false)} />}

      <ol className="stages" aria-label="Stages" ref={tabs}>
        {stages.map((s, i) => {
          // Sign-off and image prompts open alongside writing; sign-off shows what's still missing.
          const reachable = i <= current || ((s.key === "done" || s.key === "image") && piece.stage === "writing");
          const state = piece.stage === "done" || i < current || (writingDone && s.key === "writing") ? "done" : i === current || reachable ? "current" : "later";
          return (
            <li key={s.key}>
              <button
                type="button"
                className={`stage ${state}${shown === s.key ? " shown" : ""}`}
                disabled={state === "later" || (runBusy && s.key !== shown)}
                aria-current={shown === s.key ? "step" : undefined}
                onClick={() => {
                  if (s.key === shown) return;
                  const go = () => (leavingWriting.current ? leavingWriting.current(() => setView(s.key)) : setView(s.key));
                  // A title that could not be saved stays on screen with the reason.
                  if (titleSaving.current) titleSaving.current.then(go, () => {});
                  else go();
                }}
              >
                <span className="stage-n">{i + 1}</span>
                {s.label}
              </button>
            </li>
          );
        })}
      </ol>

      {shown === "contract" && (
        <ScopeStep
          piece={piece}
          recipe={recipe}
          onAdvanced={() => { setView(null); reload(); }}
          // Stay on this step while the piece reloads: it moves back here only once the reload is in.
          onReopened={() => { setView("contract"); reload(); }}
          next={current >= 0 && stages[current].key !== "contract" ? { label: stages[current].label, onOpen: () => setView(null) } : null}
        />
      )}
      {shown === "research" && <ResearchStep piece={piece} onAdvanced={() => { setView(null); reload(); }} />}
      {shown === "outline" && <OutlineStep key={piece.id} piece={piece} headerSaving={titleSaving} onChanged={reload} onAdvanced={() => { setView(null); reload(); }} />}
      {shown === "writing" && (
        <WritingStep
          piece={piece}
          onChanged={() => { reload(); reloadSections(); }}
          onBusyChange={setRunBusy}
          leaving={leavingWriting}
          onContinue={() => setView(recipe.image_prompts.enabled ? "image" : "done")}
          finishLabel={recipe.image_prompts.enabled ? "image prompts" : recipe.signoff.required ? "Sign-off" : "Finish"}
        />
      )}
      {shown === "image" && (
        <ImagePromptsStep
          piece={piece}
          onChanged={reload}
          onContinue={() => setView("done")}
        />
      )}
      {shown === "done" && <SignOffStep piece={piece} onChanged={reload} />}
    </div>
  );
}
