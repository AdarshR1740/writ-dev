import { BLOCK_LABELS, type Expectation, type ResearchItem, type Section } from "../../lib/types";
import { beatsOf } from "../../lib/beats";
import { PointsList } from "../SectionPrep";
import { ItemList } from "./ItemList";

/** What a piece's only section is for and what it owes the reader. */
export type AboutSection = { purpose: string; owed: Expectation[] };

/** The prepared points, brief, planned structure and approved research beside the text, so the section can be written without leaving the screen. */
export function SectionRail({ section, items, number, about }: { about?: AboutSection; section: Section; items: ResearchItem[] | null; number: (id: string | null) => number }) {
  const beats = beatsOf(section.structure);
  return (
  <aside className="rail brief-rail" aria-label="Talking points, brief and research">
    {about?.purpose && <><h3>What this piece is for</h3><p className="small">{about.purpose}</p></>}
    {about && about.owed.length > 0 && <><h3>What it owes the reader</h3><ul className="owes small">{about.owed.map((e) => <li key={e.id}>{e.text}</li>)}</ul></>}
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
    {beats.length > 0 && (
      <>
        <h3>Beats</h3>
        <ol className="brief-view">{beats.map((b) => <li key={b.id}><span><strong>{b.name}</strong>: {b.note}</span></li>)}</ol>
      </>
    )}
    {beats.length === 0 && (section.structure ?? []).length > 0 && (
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
