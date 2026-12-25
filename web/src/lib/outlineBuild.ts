import { callFunction } from "./supabase";
import { type Contract } from "./types";
import { type Draft } from "./outlineRows";
import { key } from "./outlineDraft";

type Expectations = Contract["expectations"];
const expectationIds = (nums: number[], expectations: Expectations) =>
  nums.map((n) => expectations[n - 1]?.id).filter((x): x is string => Boolean(x));

const sameSet = (x: string[], y: string[]) => x.length === y.length && x.every((id) => y.includes(id));

/**
 * A section the AI keeps under the same heading stays the same section, so its text and research are kept. Each existing
 * section is matched once, so two headings that are the same stay two sections.
 */
export function claimKeys(draft: Draft[], makeKey: () => string = key) {
  const used = new Set<string>();
  return (heading: string) => {
    const k = draft.find((d) => !used.has(d.key) && d.heading.trim().toLowerCase() === heading.trim().toLowerCase())?.key ?? makeKey();
    used.add(k);
    return k;
  };
}

export interface BuiltOutline {
  sections: { heading: string; purpose: string; expectations: number[]; sub_headings?: { heading: string; purpose: string }[] }[];
}

/** The AI's planned sections as editor rows. A section that is a set of items comes with a sub-heading for each, right after it. */
export function draftFromBuilt(built: BuiltOutline, expectations: Expectations, canNest: boolean, keyFor: (heading: string) => string): Draft[] {
  return built.sections.flatMap((s): Draft[] => [
    {
      key: keyFor(s.heading), level: 2, depth: "standard", heading: s.heading, purpose: s.purpose,
      expectation_ids: expectationIds(s.expectations, expectations), structure: [],
    },
    ...(canNest ? s.sub_headings ?? [] : []).map((h): Draft => ({
      key: keyFor(h.heading), level: 3, depth: "standard", heading: h.heading, purpose: h.purpose, expectation_ids: [], structure: [],
    })),
  ]);
}

/** What "Create outline" returns in a template format: the headings as they are, each with its direction and points. */
export interface FilledTemplate {
  /** `id` is null for a heading from the format's template that is not saved yet. */
  sections: { id: string | null; heading: string; purpose: string; expectations: number[] }[];
}

/**
 * The directions the AI wrote, on the rows they belong to. The headings and their order stay as they are, and a row the AI
 * changed nothing in stays exactly as it was. An empty outline gets the template's headings.
 */
export function draftFromTemplate(filled: FilledTemplate, draft: Draft[], expectations: Expectations, idOf: (key: string) => string = (k) => k, makeKey: () => string = key): Draft[] {
  const added = filled.sections.filter((s) => s.id === null).map((s): Draft => ({
    key: makeKey(), level: 2, depth: "standard", heading: s.heading, purpose: s.purpose, expectation_ids: expectationIds(s.expectations, expectations), structure: [],
  }));
  const kept = draft.map((row) => {
    const s = filled.sections.find((x) => x.id === idOf(row.key));
    if (!s) return row;
    const expectation_ids = row.level === 3 ? [] : expectationIds(s.expectations, expectations);
    if (s.purpose.trim() === row.purpose.trim() && sameSet(expectation_ids, row.expectation_ids)) return row;
    return { ...row, purpose: s.purpose, expectation_ids, structure: [] };
  });
  return [...kept, ...added];
}

export const READY_NOTE = "The outline is ready. Edit it as you like, then confirm it.";

export interface SuggestedSection { heading: string; purpose: string; expectations: number[]; level?: number }

/**
 * Merges an outline the chat suggested into the editor rows. Only what changed is updated: a section the AI left as it was
 * stays exactly as it is, including the content plan. A changed section keeps its content plan too, unless it is new.
 */
export function mergeSuggested(draft: Draft[], suggested: SuggestedSection[], expectations: Expectations, canNest: boolean, makeKey: () => string = key) {
  const norm = (h: string) => h.trim().toLowerCase();
  const incoming = suggested.map((s, n) => {
    // The first section is always a main heading; sub-headings only in a free outline.
    const level: 2 | 3 = n > 0 && canNest && s.level === 3 ? 3 : 2;
    return { level, heading: s.heading, purpose: s.purpose, expectation_ids: level === 3 ? [] : expectationIds(s.expectations, expectations) };
  });
  let changed = 0;
  // Each existing section is matched once, so two sections with the same heading stay two sections.
  const used = new Set<string>();
  const merged: Draft[] = incoming.map((inc) => {
    const old = draft.find((d) => !used.has(d.key) && norm(d.heading) === norm(inc.heading));
    if (old) used.add(old.key);
    if (old && old.purpose.trim() === inc.purpose.trim() && sameSet(old.expectation_ids, inc.expectation_ids) && old.level === inc.level) return old;
    changed += 1;
    return { ...inc, depth: old?.depth ?? "standard", key: old?.key ?? makeKey(), structure: old?.structure ?? [] };
  });
  const dropped = draft.filter((d) => d.heading.trim() && !incoming.some((inc) => norm(inc.heading) === norm(d.heading))).length;
  const note = `Updated ${changed} of ${merged.length} sections${dropped ? ` and removed ${dropped}` : ""}. The others are untouched.`;
  return { merged, changed, dropped, note };
}

/** What "Create outline" needs from the screen. */
export interface CreateOutlineDeps {
  pieceId: string;
  /** The editor rows as they are now. */
  draft: Draft[];
  expectations: Expectations;
  /** The outline is free. In a template format the headings stay, and there are no sub-headings. */
  canNest: boolean;
  /** The saved id of a row. */
  idOf: (key: string) => string;
  save: (list: Draft[]) => Promise<void>;
  /** Called with the outline that was replaced, when it had any heading. */
  setUndo: (before: Draft[]) => void;
  setNote: (note: string) => void;
  /** Lets the writer stop the run. A stop or a failure changes nothing. */
  signal?: AbortSignal;
}

/**
 * "Create outline": the AI plans the sections from the confirmed scope and research, and nothing else runs after it. The
 * result lands in the editor as a draft (saved, not confirmed). The outline it replaces can be put back with Undo.
 */
export async function createOutlineFlow(d: CreateOutlineDeps): Promise<void> {
  const { pieceId, draft: before, expectations } = d;
  const built = await callFunction<BuiltOutline | FilledTemplate>("ai", { task: "outline_build", piece_id: pieceId }, { signal: d.signal });
  await d.save(d.canNest
    ? draftFromBuilt(built as BuiltOutline, expectations, true, claimKeys(before))
    : draftFromTemplate(built as FilledTemplate, before, expectations, d.idOf));
  if (before.some((s) => s.heading.trim())) d.setUndo(before);
  d.setNote(READY_NOTE);
}
