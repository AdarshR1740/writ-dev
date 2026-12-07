import { BLOCK_LABELS, type ResearchItem, type Section } from "../../lib/types";
import { PointsList } from "../SectionPrep";
import { ItemList } from "./ItemList";

/** The prepared points, brief, planned structure and approved research beside the text, so the section can be written without leaving the screen. */
export function SectionRail({ section, items, number }: { section: Section; items: ResearchItem[] | null; number: (id: string | null) => number }) {
  return (
  <aside className="rail brief-rail" aria-label="Talking points, brief and research">
    {/* The prepared talking points, with their sources, so the section can be written without leaving this screen. */}
    {section.points && <PointsList points={section.points} number={number} />}
    {/* The brief mirrors the points when the section was prepared, so it is shown only for a hand-made one. */}
    {!section.points && (section.brief ?? []).length > 0 && <h3>Brief</h3>}
    {!section.points && (
      <ul className="brief-view">
        {(section.brief ?? []).map((b, i) => (
          <li key={i}>
            <span>{b.text}</span>
            {b.refs.map((r) => <a key={r} href={`#ref-${r}`} className="tag">[{number(r)}]</a>)}
          </li>
        ))}
      </ul>
    )}
    {(section.structure ?? []).length > 0 && (
      <>
        <h3>Planned structure</h3>
        <ol className="brief-view">
          {section.structure!.map((b, i) => (
            <li key={i}><span><strong>{BLOCK_LABELS[b.type] ?? b.type}</strong>: {b.note}</span></li>
          ))}
        </ol>
      </>
    )}
    <h3>Approved research</h3>
    <ItemList items={items} />
  </aside>
  );
}
