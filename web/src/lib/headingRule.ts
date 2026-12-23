import { type OutlineMode } from "./stepViews";

/**
 * Which heading a section's own title is, and which headings its text may use below it. A one-section format (its outline is
 * off) has no section title: its title is the piece's, the H1. The format decides, not the number of sections, so a long
 * piece that has one section for now keeps the rules of a long piece.
 * The AI follows the same rule: see DRAFT_ONE_SECTION_NOTE in supabase/functions/ai/writing/section.ts.
 */
export type HeadingLevel = 2 | 3 | 4 | 5;

export function headingRule(outlineMode: OutlineMode, level: number | null | undefined): { title: "H1" | "H2" | "H3"; inside: HeadingLevel[] } {
  if (outlineMode === "off") return { title: "H1", inside: [2, 3, 4, 5] };
  // A post planned in beats has no headings at all.
  if (outlineMode === "beats") return { title: "H1", inside: [] };
  if (level === 3) return { title: "H3", inside: [4, 5] };
  return { title: "H2", inside: [3, 4, 5] };
}
