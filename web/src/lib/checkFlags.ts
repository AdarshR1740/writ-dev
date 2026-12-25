import { type FlagMark } from "./flagMarks";
import { timesIn } from "./passages";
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
  /** Set by "Accept": the text just before and just after it. Undo and Redo bring those back, and turn `on` off and on. */
  accepted?: { before: string; after: string; on: boolean };
}

/** "Ignore" or "Show again" on one flag, or on all of them (`index` null), of one run of a check. */
export interface IgnoreChange {
  check: "fact_check" | "prose_check";
  /** The `checked_at` of that run. Another run has other flags. */
  ranAt: string;
  index: number | null;
  ignored: boolean;
}

/** The result of a check with that change, and nothing else changed. */
export function markIgnored<T extends { flags: { ignored?: boolean }[] }>(result: T, { index, ignored }: IgnoreChange): T {
  return { ...result, flags: result.flags.map((f, i) => {
    if (index !== null && index !== i) return f;
    const flag = { ...f };
    delete flag.ignored;
    return ignored ? { ...flag, ignored } : flag;
  }) };
}

/** The section with changes that are not in the database yet, or not loaded. A change to an earlier run does nothing. */
export const withIgnores = (section: Section, changes: IgnoreChange[]): Section =>
  changes.reduce((s, c) => {
    const result = s[c.check];
    return result?.checked_at === c.ranAt ? { ...s, [c.check]: markIgnored<{ flags: { ignored?: boolean }[] }>(result, c) } : s;
  }, section);

/** A flag with its place in the result of its check, which names it. */
type Placed<F> = F & { index: number };
const notIgnored = <F extends { ignored?: boolean }>(flags: F[] | undefined): Placed<F>[] =>
  (flags ?? []).map((f, index) => ({ ...f, index })).filter((f) => !f.ignored);

/** The fact flags that are not ignored. One whose sentence has changed stays: the claim may be wrong still. */
export const openFactFlags = (section: Section): Placed<FactFlag>[] => notIgnored(section.fact_check?.flags);

/**
 * The "Reads well" flags still to look at: not ignored, and the passage is still in the text, once. A replacement often keeps the
 * passage and adds the reason: once it is in the text, that flag is settled too.
 */
export const openProseFlags = (section: Section, text: string): Placed<ProseFlag>[] =>
  notIgnored(section.prose_check?.flags).filter((f) => timesIn(text, f.original) === 1 && !(timesIn(f.replacement, f.original) > 0 && timesIn(text, f.replacement) > 0));

/** The suggestions that are not accepted, and whose words are still in the text. */
export const openFixes = (fixes: GrammarFix[] | null | undefined, text: string): GrammarFix[] =>
  (fixes ?? []).filter((f) => !f.accepted?.on && timesIn(text, f.original) > 0);

/** The suggestions after an Undo or Redo of an "Accept". The same list when nothing changes. */
export function followUndo(fixes: GrammarFix[] | null, text: string): GrammarFix[] | null {
  // The editor can add an empty last line that Undo leaves.
  const now = text.trimEnd();
  const turned = (f: GrammarFix) => f.accepted && (f.accepted.on ? f.accepted.before : f.accepted.after).trimEnd() === now;
  return fixes?.some(turned) ? fixes.map((f) => (turned(f) ? { ...f, accepted: { ...f.accepted!, on: !f.accepted!.on } } : f)) : fixes;
}

/** The scope results for the points that the section still covers. */
export const scopeResults = (section: Section): CheckResult[] =>
  (section.contract_check?.results ?? []).filter((r) => section.expectation_ids.includes(r.expectation_id));

/** The checks a format has on. */
export const checksOn = (recipe: Recipe): CheckName[] => CHECKS.filter((c) => recipe.checks[c] && (c !== "contract" || recipe.contract.mode !== "off"));

function openCount(name: CheckName, section: Section, text: string, fixes?: GrammarFix[] | null): number {
  if (name === "grammar") return openFixes(fixes, text).length;
  if (name === "fact") return openFactFlags(section).length;
  if (name === "prose") return openProseFlags(section, text).length;
  return scopeResults(section).filter((r) => r.status !== "met").length;
}

/** How many flags of a section are still to look at. Grammar suggestions are not stored, so only the open section has them. */
export const toLookAt = (section: Section, text: string, recipe: Recipe, fixes?: GrammarFix[] | null): number =>
  checksOn(recipe).reduce((n, name) => n + openCount(name, section, text, fixes), 0);

/** Names a flag, for its mark in the text and its "Show in text". */
export const fixId = (f: GrammarFix) => `grammar ${f.original} ${f.replacement}`;
export const flagId = (kind: "fact" | "prose", index: number) => `${kind} ${index}`;

/** The passages to mark in the text: every open flag that quotes one. */
export function marksFor(section: Section, text: string, recipe: Recipe, fixes: GrammarFix[] | null): FlagMark[] {
  const on = checksOn(recipe);
  const mark = (kind: FlagMark["kind"], id: string, passage: string, issue: string): FlagMark => ({ id, kind, passage, tip: `${CHECK_NAMES[kind]}: ${issue}` });
  return [
    ...(on.includes("grammar") ? openFixes(fixes, text).map((f) => mark("grammar", fixId(f), f.original, f.reason)) : []),
    ...(on.includes("fact") ? openFactFlags(section).map((f) => mark("fact", flagId("fact", f.index), f.sentence, f.issue)) : []),
    ...(on.includes("prose") ? openProseFlags(section, text).map((f) => mark("prose", flagId("prose", f.index), f.original, f.issue)) : []),
  ];
}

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

/** `fixes` are the grammar suggestions of this visit, or null when there are none here. */
export function checksNow(section: Section, text: string, recipe: Recipe, fixes: GrammarFix[] | null): CheckNow[] {
  return checksOn(recipe).map((name) => {
    const result = section[`${name}_check`];
    // The outline can give a section another point without a change to its text.
    const unchanged = result?.rev === section.content_rev && text === section.content
      && (name !== "contract" || scopeResults(section).length === section.expectation_ids.length);
    return {
      name,
      state: !result ? "never" : unchanged ? "current" : "stale",
      open: openCount(name, section, text, fixes),
      lost: name === "grammar" && !fixes ? section.grammar_check?.found ?? 0 : 0,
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
