import type { SupabaseClient } from "@supabase/supabase-js";
import { WritError, must, type PieceRow } from "./core.js";
import { findPiece } from "./read.js";
import { getSetup, pickCompany, pickFormat, workflowOf } from "./setup.js";

/** A short format (recipe contract mode "lite") allows two points in the scope; every other format allows seven. */
const maxScopePoints = (piece: Pick<PieceRow, "recipe">) => (piece.recipe?.contract?.mode === "lite" ? 2 : 7);

export async function startPiece(db: SupabaseClient, a: {
  title: string; topic: string; keyword?: string; goal?: string; audience?: string;
  format?: string; company?: string; timing?: "just_in_time" | "up_front";
  customer?: string; approval_contact?: string; offer?: string; cta?: string;
}) {
  const title = a.title.trim();
  if (!title || title.length > 200) throw new WritError("The title must be 1 to 200 characters.");
  if (!a.topic.trim()) throw new WritError("Add the topic: what the piece is about.");
  const co = pickCompany(await getSetup(db), a.company);
  // Extra brief fields some formats ask for (a case study's customer, a promotion's offer); only the ones given are sent.
  const extra: Record<string, string> = {};
  for (const k of ["customer", "approval_contact", "offer", "cta"] as const) {
    const v = a[k]?.trim();
    if (v) extra[k] = v.slice(0, 500);
  }
  let formatId: string | null = null;
  if (a.format !== undefined) {
    formatId = pickFormat(co, a.format).id;
  }
  const r = await db.rpc("create_piece", {
    target_company: co.company_id, piece_title: title, piece_topic: a.topic.trim(), keyword: a.keyword?.trim() ?? "",
    format: formatId, piece_goal: a.goal?.trim() ?? "", audience: a.audience?.trim() ?? "", timing: a.timing ?? "", extra,
  });
  if (r.error) throw new WritError(`Could not create the piece: ${r.error.message}`);
  const piece = await findPiece(db, String(r.data));
  return {
    code: piece.code, title: piece.title, stage: piece.stage, company: co.company,
    scope_step_open: piece.stage === "contract",
    max_scope_points: maxScopePoints(piece),
    workflow: workflowOf(piece.recipe),
    house_file_ready: co.house_file_ready,
  };
}

/** Saves the scope draft: one reader question and the points the piece should include. Allowed only while the scope is open. */
export async function saveScope(db: SupabaseClient, ref: string, coreQuestion: string, points: string[]) {
  const piece = await findPiece(db, ref);
  if (piece.stage !== "contract") throw new WritError(`The scope is not open (this piece is at ${piece.stage}). To change it, go back with writ_reopen_step, on the writer's yes.`);
  const question = coreQuestion.trim();
  if (!question || question.length > 500) throw new WritError("The core question must be 1 to 500 characters.");
  const clean = points.map((p) => p.trim()).filter(Boolean);
  const max = maxScopePoints(piece);
  if (clean.length < 1 || clean.length > max) throw new WritError(`Give 1 to ${max} points for this format.`);
  if (clean.some((p) => p.length > 300)) throw new WritError("Each point must be 300 characters or fewer.");
  // A point with the same words keeps its id: the sections of an outline that is there already are linked to it.
  const before = await db.from("piece_contracts").select("expectations").eq("piece_id", piece.id).maybeSingle();
  if (before.error) throw new WritError(`Could not read the scope: ${before.error.message}`);
  const old = [...((before.data as { expectations?: { id: string; text: string }[] } | null)?.expectations ?? [])];
  const wordsOf = (t: string) => t.trim().replace(/\s+/g, " ").toLowerCase();
  const used = new Set<string>(old.map((e) => e.id));
  const expectations = clean.map((text) => {
    const same = old.findIndex((e) => wordsOf(e.text) === wordsOf(text));
    if (same >= 0) return { id: old.splice(same, 1)[0].id, text };
    let id = Math.random().toString(36).slice(2, 9);
    while (used.has(id)) id = Math.random().toString(36).slice(2, 9);
    used.add(id);
    return { id, text };
  });
  const r = await db.from("piece_contracts").update({ core_question: question, expectations }).eq("piece_id", piece.id).select("piece_id");
  must(r, "Could not save the scope");
  if (!r.data?.length) throw new WritError("Could not save the scope: no access to this piece.");
  // What is left in `old` is gone from the scope.
  const gone = new Set(old.map((e) => e.id));
  const sections = gone.size ? await db.from("piece_sections").select("heading, expectation_ids").eq("piece_id", piece.id) : null;
  const lost = ((sections?.data ?? []) as { heading: string; expectation_ids: string[] | null }[]).filter((s) => s.expectation_ids?.some((id) => gone.has(id))).map((s) => s.heading);
  return { saved: true, code: piece.code, core_question: question, points: clean, confirmed: false,
    ...(lost.length ? { sections_that_lost_a_point: lost } : {}), note: "Saved as a draft. It is not confirmed until the writer approves it." };
}

/** Confirms the scope through Writ's own function, which checks it and moves the piece on to research. */
export async function confirmScope(db: SupabaseClient, ref: string) {
  const piece = await findPiece(db, ref);
  if (piece.stage !== "contract") throw new WritError(`The scope is not open (this piece is at ${piece.stage}), so there is nothing to confirm.`);
  const r = await db.rpc("confirm_contract", { target_piece: piece.id });
  if (r.error) throw new WritError(`Could not confirm the scope: ${r.error.message}`);
  const after = await findPiece(db, piece.id);
  return { confirmed: true, code: after.code, stage: after.stage };
}
