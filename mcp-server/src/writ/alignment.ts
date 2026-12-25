import type { SupabaseClient } from "@supabase/supabase-js";
import { ALIGNMENT_RULES } from "../prompts.js";
import { isOneSection, type OutlineMode } from "../step-views.js";
import { WritError, must, type PieceRow } from "./core.js";
import { getCheckInput } from "./checks.js";
import { findPiece, sectionRows } from "./read.js";

// ---------------------------------------------------------------------------------------------------------------------
// The outline's alignment check: does the outline still fit the idea, and does it answer the core question? The app runs it on
// the server (supabase/functions/ai/writing/alignment.ts); here Claude runs it, and the result is saved in the same field
// (pieces.outline_alignment) in the same shape, so the app shows it. It only advises: it never changes the outline.
// ---------------------------------------------------------------------------------------------------------------------

/** outline_basis(): one fingerprint of the outline, one of the scope and the brief. */
export interface Basis { outline: string; scope: string }
type Point = { id: string; text: string };
export type CoreStatus = "answered" | "partly" | "not_answered";
export type Verdict = "matches" | "mostly" | "pulls_away";
export const MAX_PROBLEMS = 6;

export const CHANGED = "The outline, scope or brief changed after you read it. Read it again with writ_get_check_input, then check again.";
const MIGRATION_HINT = "The alignment check needs one database change in Writ that is not applied yet (migration 20261225000000_outline_alignment.sql). Ask whoever runs Writ's database to apply it.";

/** What the check reads. The fingerprints come first, so a change made while the rest is read shows as "changed". */
async function readForCheck(db: SupabaseClient, ref: string) {
  const piece = await findPiece(db, ref);
  const mode = (piece.recipe?.outline?.mode ?? "free") as OutlineMode;
  if (isOneSection(mode)) throw new WritError("This format has no sections, so there is no outline to check.");
  if (piece.outline_confirmed_at) throw new WritError("The outline is confirmed. Reopen it first with writ_reopen_step, on the writer's yes, to check it again.");
  const b = await db.rpc("outline_basis", { target_piece: piece.id });
  if (b.error) {
    if (b.error.code === "PGRST202" || /could not find the function/i.test(b.error.message)) throw new WritError(MIGRATION_HINT);
    throw new WritError(`Could not read the outline: ${b.error.message}`);
  }
  const c = await db.from("piece_contracts").select("core_question, expectations").eq("piece_id", piece.id).maybeSingle();
  if (c.error) throw new WritError(`Could not read the scope: ${c.error.message}`);
  const scope = c.data as { core_question?: string | null; expectations?: Point[] | null } | null;
  const rows = must(await sectionRows(db, piece.id, "id, position, heading, purpose, expectation_ids") as { data: unknown; error: { message: string } | null }, "Could not read the outline") as unknown as
    { id: string; heading: string; purpose: string | null; expectation_ids: string[] | null; level?: number }[];
  const mains = rows.filter((r) => r.level !== 3);
  if (!mains.length) throw new WritError("Save an outline first.");
  const question = (scope?.core_question ?? "").trim();
  const points = scope?.expectations ?? [];
  const goal = (piece.goal ?? "").trim();
  return {
    piece, basis: b.data as Basis, rows, mains, question, points, goal,
    skipped: [...(goal ? [] : ["goal"]), ...(question ? [] : ["core_question"]), ...(points.length ? [] : ["points"])] as ("goal" | "core_question" | "points")[],
  };
}

const given = (fields: Partial<Record<string, string | null | undefined>>) =>
  Object.fromEntries(Object.entries(fields).flatMap(([k, v]) => (v?.trim() ? [[k, v.trim()]] : [])));

/** What Claude needs for the check: only what the piece has, with the main sections and the scope points numbered. */
export async function getAlignmentInput(db: SupabaseClient, ref: string) {
  const { piece, basis, rows, question, points, goal, skipped } = await readForCheck(db, ref);
  const p = piece as PieceRow;
  type Out = { n: number; heading: string; direction?: string; covers?: number[]; sub_headings?: { heading: string; direction?: string }[] };
  const outline: Out[] = [];
  for (const r of rows) {
    const text = { heading: r.heading, ...given({ direction: r.purpose }) };
    const last = outline.at(-1);
    if (r.level === 3 && last) { (last.sub_headings ??= []).push(text); continue; }
    const covers = points.flatMap((e, i) => (r.expectation_ids?.includes(e.id) ? [i + 1] : []));
    outline.push({ n: outline.length + 1, ...text, ...(covers.length ? { covers } : {}) });
  }
  return {
    code: piece.code, scope: "outline" as const, basis,
    idea: given({ title: p.title, topic: p.topic, primary_keyword: p.primary_keyword, goal, audience: p.audience_notes }),
    ...(question ? { core_question: question } : {}),
    ...(points.length ? { scope_points: points.map((e, i) => ({ n: i + 1, text: e.text })) } : {}),
    outline, not_given: skipped, how_to_check: ALIGNMENT_RULES,
  };
}

/**
 * Saves the result. It is refused when anything the check read has changed since. As in the app, the verdict is made to agree with
 * the list: nothing to look at is always "matches", and anything to look at never is.
 */
export async function saveAlignmentCheck(db: SupabaseClient, ref: string, a: {
  basis: Basis; verdict: Verdict; core_question?: { status: CoreStatus; text: string }; problems: { section: number; title: string; text: string }[];
}) {
  const { piece, basis, mains, question, skipped } = await readForCheck(db, ref);
  if (basis.outline !== a.basis.outline || basis.scope !== a.basis.scope) throw new WritError(CHANGED);
  const core = question ? { status: a.core_question?.status, text: a.core_question?.text.trim() ?? "" } : null;
  if (core && !(core.status && core.text)) throw new WritError("Say in core_question whether the outline answers the core question, with one sentence that explains it.");
  const problems = a.problems
    .map((p) => ({ section_id: mains[p.section - 1]?.id, title: p.title.trim(), text: p.text.trim() }))
    .filter((p) => p.section_id && p.title && p.text)
    .slice(0, MAX_PROBLEMS);
  const open = problems.length > 0 || (core !== null && core.status !== "answered");
  const verdict: Verdict = !open ? "matches" : a.verdict === "pulls_away" ? "pulls_away" : "mostly";
  const outline_alignment = { checked_at: new Date().toISOString(), verdict, core_question: core, problems, skipped, basis };
  // The last condition stops a save that ran while the writer confirmed the outline.
  const up = await db.from("pieces").update({ outline_alignment }).eq("id", piece.id).is("outline_confirmed_at", null).select("id");
  must(up, "Could not save the check");
  if (!up.data?.length) throw new WritError("Could not save the check: the outline was confirmed, or you have no access to this piece.");
  const dropped = a.problems.length - problems.length;
  return {
    saved: true, code: piece.code, verdict, problems: problems.length,
    ...(dropped ? { dropped, note: "Some problems were left out: each needs a title, a sentence, and the number of a main section in the outline." } : {}),
  };
}

/** One entry point for everything Claude reads before running a check. */
export async function getReviewInput(db: SupabaseClient, ref: string, scope: "outline" | "section" | "piece", sectionId?: string) {
  if (scope === "outline") return getAlignmentInput(db, ref);
  if (scope === "section") {
    if (!sectionId) throw new WritError("Give the section_id for a section check.");
    return getCheckInput(db, ref, sectionId);
  }
  return getCheckInput(db, ref);
}
