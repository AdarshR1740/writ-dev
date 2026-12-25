import { type ComponentProps, type ReactNode } from "react";
import { ResearchStep } from "../ResearchStep";
import { BriefEditor } from "./BriefEditor";
import { SectionAim, SectionHead } from "./SectionHead";
import { useDeleteSection } from "./useDeleteSection";
import { Writer } from "./Writer";

type WriterProps = ComponentProps<typeof Writer>;

/** The top of a section that is not being written yet: its place, its heading and what it is for. */
export function SectionCard({ piece, section, place, owed, allSections, onDeleted, children }: Pick<WriterProps, "piece" | "section" | "place" | "owed" | "allSections" | "onDeleted"> & { children?: ReactNode }) {
  const deletion = useDeleteSection({ piece, section, allSections, onDeleted });
  return (
    <section className="doc-surface" aria-label={place.name ?? section.heading}>
      <SectionHead place={place} menu={deletion.items} />
      {deletion.dialog}
      <div className="section-title">
        <h2>{section.heading}</h2>
        <SectionAim section={section} owed={owed} />
      </div>
      {children}
    </section>
  );
}

/** One section at the point it has reached: its research, its brief, or its text. */
export function SectionWork({ blockedResearch, blockedBrief, ...props }: WriterProps & {
  blockedResearch: string | null;
  blockedBrief: string | null;
}) {
  const { piece, section, owed, items, onChanged } = props;
  if (section.status === "writing" || section.status === "written") return <Writer {...props} />;
  return (
    <div className="stack-lg">
      <SectionCard piece={piece} section={section} place={props.place} owed={owed} allSections={props.allSections} onDeleted={props.onDeleted} />
      {section.status === "research"
        ? <ResearchStep piece={piece} section={section} blocked={blockedResearch} onAdvanced={onChanged} />
        : <BriefEditor section={section} items={items} blocked={blockedBrief} onConfirmed={onChanged} />}
    </div>
  );
}
