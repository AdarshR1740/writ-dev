import { useEffect, useRef } from "react";
import { type Draft } from "../../lib/outlineRows";
import { MoreMenu } from "../MoreMenu";

/** The points of the scope, each with the sections that cover it. A missing one can be added to a section here. */
export function CoverageList({ points, sections, fixed, onLink }: {
  points: { id: string; text: string; sections: number[] }[];
  /** The main headings a point can be added to. */
  sections: { row: Draft; number: number }[];
  fixed: boolean;
  onLink: (key: string, pointId: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  // The button that opens the list is in the bar that stays on screen, so the list itself may be out of view.
  // The braces matter: in new browsers scrollIntoView returns a promise, and an effect may only return a clean-up function.
  useEffect(() => { box.current?.scrollIntoView?.({ block: "nearest" }); }, []);
  return (
    <div className="outline-coverage" ref={box} id="outline-coverage">
      <h3>Points from your scope</h3>
      <ul>
        {points.map((p) => (
          <li key={p.id} className={p.sections.length ? undefined : "missing"}>
            <span className={`mark${p.sections.length ? " ok" : ""}`} aria-hidden="true">{p.sections.length ? "✓" : "!"}</span>
            <span className="outline-coverage-text">{p.text}</span>
            {p.sections.length > 0
              ? <span className="small muted">{p.sections.length === 1 ? "Section" : "Sections"} {p.sections.join(", ")}</span>
              : fixed || sections.length === 0 ? <span className="small">Not covered</span>
                : <MoreMenu className="btn btn-small" trigger={<><span className="sr-only">Not covered. </span>Add to a section ▾</>}
                  items={sections.map(({ row, number }) => ({ label: `${number}. ${row.heading.trim()}`, onSelect: () => onLink(row.key, p.id) }))} />}
          </li>
        ))}
      </ul>
    </div>
  );
}
