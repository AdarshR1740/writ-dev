import { useState, type ReactNode, type RefObject } from "react";
import { type Expectation, type Section } from "../../lib/types";
import { MoreMenu, type MenuItem } from "../MoreMenu";

/** Where the open section sits in the piece, and how to go to the ones beside it. The same for each section of a piece. */
export interface SectionPlace {
  /** "Section 3". Left out, with the arrows, for a piece's only section. */
  name?: string;
  onPrevious?: () => void;
  onNext?: () => void;
  ref: RefObject<HTMLDivElement | null>;
}

/** The line at the top of a section: the arrows, its number, and what can be done with it. */
export function SectionHead({ place, toLookAt = 0, onLook, menu, children }: {
  place: SectionPlace;
  /** Open flags from the checks. */
  toLookAt?: number;
  onLook?: () => void;
  menu: MenuItem[];
  children?: ReactNode;
}) {
  return (
    <div className="section-head" ref={place.ref} tabIndex={-1} role="group" aria-label={place.name ?? "Your text"}>
      {place.name && (
        <>
          <span className="section-arrows">
            <button type="button" className="btn btn-small btn-square" data-go="previous" aria-label="Previous section" title="Previous section" disabled={!place.onPrevious} onClick={place.onPrevious}>‹</button>
            <button type="button" className="btn btn-small btn-square" data-go="next" aria-label="Next section" title="Next section" disabled={!place.onNext} onClick={place.onNext}>›</button>
          </span>
          <span className="small muted">{place.name}</span>
        </>
      )}
      {toLookAt > 0 && <button type="button" className="tag flag flag-jump" onClick={onLook}>{toLookAt} to look at ↓</button>}
      <span className="spacer" />
      {children}
      {menu.length > 0 && <MoreMenu label="More actions" items={menu} />}
    </div>
  );
}

/** Under a section's heading: what it is for, and the points of the scope it covers. */
export function SectionAim({ section, owed, showPoints = true }: { section: Section; owed: Expectation[]; showPoints?: boolean }) {
  const [open, setOpen] = useState(false);
  const covers = showPoints && owed.length > 0;
  if (!section.purpose && !covers) return null;
  return (
    <div className="section-aim">
      {section.purpose && <p>{section.purpose}</p>}
      {covers && (
        <>
          <button type="button" className="link-button" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            Covers {owed.length} {owed.length === 1 ? "point" : "points"} <span aria-hidden="true">{open ? "⌃" : "⌄"}</span>
          </button>
          {open && <ul className="owes small">{owed.map((e) => <li key={e.id}>{e.text}</li>)}</ul>}
        </>
      )}
    </div>
  );
}
