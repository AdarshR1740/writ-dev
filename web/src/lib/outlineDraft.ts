import { supabase } from "./supabase";
import { type Block } from "./types";
import { blankMainWithSubs, type Draft } from "./outlineRows";

export const key = () => Math.random().toString(36).slice(2, 9);

const cleanBlocks = (b: Block[]) => b.filter((x) => x.note.trim()).map((x) => ({ type: x.type, note: x.note.trim() }));
/**
 * What gets saved: the sections that have a heading, in order, with their blocks tidied. `idOf` gives the saved id of a row that
 * was added on this page, so a second save updates that section and does not replace it.
 */
export const savable = (list: Draft[], idOf: (key: string) => string = (k) => k) => list.filter((s) => s.heading.trim()).map((s) => ({
  id: idOf(s.key), level: s.level, depth: s.depth, heading: s.heading.trim(), purpose: s.purpose.trim(), expectation_ids: s.expectation_ids, structure: cleanBlocks(s.structure),
}));
/**
 * Why this list must not be saved now, or null. Saving leaves out a row with no heading, and the database then deletes that
 * section with its text and research. So a saved section whose heading is empty stops the save.
 */
export function saveProblem(list: Draft[], isSaved: (key: string) => boolean): string | null {
  if (blankMainWithSubs(list)) return "Give the main heading above the sub-headings a name first, or remove it.";
  if (list.some((s) => !s.heading.trim() && isSaved(s.key))) return "Give every section a heading first, or remove it.";
  return null;
}
/** The same, as one comparable string: equal means there is nothing new to save. */
export const outlineSig = (list: { heading: string; purpose: string; expectation_ids: string[]; structure?: Block[] | null; level?: number; depth?: string }[]) =>
  JSON.stringify(list.filter((s) => s.heading.trim()).map((s) => [s.heading.trim(), s.purpose.trim(), s.expectation_ids, cleanBlocks(s.structure ?? []), s.level ?? 2, s.depth ?? "standard"]));

/** The saved outline as one comparable string, or null when it can't be read. */
export async function savedOutlineSig(pieceId: string): Promise<string | null> {
  const { data, error } = await supabase.from("piece_sections").select("heading, purpose, expectation_ids, structure, level, depth").eq("piece_id", pieceId).order("position");
  return error || !data ? null : outlineSig(data as Parameters<typeof outlineSig>[0]);
}
