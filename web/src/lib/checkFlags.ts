import { type Recipe } from "./recipes";
import { type CheckResult, type FactFlag, type ProseFlag, type Section } from "./types";

export type CheckName = "grammar" | "fact" | "prose" | "contract";
/** In the order they are shown and run. */
export const CHECKS: CheckName[] = ["grammar", "fact", "prose", "contract"];
export const CHECK_NAMES: Record<CheckName, string> = { grammar: "Grammar", fact: "Facts", prose: "Reads well", contract: "Scope" };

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

/** The suggestions whose words are still in the text. */
export const openFixes = (fixes: GrammarFix[] | null | undefined, text: string): GrammarFix[] => (fixes ?? []).filter((f) => text.includes(f.original));

/** The scope results for the points that the section still covers. */
export const scopeResults = (section: Section): CheckResult[] =>
  (section.contract_check?.results ?? []).filter((r) => section.expectation_ids.includes(r.expectation_id));

/** The checks a format has on. */
export const checksOn = (recipe: Recipe): CheckName[] => CHECKS.filter((c) => recipe.checks[c] && (c !== "contract" || recipe.contract.mode !== "off"));

/** What the screen adds to the saved results of the open section. */
interface OpenNow {
  /** The grammar suggestions of this visit, or null when there are none here. */
  fixes?: GrammarFix[] | null;
  ignored?: string[];
}

function openCount(name: CheckName, section: Section, text: string, { fixes, ignored }: OpenNow): number {
  if (name === "grammar") return openFixes(fixes, text).length;
  if (name === "fact") return openFactFlags(section).length;
  if (name === "prose") return openProseFlags(section, text, ignored).length;
  return scopeResults(section).filter((r) => r.status !== "met").length;
}

/** How many flags of a section are still to look at. Grammar suggestions are not stored, so only the open section has them. */
export const toLookAt = (section: Section, text: string, recipe: Recipe, now: OpenNow = {}): number =>
  checksOn(recipe).reduce((n, name) => n + openCount(name, section, text, now), 0);

/** One check of a section, against the text as it is on screen. */
export interface CheckNow {
  name: CheckName;
  /** "current" only while the text, and the points it covers, are exactly what the check ran on. */
  state: "never" | "current" | "stale";
  open: number;
  /** Grammar suggestions that were found earlier and are gone, because they are not stored. */
  lost: number;
  /** The scope check of a section that covers no points. */
  noPoints: boolean;
}

export function checksNow(section: Section, text: string, recipe: Recipe, now: OpenNow): CheckNow[] {
  return checksOn(recipe).map((name) => {
    const result = section[`${name}_check`];
    // The outline can give a section another point without a change to its text.
    const unchanged = result?.rev === section.content_rev && text === section.content
      && (name !== "contract" || scopeResults(section).length === section.expectation_ids.length);
    return {
      name,
      state: !result ? "never" : unchanged ? "current" : "stale",
      open: openCount(name, section, text, now),
      lost: name === "grammar" && !now.fixes ? section.grammar_check?.found ?? 0 : 0,
      noPoints: name === "contract" && section.expectation_ids.length === 0,
    };
  });
}

/** Whether "Run all" should run it. */
export const needsRun = (c: CheckNow, failed: boolean) => !c.noPoints && (c.state !== "current" || failed || c.lost > 0);

/** The words on a check's label. */
export function checkLabel(c: CheckNow, running: boolean, failed: boolean): string {
  const name = CHECK_NAMES[c.name];
  if (running) return `${name} · running…`;
  if (failed) return `${name} · failed`;
  if (c.noPoints) return `${name} · no points`;
  if (c.state === "never") return `${name} · not run`;
  if (c.lost > 0) return `${name} · run again`;
  const found = c.open > 0 ? `! ${name} · ${c.open}` : name;
  if (c.state === "stale") return `${found} · out of date`;
  return c.open > 0 ? found : `✓ ${name}`;
}
