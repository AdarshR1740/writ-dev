import { type Recipe } from "./recipes";
import { type FactFlag, type ProseFlag, type Section } from "./types";

export interface GrammarFix {
  original: string;
  replacement: string;
  reason: string;
}

/** Names one flag of one run, so ignoring it does not hide the same passage when a later run flags it again. */
export const proseKey = (section: Section, f: ProseFlag) => `${section.prose_check?.checked_at ?? ""}|${f.original}`;

/**
 * The "Reads well" flags still to look at: the passage is still in the text (once), its replacement is not there already
 * (a replacement often keeps the passage and adds the reason), and the writer has not dealt with it.
 */
export const openProseFlags = (section: Section, text: string, ignored: string[] = []): ProseFlag[] =>
  (section.prose_check?.flags ?? []).filter((f) => text.includes(f.original) && text.indexOf(f.original) === text.lastIndexOf(f.original) && !(f.replacement && text.includes(f.replacement)) && !ignored.includes(proseKey(section, f)));

export const openFactFlags = (section: Section): FactFlag[] => section.fact_check?.flags ?? [];

/** The checks a format has on. */
export const checksOn = (recipe: Recipe) => ({ ...recipe.checks, contract: recipe.checks.contract && recipe.contract.mode !== "off" });

/** How many flags of a section are still to look at. Grammar suggestions are not stored, so only the open section has them. */
export function toLookAt(section: Section, text: string, recipe: Recipe, open: { fixes?: GrammarFix[] | null; ignored?: string[] } = {}): number {
  const on = checksOn(recipe);
  return (on.grammar ? open.fixes?.length ?? 0 : 0)
    + (on.fact ? openFactFlags(section).length : 0)
    + (on.prose ? openProseFlags(section, text, open.ignored).length : 0)
    + (on.contract ? section.contract_check?.results.filter((r) => r.status !== "met").length ?? 0 : 0);
}
