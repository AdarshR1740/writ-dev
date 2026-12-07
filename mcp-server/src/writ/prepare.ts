import type { SupabaseClient } from "@supabase/supabase-js";
import { describePiece, type PieceFacts } from "../step-views.js";
import { CLIENT_ID } from "../client-id.js";
import { UUID, WritError, must, type SectionRow } from "./core.js";
import { findPiece, sectionResearch, sectionRows } from "./read.js";
import { type Recipe, words } from "./setup.js";
import { type LockScope } from "./locks.js";

/**
 * What the writer will see on each step of this piece right now, and anything that looks wrong. It uses the same rules the
 * app's screens use (step-views.ts is generated from the app), so a piece made here shows what it should in the app.
 * Read-only. Run it after saving an outline, reopening something, or finishing a step.
 */
export async function checkPiece(db: SupabaseClient, ref: string, clientId: string = CLIENT_ID) {
  const piece = await findPiece(db, ref);
  const [extra, contract, items, rows, held] = await Promise.all([
    db.from("pieces").select("analysis, signed_off_at").eq("id", piece.id).maybeSingle(),
    db.from("piece_contracts").select("expectations, confirmed_at").eq("piece_id", piece.id).maybeSingle(),
    db.from("research_items").select("status").eq("piece_id", piece.id).eq("scope", "piece"),
    sectionRows(db, piece.id, "id, position, heading, status, content, points, brief, ai_draft"),
    // Who is editing right now. A database without locks has no such table: then nobody is.
    db.from("edit_locks").select("scope, section_id, holder_client, holder_label, holder_kind, acquired_at").eq("piece_id", piece.id).gt("expires_at", new Date().toISOString()),
  ]);
  // A read that failed must not look like an empty piece: it would produce concerns that are not true.
  for (const [what, res] of [["the piece", extra], ["the scope", contract], ["the research", items]] as const) {
    if (res.error) throw new WritError(`Could not read ${what}: ${res.error.message}`);
  }
  const more = (extra.data ?? {}) as { analysis?: Record<string, unknown> | null; signed_off_at?: string | null };
  const sections = must(rows as { data: unknown; error: { message: string } | null }, "Could not read the sections") as unknown as
    { position: number; level?: number; heading: string; status: string; content: string; points: { points?: unknown[] } | null; brief: unknown[] | null; ai_draft: string | null }[];
  const r = (piece.recipe ?? {}) as Recipe;
  const counts = ((items.data ?? []) as { status: string }[]).reduce((n, i) => ({ ...n, [i.status]: (n[i.status] ?? 0) + 1 }), {} as Record<string, number>);
  const c = contract.data as { expectations?: unknown[]; confirmed_at?: string | null } | null;
  const analysis = more.analysis && typeof more.analysis === "object" ? more.analysis : null;
  const facts: PieceFacts = {
    stage: piece.stage as PieceFacts["stage"],
    outlineConfirmed: Boolean(piece.outline_confirmed_at),
    signedOff: Boolean(more.signed_off_at),
    recipe: {
      // As in the app, a recipe with no base is the long-form one: the benchmark is on unless it says otherwise.
      analysisEnabled: r.analysis?.enabled !== false,
      outlineMode: (r.outline?.mode ?? "free") as PieceFacts["recipe"]["outlineMode"],
      contractMode: (r.contract?.mode ?? "full") as PieceFacts["recipe"]["contractMode"],
      researchEnabled: (r.research as { enabled?: boolean } | undefined)?.enabled !== false,
      aiDrafts: r.writing?.ai_draft !== false,
    },
    analysis: { exists: Boolean(analysis && Object.keys(analysis).some((k) => k !== "benchmark_done")), benchmarkDone: analysis?.benchmark_done === true },
    contract: c ? { confirmed: Boolean(c.confirmed_at), points: (c.expectations ?? []).length } : null,
    research: { approved: counts.approved ?? 0, unreviewed: counts.unreviewed ?? 0 },
    locks: ((held.error ? [] : held.data ?? []) as { scope: LockScope; section_id: string; holder_client: string; holder_label: string; holder_kind: "person" | "ai"; acquired_at: string }[])
      // This connection's own lock is not news.
      .filter((l) => l.holder_client !== clientId)
      .map((l) => ({
        scope: l.scope, holder: l.holder_label, kind: l.holder_kind, since: `${new Date(l.acquired_at).toISOString().slice(11, 16)} UTC`,
        ...(l.scope === "section" ? { section: (sections as unknown as { id?: string; heading: string }[]).find((s) => s.id === l.section_id)?.heading } : {}),
      })),
    sections: sections.map((s) => ({
      position: s.position, level: s.level === 3 ? 3 : 2, heading: s.heading, status: s.status, words: words(s.content ?? ""),
      hasPoints: Boolean(s.points?.points?.length), hasBrief: Boolean(s.brief?.length), hasAiDraft: Boolean(s.ai_draft),
    })),
  };
  const d = describePiece(facts);
  return {
    code: piece.code,
    stage: piece.stage,
    what_the_writer_sees: d.sees,
    concerns: d.concerns,
    healthy: !d.concerns.some((x) => x.severity === "problem"),
    how_to_use: "Compare what_the_writer_sees with what you expect for this piece. Tell the writer about every concern marked problem, in plain words, and what you did or what they should do. Fix what your own tools can fix (a concern's suggestion says which). Never change the writer's text to make a check pass, and never hide a problem. A note is only worth mentioning when it helps the writer.",
  };
}

/** Confirms the outline through Writ's function, which moves the piece on to writing. */
export async function confirmOutline(db: SupabaseClient, ref: string) {
  const piece = await findPiece(db, ref);
  if (piece.stage !== "outline") throw new WritError(`The outline is not open (this piece is at ${piece.stage}).`);
  const r = await db.rpc("confirm_outline", { target_piece: piece.id });
  if (r.error) throw new WritError(`Could not confirm the outline: ${r.error.message}`);
  const after = await findPiece(db, piece.id);
  return { confirmed: true, code: after.code, stage: after.stage };
}

/** Copies approved piece-level research items into a section, so its talking points can cite them. */
export async function useResearch(db: SupabaseClient, sectionId: string, itemIds: string[]) {
  if (!UUID.test(sectionId.trim())) throw new WritError("section_id must be the id shown by writ_get_piece.");
  for (const id of itemIds) {
    if (!UUID.test(id.trim())) throw new WritError(`"${id}" is not a research item id.`);
    const r = await db.rpc("use_piece_item", { item: id.trim(), target_section: sectionId.trim() });
    if (r.error) throw new WritError(`Could not add item ${id} to the section: ${r.error.message}`);
  }
  return { added: itemIds.length };
}

/**
 * Saves a section's talking points and gets the section ready to draft. "refs" are the numbers shown for the section's
 * approved research in writ_get_section. Then it asks Writ to finish the section's research and confirm its brief, which
 * is what moves a section on to writing.
 */
export async function saveSectionPoints(db: SupabaseClient, sectionId: string, points: { point: string; direction?: string; evidence?: string; refs?: number[]; sub_section?: string }[]) {
  const id = sectionId.trim();
  if (!UUID.test(id)) throw new WritError("section_id must be the id shown by writ_get_piece.");
  const s = must(await db.from("piece_sections").select("id, piece_id, heading, status").eq("id", id).maybeSingle(), "Section") as
    Pick<SectionRow, "id" | "piece_id" | "heading" | "status">;
  if (s.status === "written") throw new WritError("This section is already marked as written.");
  const piece = must(await db.from("pieces").select("stage").eq("id", s.piece_id).maybeSingle(), "Piece") as { stage: string };
  if (piece.stage !== "writing") throw new WritError(`The outline must be confirmed first (this piece is at ${piece.stage}).`);
  if (!points.length || points.length > 12) throw new WritError("Give 1 to 12 points.");
  const research = await sectionResearch(db, s.piece_id, s.id);
  const rows = points.map((p) => {
    const text = p.point.trim();
    if (!text) throw new WritError("Each point needs text.");
    const refs = (p.refs ?? []).map((n) => {
      const hit = research.find((r) => r.n === n);
      if (!hit) throw new WritError(`Point "${text.slice(0, 40)}" cites research [${n}], which this section does not have. Add it with writ_use_research first.`);
      return hit.id;
    });
    return { point: text, direction: (p.direction ?? "").trim(), evidence: (p.evidence ?? "").trim(), refs, sub_section: (p.sub_section ?? "").trim() };
  });
  const up = await db.from("piece_sections").update({ points: { titles: [], points: rows, extra_sub_sections: [], thin: [], prepared_at: new Date().toISOString() } }).eq("id", s.id).select("id");
  must(up, "Could not save the talking points");
  if (!up.data?.length) throw new WritError("Could not save the talking points: no access to this section.");
  let status = s.status;
  if (status === "research") {
    const r = await db.rpc("complete_section_research", { target_section: s.id });
    if (r.error) throw new WritError(`Points saved, but the section's research is not finished: ${r.error.message}`);
    const now = must(await db.from("piece_sections").select("status").eq("id", s.id).maybeSingle(), "Section") as { status: typeof status };
    status = now.status;
  }
  // The brief follows the points, as in the web app (its text is "point: direction"). confirm_brief moves a section from
  // brief to writing and leaves a section already in writing where it is, so it is also how a re-save refreshes the brief.
  if (status === "brief" || status === "writing") {
    const bullets = rows.map((p) => ({ text: (p.direction ? `${p.point}: ${p.direction}` : p.point).slice(0, 400), refs: p.refs }));
    const r = await db.rpc("confirm_brief", { target_section: s.id, bullets });
    if (r.error) throw new WritError(`Points saved, but the brief could not be confirmed: ${r.error.message}`);
    status = "writing";
  }
  return { saved: true, section: s.heading, points: rows.length, status, ready_to_draft: status === "writing" };
}
