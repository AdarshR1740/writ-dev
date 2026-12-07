import type { SupabaseClient } from "@supabase/supabase-js";
import { WritError, must, type PieceRow } from "./core.js";
import { findPiece } from "./read.js";
import { getSetup, pickCompany, workflowOf } from "./setup.js";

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
    const f = a.format.trim().toLowerCase();
    if (!f) throw new WritError("The format is blank. Name one, or leave it out to use the default workflow.");
    const hits = co.formats.filter((x) => x.id === f || x.name.toLowerCase() === f);
    if (!hits.length) throw new WritError(`That format does not exist for ${co.company}. Formats: ${co.formats.map((x) => x.name).join(", ") || "none"}.`);
    if (hits.length > 1) throw new WritError(`More than one format is called "${a.format.trim()}" for ${co.company}. Use the id from writ_list_formats.`);
    formatId = hits[0].id;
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
  if (piece.stage !== "contract") throw new WritError(`The scope is not open (this piece is at ${piece.stage}). Reopen it in Writ to change it.`);
  const question = coreQuestion.trim();
  if (!question || question.length > 500) throw new WritError("The core question must be 1 to 500 characters.");
  const clean = points.map((p) => p.trim()).filter(Boolean);
  const max = maxScopePoints(piece);
  if (clean.length < 1 || clean.length > max) throw new WritError(`Give 1 to ${max} points for this format.`);
  if (clean.some((p) => p.length > 300)) throw new WritError("Each point must be 300 characters or fewer.");
  const used = new Set<string>();
  const expectations = clean.map((text) => {
    let id = Math.random().toString(36).slice(2, 9);
    while (used.has(id)) id = Math.random().toString(36).slice(2, 9);
    used.add(id);
    return { id, text };
  });
  const r = await db.from("piece_contracts").update({ core_question: question, expectations }).eq("piece_id", piece.id).select("piece_id");
  must(r, "Could not save the scope");
  if (!r.data?.length) throw new WritError("Could not save the scope: no access to this piece.");
  return { saved: true, code: piece.code, core_question: question, points: clean, confirmed: false, note: "Saved as a draft. It is not confirmed until the writer approves it." };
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
