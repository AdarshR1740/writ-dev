import { type RefObject } from "react";
import { supabase } from "../../lib/supabase";
import { type Contract, type Piece, type Section } from "../../lib/types";
import { ResearchStep } from "../ResearchStep";
import { ClearButton } from "../ui";
import { type Recipe } from "../../lib/recipes";
import { BriefEditor } from "./BriefEditor";
import { Writer } from "./Writer";
import { itemScope } from "./useItems";
import { type SavedText } from "./useSectionText";
import { coversAll, removedWith } from "../../lib/sectionTree";

export function SectionWork({ piece, section, contract, recipe, blockedResearch, blockedBrief, onChanged, onSaved, flushRef, onNext, onDeleted, nextDisabled, allSections, busyRun }: {
  piece: Piece;
  section: Section;
  contract: Contract;
  recipe: Recipe;
  blockedResearch: string | null;
  blockedBrief: string | null;
  onChanged: () => void;
  /** The text of this section was saved. */
  onSaved: (saved: SavedText) => void;
  flushRef: RefObject<(() => Promise<void>) | null>;
  /** Opens the next section, when there is one. */
  onNext?: () => void;
  /** Called after this section has been deleted, so the page can pick another one. */
  onDeleted: () => void;
  nextDisabled?: boolean;
  allSections: Section[];
  /** A prepare or AI-write run is going: nothing may be removed under it. */
  busyRun: boolean;
}) {
  const owed = contract.expectations.filter((e) => section.expectation_ids.includes(e.id));
  const inEditor = section.status === "writing" || section.status === "written";
  // A piece's only section has no card above its text: what it is for shows in the editor's points panel instead.
  const about = inEditor && allSections.length === 1 ? { purpose: section.purpose, owed } : undefined;
  return (
    <>
      {!about && <div className="gate page-head">
        <div className="row" style={{ alignItems: "center" }}>
          <span className="eyebrow">Section {section.position} of {allSections.length}</span>
          <span className="spacer" />
          {piece.stage !== "done" && (
            <ClearButton what="this section" label="Delete section" verb="Delete" busyText="Deleting…"
              disabledReason={busyRun ? "Wait for the AI run to finish" : coversAll(allSections, section) ? "A piece needs at least one section" : null}
              consequence={removedWith(allSections, section)}
              onConfirm={async () => {
                const { error: err } = await supabase.rpc("delete_section", { target_section: section.id });
                if (err) throw new Error(/edit_locked/.test(err.message) ? err.message.replace(/^.*edit_locked:\s*/, "") : err.message);
                onDeleted();
                onChanged();
              }} />
          )}
        </div>
        {/* Once the section is being written its heading is edited in the editor, so it isn't shown twice. */}
        {!inEditor && <h2>{section.heading}</h2>}
        {section.purpose && <p className="muted">{section.purpose}</p>}
        {owed.length > 0 && (
          // The points this section owes the reader, tucked away so the section's text starts higher up the page.
          <details className="owes-details small">
            <summary className="muted">What this section owes the reader ({owed.length})</summary>
            <ul className="owes small">{owed.map((e) => <li key={e.id}>{e.text}</li>)}</ul>
          </details>
        )}
      </div>}
      {section.status === "research" && (
        <ResearchStep piece={piece} section={section} blocked={blockedResearch} onAdvanced={onChanged} />
      )}
      {section.status === "brief" && <BriefEditor section={section} scope={itemScope(recipe, section.id)} blocked={blockedBrief} onConfirmed={onChanged} />}
      {inEditor && (
        <Writer piece={piece} section={section} recipe={recipe} onChanged={onChanged} onSaved={onSaved} flushRef={flushRef} onNext={onNext} nextDisabled={nextDisabled} allSections={allSections} about={about} />
      )}
    </>
  );
}
