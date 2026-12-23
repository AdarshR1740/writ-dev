import type { SupabaseClient } from "@supabase/supabase-js";
import { UUID, WritError, must, type PieceRow } from "./core.js";
import { findPiece, sectionRows } from "./read.js";
import { readAnalysis, type Analysis, writeAnalysis } from "./analysis.js";

// ---------------------------------------------------------------------------------------------------------------------
// Research, outline and section preparation. As with the scope, the stage changes go through Writ's own functions
// (complete_piece_research, confirm_outline, complete_section_research, confirm_brief); nothing here writes a stage.
// ---------------------------------------------------------------------------------------------------------------------

const MIGRATION_HINT = "Saving research from Claude needs one database change in Writ that is not applied yet (migration 20261127000000_add_research_findings.sql). Ask whoever runs Writ's database to apply it.";

/** Research items of a piece (or of one section), with their sources, so they can be shown, reviewed and cited. */
export async function getResearch(db: SupabaseClient, ref: string, sectionId?: string) {
  const piece = await findPiece(db, ref);
  let q = db.from("research_items").select("id, scope, section_key, statement, quote, source_type, secondary, status, quote_status, sources(title, url)")
    .eq("piece_id", piece.id).order("created_at").order("id");
  q = sectionId ? q.eq("scope", "section").eq("section_key", sectionId.trim()) : q.eq("scope", "piece");
  const rows = must(await q, "Could not read the research") as unknown as {
    id: string; statement: string; quote: string; source_type: string; secondary: boolean; status: string; quote_status: string;
    sources: { title: string; url: string } | { title: string; url: string }[] | null;
  }[];
  return {
    code: piece.code, stage: piece.stage, scope: sectionId ? "section" : "piece",
    // "n" is the position in this list. "cite" is the number writ_get_section gives an approved section item, and is what
    // writ_save_section_points needs in "refs"; it is only set for approved items of a section.
    items: rows.map((r, i) => {
      const src = Array.isArray(r.sources) ? r.sources[0] : r.sources;
      const cite = sectionId && r.status === "approved" ? rows.slice(0, i + 1).filter((x) => x.status === "approved").length : null;
      return { n: i + 1, cite, id: r.id, status: r.status, statement: r.statement, quote: r.quote, type: r.source_type, secondary: r.secondary,
        quote_status: r.quote_status, source: src?.title ?? "", url: src?.url ?? "" };
    }),
  };
}

export interface Finding { url: string; title?: string; statement: string; quote?: string; source_type: string; secondary?: boolean; published?: string }

/** Stores what Claude found, as unreviewed items with unchecked quotes, through Writ's add_research_findings function. */
export async function addResearch(db: SupabaseClient, ref: string, findings: Finding[], sectionId?: string, auto = false, gap?: string) {
  const piece = await findPiece(db, ref);
  if (sectionId && !UUID.test(sectionId.trim())) throw new WritError("section_id must be the id shown by writ_get_piece.");
  if (gap && !/^gap-\d+$/.test(gap)) throw new WritError(`"${gap}" is not a gap id. Use gap-0, gap-1 (the position in the saved analysis).`);
  if (gap && sectionId) throw new WritError("A gap search is piece-level research: leave out section_id.");
  // Check the analysis first, so a search for a gap that cannot be recorded never saves items it cannot count.
  if (gap) {
    const analysis = await readAnalysis(db, piece.id);
    if (!analysis.gaps?.[Number(gap.slice(4))]) throw new WritError(`There is no ${gap} in the saved analysis.`);
  }
  const r = await db.rpc("add_research_findings", { target_piece: piece.id, findings, target_section: sectionId?.trim() || null, auto, gap_search: Boolean(gap) });
  if (r.error) {
    if (r.error.code === "PGRST202" || /could not find the function/i.test(r.error.message)) throw new WritError(MIGRATION_HINT);
    if (/reader contract/i.test(r.error.message)) throw new WritError(`Could not save the research: ${r.error.message}. If this format skips the scope step, research has to be added in Writ.`);
    throw new WritError(`Could not save the research: ${r.error.message}`);
  }
  const out = r.data as { item_ids?: string[]; added?: number } & Record<string, unknown>;
  // A search aimed at one gap counts toward that gap, as in the web app.
  if (gap && out.added) {
    const analysis = await readAnalysis(db, piece.id);
    const entry = analysis.gaps?.[Number(gap.slice(4))];
    if (entry) {
      entry.researched = Number(entry.researched ?? 0) + out.added;
      await writeAnalysis(db, piece.id, analysis);
    }
  }
  // When the format has research review off, Writ approves new items as they are saved. Say so instead of claiming otherwise.
  let autoApproved = 0;
  if (out.item_ids?.length) {
    const rows = await db.from("research_items").select("id, status").in("id", out.item_ids);
    autoApproved = ((rows.data ?? []) as { status: string }[]).filter((x) => x.status === "approved").length;
  }
  return {
    ...out, auto_approved: autoApproved,
    note: autoApproved
      ? `${autoApproved} item(s) were approved automatically because this format does not review research. Quotes are not checked against the pages: show the writer what was added.`
      : "Saved as unreviewed. Quotes are not checked against the pages. The writer decides which items to approve.",
  };
}

/** Records the writer's decisions on research items, one Writ call each (review_item), stopping at the first refusal. */
export async function reviewResearch(db: SupabaseClient, decisions: { item: string; decision: "approved" | "rejected" | "unreviewed"; statement?: string }[]) {
  const done: string[] = [];
  for (const d of decisions) {
    if (!UUID.test(d.item.trim())) throw new WritError(`"${d.item}" is not a research item id (use the ids from writ_get_research).`);
    const r = await db.rpc("review_item", { item: d.item.trim(), decision: d.decision, new_statement: d.statement?.trim() || null });
    if (r.error) throw new WritError(`Stopped at item ${d.item}: ${r.error.message}${done.length ? ` (${done.length} earlier decisions were saved.)` : ""}`);
    done.push(d.item);
  }
  return { decided: done.length };
}

/** Closes piece-level research through Writ's function, which checks it and moves the piece to the outline. */
export async function completeResearch(db: SupabaseClient, ref: string) {
  const piece = await findPiece(db, ref);
  if (piece.stage !== "research") throw new WritError(`Piece research is not open (this piece is at ${piece.stage}).`);
  const r = await db.rpc("complete_piece_research", { target_piece: piece.id });
  if (r.error) throw new WritError(`Could not finish the research: ${r.error.message}`);
  const after = await findPiece(db, piece.id);
  return { completed: true, code: after.code, stage: after.stage };
}

const MAX_OUTLINE_SECTIONS = 12;

/** Saves the outline draft. "covers" lists the numbers (1-based) of the scope points a section serves. Open outlines only. */
const DEPTHS = ["short", "standard", "deep"];

type Beat = { name: string; line?: string };

/** Saves a post's beats. The database keeps the limits, and never touches the text of the post. */
async function saveBeats(db: SupabaseClient, piece: Pick<PieceRow, "id" | "code" | "title">, beats: Beat[]) {
  if (beats.some((b) => !b.name.trim())) throw new WritError("Each beat needs a name.");
  const structure = beats.map((b) => ({ type: "beat", name: b.name.trim(), note: (b.line ?? "").trim() }));
  const r = await db.rpc("save_outline", { target_piece: piece.id, sections: [{ heading: piece.title, structure }] });
  if (r.error) throw new WritError(`Could not save the beats: ${r.error.message}`);
  return { saved: true, code: piece.code, beats: structure.map((b) => ({ name: b.name, line: b.note })), confirmed: false };
}

export async function saveOutline(db: SupabaseClient, ref: string, sections: { heading: string; purpose?: string; covers?: number[]; id?: string; level?: number; depth?: string }[] | undefined, beats?: Beat[]) {
  const piece = await findPiece(db, ref);
  if (piece.stage !== "outline") throw new WritError(`The outline is not open (this piece is at ${piece.stage}).`);
  if (piece.recipe?.outline?.mode === "beats") {
    if (sections || !beats?.length) throw new WritError("This format is planned in beats. Send beats, not sections.");
    return saveBeats(db, piece, beats);
  }
  if (beats) throw new WritError("This format has no beats. Send sections.");
  if (!sections?.length) throw new WritError(`Give 1 to ${MAX_OUTLINE_SECTIONS} sections.`);
  if (sections.some((s) => s.level !== undefined && s.level !== 2 && s.level !== 3)) throw new WritError("A level is 2 (main heading) or 3 (sub-heading).");
  if (sections.some((s) => s.depth !== undefined && !DEPTHS.includes(s.depth))) throw new WritError("A depth is short, standard or deep.");
  if (sections[0].level === 3) throw new WritError("The outline has to start with a main heading (level 2).");
  const contract = await db.from("piece_contracts").select("expectations").eq("piece_id", piece.id).maybeSingle();
  if (contract.error) throw new WritError(`Could not read the scope: ${contract.error.message}`);
  const exp = ((contract.data as { expectations?: { id: string; text: string }[] } | null)?.expectations) ?? [];
  // Writ's save_outline clears a kept section's planned structure unless it is sent back, so send back what is there.
  const existing = must(await sectionRows(db, piece.id, "id, structure, expectation_ids") as { data: unknown; error: { message: string } | null }, "Could not read the outline") as unknown as
    { id: string; structure: unknown; level?: number; expectation_ids?: string[] }[];
  const structureOf = new Map(existing.map((e) => [e.id, e.structure]));
  const coversOf = new Map(existing.map((e) => [e.id, e.expectation_ids ?? []]));
  const levelOf = new Map(existing.map((e) => [e.id, e.level === 3 ? 3 : 2]));
  // Sub-headings (level 3) count too, so a section with several leaves room: up to 40 rows in all. An outline that already has
  // sub-headings keeps that room when an older caller sends it back without levels.
  const cap = sections.some((s) => s.level === 3) || existing.some((e) => e.level === 3) ? 40 : MAX_OUTLINE_SECTIONS;
  if (sections.length > cap) throw new WritError(`Give 1 to ${cap} sections${cap > MAX_OUTLINE_SECTIONS ? " and sub-headings" : ""}.`);
  const covered = new Set<number>();
  const payload = sections.map((s) => {
    const heading = s.heading.trim();
    if (!heading || heading.length > 300) throw new WritError("Each section needs a heading of 1 to 300 characters.");
    // A format with no scope step has no scope points to cover: "covers" is then ignored rather than refused.
    // A sub-heading owes no scope points: its main heading does. A section sent without a level is the level it has now.
    const keepId = s.id && UUID.test(s.id.trim()) ? s.id.trim() : undefined;
    const effective = s.level ?? (keepId ? levelOf.get(keepId) : undefined) ?? 2;
    // "covers" left out on a section that is kept means: leave what it covers as it is. Send [] to clear it.
    const kept = keepId && s.covers === undefined && effective !== 3 ? (coversOf.get(keepId) ?? []).filter((id) => exp.some((e) => e.id === id)) : undefined;
    if (kept) for (const id of kept) covered.add(exp.findIndex((e) => e.id === id) + 1);
    const ids = kept ?? (exp.length && effective !== 3 ? (s.covers ?? []) : []).map((n) => {
      if (!Number.isInteger(n) || n < 1 || n > exp.length) throw new WritError(`"covers" must use scope point numbers 1 to ${exp.length}.`);
      covered.add(n);
      return exp[n - 1].id;
    });
    const keep = s.id && UUID.test(s.id.trim()) ? s.id.trim() : undefined;
    const structure = keep ? structureOf.get(keep) : undefined;
    // A section sent without a level keeps the one it has (a new one is a main heading), so older callers are unchanged.
    return {
      ...(keep ? { id: keep } : {}), heading, purpose: (s.purpose ?? "").trim(), expectation_ids: ids, ...(Array.isArray(structure) ? { structure } : {}),
      ...(s.level === 2 || s.level === 3 ? { level: s.level } : {}), ...(s.depth ? { depth: s.depth } : {}),
    };
  });
  const r = await db.rpc("save_outline", { target_piece: piece.id, sections: payload });
  if (r.error) throw new WritError(`Could not save the outline: ${r.error.message}`);
  // The web app hides the benchmark and shows the outline editor once an outline has been made from it; do the same.
  const prior = await db.from("pieces").select("analysis").eq("id", piece.id).maybeSingle();
  const analysis = (prior.data as { analysis?: Analysis | null } | null)?.analysis;
  if (analysis && typeof analysis === "object" && "alignment" in analysis && analysis.benchmark_done !== true) {
    await db.from("pieces").update({ analysis: { ...analysis, benchmark_done: true } }).eq("id", piece.id);
  }
  const saved = must(await db.from("piece_sections").select("id, position, heading, purpose").eq("piece_id", piece.id).order("position"), "Could not read the outline");
  const uncovered = exp.map((e, i) => ({ n: i + 1, text: e.text })).filter((e) => !covered.has(e.n));
  // A fixed outline is the format's own list of sections. Saving different ones is allowed (the writer may want that), but say so.
  const fixed = piece.recipe?.outline?.mode === "fixed" ? piece.recipe.outline.template ?? [] : [];
  const changed = fixed.length > 0 && (fixed.length !== payload.length || fixed.some((h, i) => h !== payload[i].heading));
  return {
    saved: true, code: piece.code, sections: saved, scope_points_not_covered: uncovered, confirmed: false,
    ...(changed ? { differs_from_fixed_outline: true, fixed_outline: fixed, note: "This format has a fixed outline, and these sections differ from it. Check that the writer wants that." } : {}),
  };
}
