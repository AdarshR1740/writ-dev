import { callFunction, errorMessage, StoppedError, supabase } from "./supabase";
import { type Block, type Contract } from "./types";
import { asDepth, type Draft } from "./outlineRows";
import { key } from "./outlineDraft";
import type { OutlineFix, SeoGeoResult } from "../components/SeoGeoPanel";

type Expectations = Contract["expectations"];
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const expectationIds = (nums: number[], expectations: Expectations) =>
  nums.map((n) => expectations[n - 1]?.id).filter((x): x is string => Boolean(x));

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
  sections: { heading: string; purpose: string; expectations: number[]; sub_headings?: { heading: string; purpose: string; depth: string }[] }[];
}

/** The AI's planned sections as editor rows. A section that is a set of items comes with a sub-heading for each, right after it. */
export function draftFromBuilt(built: BuiltOutline, expectations: Expectations, canNest: boolean, keyFor: (heading: string) => string): Draft[] {
  return built.sections.flatMap((s): Draft[] => [
    {
      key: keyFor(s.heading), level: 2, depth: "standard", heading: s.heading, purpose: s.purpose,
      expectation_ids: expectationIds(s.expectations, expectations), structure: [],
    },
    ...(canNest ? s.sub_headings ?? [] : []).map((h): Draft => ({
      key: keyFor(h.heading), level: 3, depth: asDepth(h.depth), heading: h.heading, purpose: h.purpose, expectation_ids: [], structure: [],
    })),
  ]);
}

/** The AI's revised outline from the SEO/GEO fix, as editor rows. */
export function draftFromFix(fix: OutlineFix, expectations: Expectations, keyFor: (heading: string) => string): Draft[] {
  return fix.sections.map((s) => ({
    key: keyFor(s.heading),
    level: s.level === 3 ? 3 : 2,
    depth: asDepth(s.depth),
    heading: s.heading,
    purpose: s.purpose,
    expectation_ids: expectationIds(s.expectations, expectations),
    structure: s.blocks,
  }));
}

/** Gives each planned row the blocks the AI planned for its position (positions count from 1). */
export const withStructure = (planned: Draft[], sections: { position: number; blocks: Block[] }[]): Draft[] =>
  planned.map((s, i) => ({ ...s, structure: sections.find((x) => x.position === i + 1)?.blocks ?? [] }));

/** The note shown when the sections are saved: it counts the sub-headings and the sections that have them. */
export function readyNote(planned: Draft[]): string {
  const subCount = planned.filter((s) => s.level === 3).length;
  if (subCount === 0) return "The outline is ready. Edit it as you like, then confirm it.";
  const withSubs = planned.filter((s, i) => s.level === 2 && planned[i + 1]?.level === 3).length;
  return `The outline is ready, with ${plural(subCount, "sub-heading", "sub-headings")} under ${withSubs} of its sections. Each gets its own research and writing. Edit it as you like, then confirm it.`;
}

export const structureFailedNote = (e: unknown) =>
  `The sections are ready, but planning what goes in each one didn't finish (${errorMessage(e)}). Use Plan section contents to try again.`;

export const structureStoppedNote =
  "Stopped. The sections are saved; planning what goes in each one was not finished. Use Plan section contents to run it again.";

export const seoStoppedNote = (fixed: number) =>
  fixed > 0
    ? "Stopped. The outline is ready, and the AI's small changes from the checks are in. The final check did not finish: use Run SEO & GEO Checks to see where it stands."
    : "Stopped. The outline is ready, but the search and answer-engine checks did not finish. Use Run SEO & GEO Checks to run them.";

export const seoPassedNote = "The outline is ready, and it passed the search and answer-engine checks. Edit it as you like, then run the checks again yourself.";

export const seoFixedNote = (improve: number, v: { closed: number; open: number }) =>
  `The outline is ready. The search and answer-engine checks flagged ${plural(improve, "issue", "issues")}; the AI made small changes, and ${v.closed} ${v.closed === 1 ? "is" : "are"} now fixed${v.open > 0 ? `, ${v.open} still open` : ""}. Edit the outline as you like, then run the checks again yourself.`;

export const seoFailedNote = (fixed: number, e: unknown) =>
  fixed > 0
    ? `The outline is ready, and the AI made small changes for ${plural(fixed, "thing", "things")} the search and answer-engine checks found. The final check didn't finish (${errorMessage(e)}); use Run SEO & GEO Checks to see where it stands.`
    : `The outline is ready, but the search and answer-engine checks didn't finish (${errorMessage(e)}). Use Run SEO & GEO Checks to try again.`;

export interface SuggestedSection { heading: string; purpose: string; expectations: number[]; level?: number; depth?: string }

/**
 * Merges an outline the chat suggested into the editor rows. Only what changed is updated: a section the AI left as it was
 * stays exactly as it is, including the content plan. A changed section keeps its content plan too, unless it is new.
 */
export function mergeSuggested(draft: Draft[], suggested: SuggestedSection[], expectations: Expectations, canNest: boolean, makeKey: () => string = key) {
  const norm = (h: string) => h.trim().toLowerCase();
  const sameSet = (x: string[], y: string[]) => x.length === y.length && x.every((id) => y.includes(id));
  const incoming = suggested.map((s, n) => {
    // The first section is always a main heading; sub-headings only in a free outline.
    const level: 2 | 3 = n > 0 && canNest && s.level === 3 ? 3 : 2;
    return { level, depth: asDepth(s.depth), heading: s.heading, purpose: s.purpose, expectation_ids: level === 3 ? [] : expectationIds(s.expectations, expectations) };
  });
  let changed = 0;
  // Each existing section is matched once, so two sections with the same heading stay two sections.
  const used = new Set<string>();
  const merged: Draft[] = incoming.map((inc) => {
    const old = draft.find((d) => !used.has(d.key) && norm(d.heading) === norm(inc.heading));
    if (old) used.add(old.key);
    if (old && old.purpose.trim() === inc.purpose.trim() && sameSet(old.expectation_ids, inc.expectation_ids) && old.level === inc.level && old.depth === inc.depth) return old;
    changed += 1;
    return { ...inc, key: old?.key ?? makeKey(), structure: old?.structure ?? [] };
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
  canNest: boolean;
  seoGeoCheck: boolean;
  save: (list: Draft[]) => Promise<void>;
  progress: (text: string) => void;
  /** Called with the outline that was replaced, when it had any heading. */
  setUndo: (before: Draft[]) => void;
  clearUndoTitle: () => void;
  openSeo: () => void;
  onChanged: () => void;
  setNote: (note: string) => void;
  /** Lets the writer stop the run. Stopping before the sections are planned changes nothing. */
  signal?: AbortSignal;
}

/**
 * "Create outline": the AI plans the sections from the confirmed scope and research, then what goes inside each one.
 * The result lands in the editor as a draft (saved, not confirmed); the outline it replaces can be put back with Undo.
 */
export async function createOutlineFlow(d: CreateOutlineDeps): Promise<void> {
  const { pieceId, draft: before, expectations } = d;
  d.progress("Planning the sections…");
  const built = await callFunction<BuiltOutline>("ai", { task: "outline_build", piece_id: pieceId }, { signal: d.signal });
  const planned = draftFromBuilt(built, expectations, d.canNest, claimKeys(before));
  await d.save(planned);
  if (before.some((s) => s.heading.trim())) d.setUndo(before);
  d.clearUndoTitle();
  d.progress("Planning what goes in each section…");
  let note = readyNote(planned);
  let structured = true;
  try {
    const st = await callFunction<{ sections: { position: number; blocks: Block[] }[] }>("ai", { task: "outline_structure", piece_id: pieceId }, { signal: d.signal });
    await d.save(withStructure(planned, st.sections));
  } catch (e) {
    // The sections are saved; only the planning inside them is missing.
    structured = false;
    note = e instanceof StoppedError ? structureStoppedNote : structureFailedNote(e);
  }
  // The search and answer-engine checks run here, once, and what they find is fixed. After this the writer edits the
  // outline and runs the checks again themselves, from the button at the top.
  if (structured && d.seoGeoCheck) {
    let fixed = 0;
    try {
      d.progress("Checking the outline for search and answer engines…");
      await callFunction("ai", { task: "seo_geo_check", piece_id: pieceId, scope: "outline" }, { signal: d.signal });
      const { data: row } = await supabase.from("pieces").select("seo_geo_outline").eq("id", pieceId).single();
      const improve = ((row?.seo_geo_outline as SeoGeoResult | null)?.checks ?? []).filter((c) => c.status === "improve").length;
      if (improve > 0) {
        d.progress(`Fixing ${plural(improve, "thing", "things")} the checks found…`);
        const fix = await callFunction<OutlineFix>("ai", { task: "seo_fix", piece_id: pieceId, scope: "outline" }, { signal: d.signal });
        await d.save(draftFromFix(fix, expectations, claimKeys(before)));
        fixed = improve;
        // Only the issues that were flagged are checked again, not the whole outline.
        d.progress("Checking the fixed issues again…");
        const v = await callFunction<{ closed: number; open: number }>("ai", { task: "seo_geo_verify", piece_id: pieceId }, { signal: d.signal });
        note = seoFixedNote(improve, v);
        if (v.open > 0) d.openSeo();
      } else {
        note = seoPassedNote;
      }
    } catch (e) {
      // The fix is in but the check on it didn't finish: show the panel so the writer can see where things stand.
      if (fixed > 0) d.openSeo();
      note = e instanceof StoppedError ? seoStoppedNote(fixed) : seoFailedNote(fixed, e);
    }
  }
  d.onChanged();
  d.setNote(note);
}
