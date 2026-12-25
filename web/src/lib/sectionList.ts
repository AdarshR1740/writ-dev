import { type Section } from "./types";

/** The number of each main heading: 1, 2, 3. A sub-heading has none, as in the outline. */
export function sectionNumbers(sections: Section[]): Map<string, number> {
  const numbers = new Map<string, number>();
  for (const s of sections) if (s.level !== 3) numbers.set(s.id, numbers.size + 1);
  return numbers;
}

/** "3. " before a main heading, and nothing before a sub-heading. */
export const numberPrefix = (numbers: Map<string, number>, s: Section) => (numbers.has(s.id) ? `${numbers.get(s.id)}. ` : "");

/** "Section 3", or "Sub-heading in section 3". */
export function sectionName(sections: Section[], s: Section): string {
  const numbers = sectionNumbers(sections);
  if (s.level !== 3) return `Section ${numbers.get(s.id)}`;
  const above = sections.slice(0, sections.findIndex((x) => x.id === s.id)).filter((x) => x.level !== 3).pop();
  return above ? `Sub-heading in section ${numbers.get(above.id)}` : "Sub-heading";
}

/** The first section after this one that is not marked written. If there is none, the first one from the top. */
export const nextUnwritten = (sections: Section[], id: string): Section | undefined => {
  const at = sections.findIndex((s) => s.id === id);
  return [...sections.slice(at + 1), ...sections.slice(0, at)].find((s) => s.status !== "written");
};

export interface SectionMark {
  kind: "written" | "look" | "ready" | "empty";
  words: string;
}

/** The one mark of a section in the list. `byAi`: Writ prepares it, and the writer has not chosen to do it by hand. */
export function sectionMark(s: Section, toLookAt: number, byAi: boolean): SectionMark {
  if (s.status === "written") return { kind: "written", words: "Written" };
  if (toLookAt > 0) return { kind: "look", words: `${toLookAt} to look at` };
  if (s.status === "writing") return { kind: "ready", words: s.content.trim() ? "Started" : "Ready to write" };
  return { kind: "empty", words: byAi ? "Not prepared" : s.status === "research" ? "Research" : "Brief" };
}
