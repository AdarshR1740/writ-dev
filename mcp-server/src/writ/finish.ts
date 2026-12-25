import type { SupabaseClient } from "@supabase/supabase-js";
import { CLIENT_ID } from "../client-id.js";
import { UUID, WritError, must, type SectionRow } from "./core.js";
import { flagOn } from "./checks.js";
import { findPiece, sectionRows } from "./read.js";
import { madeFromEarlier } from "./finished.js";
import { lockedSection } from "./locks.js";
import { type Recipe } from "./setup.js";

// ---------------------------------------------------------------------------------------------------------------------
// Finishing a piece (docs/specs/mcp-finish-piece.md): sections marked as written, the customer's approval, and sign-off.
// The database keeps the rules; what is here explains them before a call is refused.
// ---------------------------------------------------------------------------------------------------------------------

/** Marks sections as written, or opens them again. One that cannot be changed is reported, and does not stop the others. */
export async function markSections(db: SupabaseClient, ref: string, sectionIds: string[], status: "written" | "writing", clientId: string = CLIENT_ID) {
  const ids = [...new Set(sectionIds.map((x) => x.trim()))];
  if (!ids.length || !ids.every((id) => UUID.test(id))) throw new WritError("section_ids must be ids shown by writ_get_piece.");
  const piece = await findPiece(db, ref);
  if (piece.stage === "done") throw new WritError("This piece is signed off, so its sections cannot change. Start a new version with writ_revise_piece.");
  if (piece.stage !== "writing") throw new WritError(`The outline must be confirmed first (this piece is at ${piece.stage}).`);
  const all = must(await sectionRows(db, piece.id, "id, heading, status") as { data: unknown; error: { message: string } | null }, "Could not read the sections") as unknown as Pick<SectionRow, "id" | "heading" | "status">[];
  const marked: string[] = [];
  const done = new Set<string>();
  const did = (s: { id: string; heading: string }) => { done.add(s.id); marked.push(s.heading); };
  const not_marked: { section: string; why: string }[] = [];
  for (const id of ids) {
    const s = all.find((x) => x.id === id);
    if (!s) { not_marked.push({ section: id, why: "That section is not in this piece." }); continue; }
    if (s.status === status) { did(s); continue; }
    if (status === "writing" && s.status !== "written") { not_marked.push({ section: s.heading, why: "It is not marked as written." }); continue; }
    try {
      await lockedSection(db, id, async () => {
        if (status === "written") {
          const r = await db.rpc("complete_section", { target_section: id });
          if (r.error) throw new WritError(r.error.message === "confirm the brief first" ? "It is not prepared yet: save its talking points first." : r.error.message);
          return;
        }
        const r = await db.from("piece_sections").update({ status }).eq("id", id).eq("status", "written").select("id");
        if (!must(r, "Could not open the section again").length) throw new WritError("It changed in the meantime. Read it again.");
      }, clientId);
      did(s);
    } catch (e) {
      not_marked.push({ section: s.heading, why: e instanceof Error ? e.message : "Writ could not say why." });
    }
  }
  if (!marked.length) throw new WritError(`Nothing was changed. ${not_marked.map((n) => `${n.section}: ${n.why}`).join(" ")}`);
  return {
    status, marked, ...(not_marked.length ? { not_marked } : {}),
    still_to_write: all.filter((s) => (done.has(s.id) ? status : s.status) !== "written").map((s) => s.heading),
  };
}

type FinalCheck = { checked_at?: string; basis?: string; results?: { text: string; status: string; gap?: string }[] } | null;

/**
 * Everything a writer needs before they sign off: the whole text, what blocks it, what is worth a look, and how the piece was made.
 * `basis` stands for exactly this text. Sign-off takes it back, so what is signed is what was shown.
 */
export async function getSignOff(db: SupabaseClient, ref: string, clientId: string = CLIENT_ID) {
  const piece = await findPiece(db, ref);
  // First, so that a change while the rest is read makes the basis old and not the text.
  const basis = await db.rpc("piece_text_basis", { target_piece: piece.id });
  if (basis.error) throw new WritError(`Could not read the piece for sign-off: ${basis.error.message}`);
  const [more, company, editor, items, rows, held, scope] = await Promise.all([
    db.from("pieces").select("final_check, seo_geo_final, customer_approval, signed_off_at, final_text").eq("id", piece.id).maybeSingle(),
    db.from("companies").select("editorial_record").eq("id", piece.company_id).maybeSingle(),
    db.rpc("is_editor", { target: piece.company_id }),
    db.from("research_items").select("status, statement").eq("piece_id", piece.id),
    sectionRows(db, piece.id, "id, heading, status, content, ai_draft, updated_at"),
    db.from("edit_locks").select("scope, holder_client, holder_label").eq("piece_id", piece.id).gt("expires_at", new Date().toISOString()),
    db.from("piece_contracts").select("confirmed_at").eq("piece_id", piece.id).maybeSingle(),
  ]);
  const p = must(more, "Could not read the piece") as { final_check: FinalCheck; seo_geo_final: { checks?: { status: string }[] } | null; customer_approval: { approver?: string } | null; signed_off_at: string | null; final_text: string | null };
  const c = must(company, "Could not read the company") as { editorial_record: boolean };
  const isEditor = must(editor, "Could not read your role") as boolean;
  const research = must(items, "Could not read the research") as unknown as { status: string; statement: string }[];
  const sections = must(rows as { data: unknown; error: { message: string } | null }, "Could not read the sections") as unknown as (Pick<SectionRow, "id" | "level" | "heading" | "status" | "content" | "ai_draft"> & { updated_at: string })[];
  const locks = must(held, "Could not read who is editing") as { holder_client: string; holder_label: string }[];

  const recipe = (piece.recipe ?? {}) as Recipe;
  const named = c.editorial_record || flagOn(recipe, "signoff.required");
  const needsEditor = c.editorial_record || (flagOn(recipe, "signoff.required") && flagOn(recipe, "signoff.editor_required"));
  const signed = piece.stage === "done";
  const blockers: string[] = [];
  if (!signed) {
    if (piece.stage !== "writing") blockers.push(`The piece is at ${piece.stage}. It must be written first.`);
    const open = sections.filter((s) => s.status !== "written").map((s) => `"${s.heading}"`);
    if (open.length) blockers.push(`Not marked as written yet: ${open.join(", ")}. When the writer approves the text, use writ_mark_sections.`);
    // The same rule as sign_off in the database: the switch of the check alone counts.
    if (flagOn(recipe, "checks.contract") && !p.final_check) blockers.push("The final scope check has not run. Use writ_get_check_input with scope \"piece\", then writ_save_final_checks.");
    if (flagOn(recipe, "checks.customer_approval") && !p.customer_approval) blockers.push("The customer's approval is not recorded. Ask who approved it, then use writ_record_customer_approval.");
    if (p.final_text?.trim()) blockers.push("A separate final version is saved with this piece, and it is not shown here. The writer signs it off in Writ.");
    if (needsEditor && !isEditor) blockers.push("Only an editor of the company can sign this piece off. Ask an editor to do it.");
    for (const who of new Set(locks.filter((l) => l.holder_client !== clientId).map((l) => l.holder_label))) blockers.push(`${who} is editing this piece in Writ right now. Wait until they finish.`);
  }
  const results = p.final_check?.results ?? [];
  const look: string[] = results.filter((r) => r.status !== "met").map((r) => `Scope point ${r.status === "partly" ? "only partly covered" : "missing"}: ${r.text}${r.gap ? ` (${r.gap})` : ""}`);
  const improve = (p.seo_geo_final?.checks ?? []).filter((x) => x.status === "improve").length;
  if (improve) look.push(`${improve} of the SEO and GEO checks suggest${improve === 1 ? "s" : ""} an improvement.`);
  if (p.final_check?.basis) {
    if (p.final_check.basis !== basis.data) look.push("The text changed after the final scope check. Offer to run it again.");
  } else if (p.final_check?.checked_at && sections.some((s) => Date.parse(s.updated_at) > Date.parse(p.final_check!.checked_at!))) {
    // A check that ran in Writ itself does not say which text it saw, only when.
    look.push("A section was changed or marked after the final scope check, so the check may be about older text. Offer to run it again.");
  }
  const agreed = (scope.data as { confirmed_at?: string | null } | null)?.confirmed_at;
  if (agreed && p.final_check?.checked_at && Date.parse(agreed) > Date.parse(p.final_check.checked_at)) look.push("The scope changed after the final scope check. Offer to run it again.");
  const waiting = research.filter((i) => i.status === "unreviewed").length;
  if (waiting) look.push(`${waiting} research item${waiting === 1 ? " was" : "s were"} never reviewed.`);
  const one = sections.length === 1 && sections[0].heading.trim().toLowerCase() === piece.title.trim().toLowerCase();
  return {
    code: piece.code, title: piece.title, stage: piece.stage,
    ...(signed ? { signed_off_at: p.signed_off_at } : {}),
    ready: !signed && !blockers.length,
    blockers, worth_a_look: look,
    sign_off_means: named ? "The writer's name goes on the record as the person who signed the piece off." : "This format has no named sign-off: the piece is marked as done.",
    record: {
      sections_started_by_ai: sections.filter((s) => s.ai_draft !== null).map((s) => s.heading),
      sections_written_by_hand: sections.filter((s) => s.ai_draft === null && s.content.trim()).map((s) => s.heading),
      // An item that a section uses is a copy of the piece's own: it counts once.
      approved_research_items: new Set(research.filter((i) => i.status === "approved").map((i) => i.statement)).size,
      customer_approval: p.customer_approval?.approver ?? null,
      final_scope_check: p.final_check?.checked_at ?? null,
    },
    basis: basis.data as string,
    sections: sections.map((s) => ({ id: s.id, heading: s.heading, status: s.status })),
    piece_text: `# ${piece.title}\n\n${sections.map((s) => (one ? s.content : `${s.level === 3 ? "###" : "##"} ${s.heading}\n\n${s.content}`)).join("\n\n")}`,
  };
}

/** Signs the piece off, as the writer, when the text is still the text of `basis`. */
export async function signOff(db: SupabaseClient, ref: string, basis: string, clientId: string = CLIENT_ID) {
  const now = await getSignOff(db, ref, clientId);
  if (now.stage === "done") throw new WritError("This piece is already signed off.");
  if (now.blockers.length) throw new WritError(`Not signed off. ${now.blockers.join(" ")}`);
  const changed = "Not signed off: the text changed after you read it. Call writ_get_sign_off again, show the writer what changed, and ask again.";
  if (basis !== now.basis) throw new WritError(changed);
  const piece = await findPiece(db, ref);
  const r = await db.rpc("sign_off", { target_piece: piece.id, expected_basis: basis });
  if (r.error) throw new WritError(/text changed/.test(r.error.message) ? changed : `Not signed off: ${r.error.message}`);
  const earlier = await madeFromEarlier(db, piece);
  return {
    signed_off: true, code: now.code, title: now.title,
    note: "The text is final now. A later change makes a new version (writ_revise_piece). It can be exported now with writ_export_piece (Markdown or HTML), or sent to the company's WordPress site as a draft. A Word file is on the piece's Sign-off page in Writ.",
    ...(earlier ? { made_from_earlier_versions: earlier } : {}),
  };
}

/** Records that the customer approved the piece, for formats that ask for it. */
export async function recordCustomerApproval(db: SupabaseClient, ref: string, approver: string, note = "") {
  const piece = await findPiece(db, ref);
  if (!flagOn(piece.recipe, "checks.customer_approval")) throw new WritError("This piece's format does not ask for a customer's approval.");
  if (piece.stage !== "writing") throw new WritError(`The approval is recorded while the piece is being written (this piece is at ${piece.stage}).`);
  if (!approver.trim()) throw new WritError("Name the person who approved it.");
  const r = await db.rpc("record_customer_approval", { target_piece: piece.id, approver: approver.trim(), note: note.trim() });
  if (r.error) throw new WritError(`Could not record the approval: ${r.error.message}`);
  return { recorded: true, code: piece.code, approver: approver.trim() };
}
