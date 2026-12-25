import { useEffect, useRef, type ReactNode } from "react";
import { type Section } from "../../lib/types";
import { numberPrefix, sectionNumbers, type SectionMark } from "../../lib/sectionList";

const SIGN: Record<SectionMark["kind"], string> = { written: "✓", look: "!", ready: "", empty: "" };

function MarkSign({ mark }: { mark: SectionMark }) {
  return <span className={`section-mark ${mark.kind}`} aria-hidden="true">{SIGN[mark.kind]}</span>;
}

/** The sections of the piece, with how far each one is. Folded, it is a strip with only the marks. */
export function SectionList({ sections, marks, openId, folded, onFold, disabled, onOpen, children }: {
  sections: Section[];
  /** One for each section, in the same order. */
  marks: SectionMark[];
  /** The section on screen, or null when something else is (the full draft, say). */
  openId: string | null;
  folded: boolean;
  onFold: (folded: boolean) => void;
  /** An AI run is going: nothing can be opened. */
  disabled: boolean;
  onOpen: (id: string) => void;
  /** The lines at the foot of the list. */
  children?: ReactNode;
}) {
  const numbers = sectionNumbers(sections);
  const written = sections.filter((s) => s.status === "written").length;
  const rows = useRef<HTMLOListElement>(null);
  const foldButton = useRef<HTMLButtonElement>(null);
  const foldedByHand = useRef(false);
  // Keeps the open section in view inside the list. The page itself does not move.
  useEffect(() => {
    const box = rows.current;
    const row = box?.querySelector<HTMLElement>("[aria-current]");
    if (!box || !row) return;
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
  }, [openId, folded]);
  // The fold button is another element once the list has folded: it keeps the focus.
  useEffect(() => {
    if (foldedByHand.current) foldButton.current?.focus();
    foldedByHand.current = false;
  }, [folded]);
  const fold = (
    <button ref={foldButton} type="button" className="btn btn-small btn-square" aria-expanded={!folded} aria-label="Section list" title={folded ? "Unfold the list" : "Fold the list"}
      onClick={() => { foldedByHand.current = true; onFold(!folded); }}>{folded ? "›" : "‹"}</button>
  );

  return (
    <nav className={`sections${folded ? " folded" : ""}`} aria-label="Sections">
      <div className="sections-head">
        {!folded && <><strong>Sections</strong><span className="small muted" aria-live="polite">{written} of {sections.length} written</span></>}
        {fold}
      </div>
      {!folded && <div className="sections-progress" aria-hidden="true"><span style={{ width: `${(written / sections.length) * 100}%` }} /></div>}
      <ol ref={rows} className="sections-rows">
        {sections.map((s, i) => {
          const heading = `${numberPrefix(numbers, s)}${s.heading}`;
          return (
            <li key={s.id} className={s.level === 3 ? "sub" : undefined}>
              <button type="button" disabled={disabled} aria-current={s.id === openId ? "true" : undefined} title={folded ? s.heading : undefined}
                aria-label={folded ? `${heading}: ${marks[i].words}` : undefined} onClick={() => onOpen(s.id)}>
                <MarkSign mark={marks[i]} />
                {!folded && (
                  <span className="sections-text">
                    {heading}
                    <span className={marks[i].kind === "look" ? "sections-look" : "sr-only"}>{marks[i].kind === "look" ? "" : ": "}{marks[i].words}</span>
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ol>
      {!folded && children}
    </nav>
  );
}
