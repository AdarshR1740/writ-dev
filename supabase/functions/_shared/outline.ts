/**
 * The outline as a list of rows in document order: a main heading (level 2) and the sub-headings (level 3) under it. The pure
 * rules for changing one live here, apart from the AI calls, so they can be tested on their own.
 */

export const BLOCK_TYPES = ["answer", "paragraph", "bullets", "steps", "table", "example", "data", "subheading", "faq", "quote", "takeaway"] as const;

/** "off": one section and no Outline step. "beats": one section, planned as beats on the Outline step. Same rule as isOneSection in the app's stepViews.ts. */
export const isOneSection = (mode: string | undefined) => mode === "off" || mode === "beats";

export interface Beat { type: "beat"; name: string; note: string }
export const MAX_BEATS = 8;
export const BEAT_NAME_MAX = 60;
export const BEAT_LINE_MAX = 300;

/** Shortens at a word, so a beat that is a little too long is still usable. */
const cut = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1).replace(/\s+\S*$/, "")}…`);

/** The beats a model suggested, within the limits the database keeps. One without a name or a line is dropped. */
export function cleanBeats(beats: { name?: string; line?: string }[]): Beat[] {
  return beats.map((b) => ({ type: "beat" as const, name: cut((b.name ?? "").trim(), BEAT_NAME_MAX), note: cut((b.line ?? "").trim(), BEAT_LINE_MAX) }))
    .filter((b) => b.name && b.note).slice(0, MAX_BEATS);
}

/** The planned structure of a section as prompt lines: a beat by its name, any other block by its type. */
export const structureLines = (blocks: { type: string; name?: string; note: string }[]) =>
  blocks.map((b) => `- ${b.type === "beat" ? b.name : b.type}: ${b.note}`).join("\n");

export const LEVEL_DEPTHS = ["short", "standard", "deep"];

/**
 * Makes a list of outline sections safe to use: the first is a main heading, a level is 2 or 3, a depth is one of the three,
 * and a sub-heading owes no expectations (its main heading does).
 */
export function normaliseLevels<T extends { level?: number; depth?: string; expectations: number[] }>(rows: T[]): T[] {
  return rows.map((r, i) => {
    const sub = i > 0 && r.level === 3;
    return {
      ...r,
      level: sub ? 3 : 2,
      depth: sub && r.depth && LEVEL_DEPTHS.includes(r.depth) ? r.depth : "standard",
      expectations: sub ? [] : r.expectations,
    };
  });
}

export interface FamilyRow { position: number; heading: string; purpose?: string | null; level?: number | null }

export interface SectionFamily {
  /** The sub-headings under this section, when it is a main heading that has some. */
  children: FamilyRow[];
  /** The main heading above this section, when it is a sub-heading. */
  parent: FamilyRow | null;
  /** The other sub-headings under the same main heading, in order, when this one is a sub-heading. */
  siblings: FamilyRow[];
}

/**
 * Where a section sits in the outline: a main heading (H2) with the sub-headings (H3) under it, or one of those sub-headings.
 * Each row is prepared and written as its own section, so each needs to know its neighbours to avoid saying what they say.
 */
export function sectionFamily(rows: FamilyRow[], position: number): SectionFamily {
  const sorted = [...rows].sort((a, b) => a.position - b.position);
  const at = sorted.findIndex((r) => r.position === position);
  if (at < 0) return { children: [], parent: null, siblings: [] };
  if (sorted[at].level !== 3) {
    const children: FamilyRow[] = [];
    for (let i = at + 1; i < sorted.length && sorted[i].level === 3; i++) children.push(sorted[i]);
    return { children, parent: null, siblings: [] };
  }
  let p = at - 1;
  while (p >= 0 && sorted[p].level === 3) p--;
  if (p < 0) return { children: [], parent: null, siblings: [] };
  const siblings: FamilyRow[] = [];
  for (let i = p + 1; i < sorted.length && sorted[i].level === 3; i++) if (i !== at) siblings.push(sorted[i]);
  return { children: [], parent: sorted[p], siblings };
}

const line = (r: FamilyRow) => `- ${r.heading}${r.purpose ? ` (${r.purpose})` : ""}`;

/** The lines the AI reads about a section's place in the outline. Empty for a main heading with no sub-headings. */
export function familyNote(f: SectionFamily): string {
  if (f.children.length) {
    return `This main heading has sub-headings, each prepared and written as its own section:\n${f.children.map(line).join("\n")}\nThis section covers only what opens the main heading. It must not cover what its sub-headings cover.`;
  }
  if (f.parent) {
    return `This is a sub-heading under the main heading "${f.parent.heading}"${f.parent.purpose ? ` (${f.parent.purpose})` : ""}.${
      f.siblings.length ? `\nThe other sub-headings under it, written separately:\n${f.siblings.map(line).join("\n")}\nDo not repeat what they cover.` : ""}`;
  }
  return "";
}
