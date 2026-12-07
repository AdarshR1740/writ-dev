import type { SupabaseClient } from "@supabase/supabase-js";
import { WritError, must } from "./core.js";
import { findPiece } from "./read.js";
import { CHECK_LABEL, flagOn, getCheckInput, type SeoGeoItem } from "./checks.js";

// ---------------------------------------------------------------------------------------------------------------------
// The gap analysis ("alignment check") and the outline SEO/GEO check. As in the web app, the result is saved in the piece's
// own fields (pieces.analysis, pieces.seo_geo_outline), here written by the client with a plain update, as the web app does
// for its own flags. The analysis records the ids of the research and scope points it was run on, which is how the web app
// notices that it has gone out of date.
// ---------------------------------------------------------------------------------------------------------------------

const OUTLINE_SEO_KEYS = ["intent", "title", "headings", "answer_first", "questions", "coverage_gap"] as const;
const OUTLINE_GEO_KEYS = ["extractable_sections", "structure", "first_party"] as const;
const SEO_GEO_KEYS_OUTLINE: Record<"seo" | "geo", readonly string[]> = { seo: OUTLINE_SEO_KEYS, geo: OUTLINE_GEO_KEYS };

type Contract = { core_question: string; expectations: { id: string; text: string }[] };

async function readContract(db: SupabaseClient, pieceId: string): Promise<Contract> {
  const r = await db.from("piece_contracts").select("core_question, expectations").eq("piece_id", pieceId).maybeSingle();
  if (r.error) throw new WritError(`Could not read the scope: ${r.error.message}`);
  const d = r.data as Partial<Contract> | null;
  return { core_question: d?.core_question ?? "", expectations: d?.expectations ?? [] };
}

/** The approved piece-level research, numbered as the analysis numbers it (oldest first). */
async function approvedPieceItems(db: SupabaseClient, pieceId: string) {
  const r = await db.from("research_items").select("id, statement").eq("piece_id", pieceId).eq("scope", "piece").eq("status", "approved").order("created_at").order("id");
  return must(r, "Could not read the research").map((row, i) => ({ n: i + 1, id: row.id as string, statement: row.statement as string }));
}

async function loadPieceForAnalysis(db: SupabaseClient, ref: string) {
  const piece = await findPiece(db, ref);
  if (!flagOn(piece.recipe, "analysis.enabled")) throw new WritError("The gap analysis is switched off for this piece's format.");
  if (!["outline", "writing", "done"].includes(piece.stage)) throw new WritError(`The gap analysis runs once the research is finished (this piece is at ${piece.stage}).`);
  return piece;
}

/** What Claude needs for the gap analysis: the brief, the scope points and the approved research, numbered. */
export async function getAnalysisInput(db: SupabaseClient, ref: string) {
  const piece = await loadPieceForAnalysis(db, ref);
  const c = await readContract(db, piece.id);
  const items = await approvedPieceItems(db, piece.id);
  return {
    code: piece.code, scope: "analysis", title: piece.title, topic: piece.topic, primary_keyword: piece.primary_keyword, goal: piece.goal,
    reader_question: c.core_question, scope_points: c.expectations.map((e, i) => ({ n: i + 1, text: e.text })),
    approved_research: items.map(({ n, statement }) => ({ n, statement })),
    this_format_uses: { gaps: flagOn(piece.recipe, "analysis.gaps"), scope_suggestions: flagOn(piece.recipe, "analysis.contract_suggestions") },
  };
}

type Drift = { text: string; items?: number[]; points?: number[] };
type Gap = { text: string; expert_question: string; points?: number[] };
type Suggestion = { change: string; why: string };

const inRange = (nums: number[] | undefined, max: number, what: string) => {
  for (const n of nums ?? []) if (!Number.isInteger(n) || n < 1 || n > max) throw new WritError(`${what} numbers must be between 1 and ${max}.`);
  return nums ?? [];
};

/** Saves the gap analysis in pieces.analysis, with the ids of the research and scope points it was run on. */
export async function saveAnalysis(db: SupabaseClient, ref: string, a: { verdict: "aligned" | "partly" | "drifted"; summary: string; drift?: Drift[]; gaps?: Gap[]; contract_suggestions?: Suggestion[] }) {
  const piece = await loadPieceForAnalysis(db, ref);
  const c = await readContract(db, piece.id);
  const items = await approvedPieceItems(db, piece.id);
  if (!a.summary.trim()) throw new WritError("Give a one or two sentence summary.");
  const useGaps = flagOn(piece.recipe, "analysis.gaps");
  const useSuggestions = flagOn(piece.recipe, "analysis.contract_suggestions");
  const gaps = useGaps ? (a.gaps ?? []) : [];
  if (gaps.length > 4) throw new WritError("Report at most 4 gaps: merge the ones that share a cause.");
  const analysis = {
    alignment: { verdict: a.verdict, summary: a.summary.trim() },
    drift: (a.drift ?? []).map((d) => ({ text: d.text.trim(), items: inRange(d.items, items.length, "Research"), points: inRange(d.points, c.expectations.length, "Scope point") })),
    gaps: gaps.map((g) => {
      if (!g.text.trim() || !g.expert_question.trim()) throw new WritError("Each gap needs its text and one question the company's expert could answer.");
      return { text: g.text.trim(), expert_question: g.expert_question.trim(), points: inRange(g.points, c.expectations.length, "Scope point") };
    }),
    contract_suggestions: useSuggestions ? (a.contract_suggestions ?? []).map((s) => ({ change: s.change.trim(), why: s.why.trim() })) : [],
    item_ids: items.map((i) => i.id),
    point_ids: c.expectations.map((e) => e.id),
  };
  const up = await db.from("pieces").update({ analysis }).eq("id", piece.id).select("id");
  must(up, "Could not save the analysis");
  if (!up.data?.length) throw new WritError("Could not save the analysis: no access to this piece.");
  return { saved: true, verdict: a.verdict, drift: analysis.drift.length, gaps: analysis.gaps.length, scope_suggestions: analysis.contract_suggestions.length };
}

export type Analysis = Record<string, unknown> & { gaps?: Record<string, unknown>[]; drift?: Record<string, unknown>[]; contract_suggestions?: Record<string, unknown>[] };

export async function readAnalysis(db: SupabaseClient, pieceId: string): Promise<Analysis> {
  const r = must(await db.from("pieces").select("analysis").eq("id", pieceId).maybeSingle(), "Piece") as { analysis: Analysis | null };
  if (!r.analysis || typeof r.analysis !== "object" || !("alignment" in r.analysis)) throw new WritError("There is no gap analysis for this piece yet. Run it first.");
  return r.analysis;
}

export async function writeAnalysis(db: SupabaseClient, pieceId: string, analysis: Analysis) {
  const up = await db.from("pieces").update({ analysis }).eq("id", pieceId).select("id");
  must(up, "Could not update the analysis");
  if (!up.data?.length) throw new WritError("Could not update the analysis: no access to this piece.");
}

const FINDING = /^(gap|drift|suggestion)-(\d+)$/;
const LIST_OF: Record<string, "gaps" | "drift" | "contract_suggestions"> = { gap: "gaps", drift: "drift", suggestion: "contract_suggestions" };

function setMark(analysis: Analysis, finding: string, state: "ignored" | "resolved" | "open") {
  const m = FINDING.exec(finding);
  if (!m) throw new WritError(`"${finding}" is not a finding id. Use gap-0, drift-1 or suggestion-0 (the position in the saved analysis).`);
  const list = analysis[LIST_OF[m[1]]] as Record<string, unknown>[] | undefined;
  const entry = list?.[Number(m[2])];
  if (!entry) throw new WritError(`There is no ${finding} in the saved analysis.`);
  delete entry.ignored;
  delete entry.resolved;
  if (state === "ignored") entry.ignored = true;
  if (state === "resolved") entry.resolved = true;
}

/** Records the writer's decision on findings of the gap analysis: ignore one, mark it resolved, or reopen it. */
export async function markFindings(db: SupabaseClient, ref: string, marks: { finding: string; state: "ignored" | "resolved" | "open" }[]) {
  const piece = await findPiece(db, ref);
  const analysis = await readAnalysis(db, piece.id);
  for (const m of marks) setMark(analysis, m.finding, m.state);
  await writeAnalysis(db, piece.id, analysis);
  return { updated: marks.length };
}

type Fixes = {
  reject_items?: number[]; edit_points?: { point: number; text: string }[]; remove_points?: number[]; add_points?: string[];
  add_sections?: { heading: string; purpose?: string; covers?: number[] }[];
};

/**
 * Applies fixes from the gap analysis through Writ's own apply_alignment_fixes: rejecting research items, editing, removing
 * or adding scope points, and adding sections. Numbers are the ones writ_get_check_input shows. Only while the outline is open.
 */
export async function applyAlignmentFixes(db: SupabaseClient, ref: string, fixes: Fixes, resolves: string[] = []) {
  const piece = await findPiece(db, ref);
  if (piece.stage !== "outline") throw new WritError(`Fixes can be applied while the outline is open (this piece is at ${piece.stage}).`);
  const c = await readContract(db, piece.id);
  const items = await approvedPieceItems(db, piece.id);
  const pointId = (n: number) => {
    const e = c.expectations[n - 1];
    if (!Number.isInteger(n) || !e) throw new WritError(`Scope point ${n} does not exist (1 to ${c.expectations.length}).`);
    return e.id;
  };
  const itemId = (n: number) => {
    const it = items[n - 1];
    if (!Number.isInteger(n) || !it) throw new WritError(`Research item ${n} does not exist (1 to ${items.length}).`);
    return it.id;
  };
  const used = new Set(c.expectations.map((e) => e.id));
  const newId = () => { let id = Math.random().toString(36).slice(2, 9); while (used.has(id)) id = Math.random().toString(36).slice(2, 9); used.add(id); return id; };
  const payload = {
    reject_items: (fixes.reject_items ?? []).map(itemId),
    edit_points: (fixes.edit_points ?? []).map((p) => {
      if (!p.text.trim()) throw new WritError("An edited scope point needs text.");
      return { id: pointId(p.point), text: p.text.trim() };
    }),
    remove_points: (fixes.remove_points ?? []).map(pointId),
    add_points: (fixes.add_points ?? []).map((t) => {
      if (!t.trim()) throw new WritError("A new scope point needs text.");
      return { id: newId(), text: t.trim() };
    }),
    add_sections: (fixes.add_sections ?? []).map((s) => {
      if (!s.heading.trim()) throw new WritError("A new section needs a heading.");
      return { heading: s.heading.trim(), purpose: (s.purpose ?? "").trim(), expectation_ids: (s.covers ?? []).map(pointId) };
    }),
  };
  const total = Object.values(payload).reduce((n, l) => n + l.length, 0);
  if (!total) throw new WritError("There are no fixes to apply.");
  // Check the findings to close before anything changes, so a bad id never leaves fixes applied and the analysis behind.
  const prior = must(await db.from("pieces").select("analysis").eq("id", piece.id).maybeSingle(), "Piece") as { analysis: Analysis | null };
  const hasAnalysis = Boolean(prior.analysis && typeof prior.analysis === "object" && "alignment" in prior.analysis);
  if (resolves.length && !hasAnalysis) throw new WritError("There is no gap analysis to mark findings in. Leave resolves out, or run the analysis first.");
  const staged: Analysis | null = hasAnalysis ? JSON.parse(JSON.stringify(prior.analysis)) : null;
  for (const f of resolves) {
    setMark(staged!, f, "resolved");
    const m = FINDING.exec(f);
    // A gap that got a section of its own is flagged so, as in the web app.
    if (m && m[1] === "gap" && payload.add_sections.length) {
      const g = staged!.gaps?.[Number(m[2])];
      if (g) g.sectioned = true;
    }
  }
  const r = await db.rpc("apply_alignment_fixes", { target_piece: piece.id, fixes: payload });
  if (r.error) throw new WritError(`Could not apply the fixes: ${r.error.message}`);
  // As the web app does after any apply: the research and scope points have changed, so the analysis is flagged. This happens
  // whether or not findings are closed.
  if (staged) {
    staged.fixes_applied = true;
    await writeAnalysis(db, piece.id, staged);
  }
  return {
    applied: { rejected_research: payload.reject_items.length, edited_points: payload.edit_points.length, removed_points: payload.remove_points.length, added_points: payload.add_points.length, added_sections: payload.add_sections.length },
    note: "Scope points and research numbers have changed: run writ_get_check_input again before relying on the old numbers. The gap analysis shows as out of date in Writ until it is re-run.",
  };
}

/**
 * Records the writer's own answer to a gap's expert question as a piece of research: a card in the company's insights, added
 * to the piece's approved research through Writ's add_answer_to_research. This is the writer's own knowledge, so it is approved.
 */
export async function addExpertAnswer(db: SupabaseClient, ref: string, answer: string) {
  const text = answer.trim();
  if (!text) throw new WritError("The answer is empty.");
  const piece = await findPiece(db, ref);
  const who = await db.auth.getUser();
  const uid = who.data.user?.id;
  if (!uid) throw new WritError("Could not tell who is signed in.");
  const card = await db.from("cards").insert({
    company_id: piece.company_id, type: "opinion", claim: text.slice(0, 400), detail: text.length > 400 ? text : "", citation: "internal", origin: "manual", created_by: uid,
  }).select("id").maybeSingle();
  must(card, "Could not save the answer");
  const r = await db.rpc("add_answer_to_research", { target_piece: piece.id, card: (card.data as { id: string }).id, item_quote: text.length > 400 ? text : "" });
  if (r.error) throw new WritError(`Saved the answer as an insight, but could not add it to the research: ${r.error.message}`);
  return { added: true, note: "Added to the piece's approved research as the writer's own answer. The gap analysis shows as out of date until it is re-run." };
}

/** What Claude needs for the outline's SEO/GEO check: the outline as plain lines, the scope and the search landscape. */
export async function getOutlineCheckInput(db: SupabaseClient, ref: string) {
  const piece = await findPiece(db, ref);
  if (!flagOn(piece.recipe, "outline.seo_geo_check")) throw new WritError("The outline SEO and GEO check is switched off for this piece's format.");
  const secs = must(await db.from("piece_sections").select("position, heading, purpose").eq("piece_id", piece.id).order("position"), "Could not read the outline") as { position: number; heading: string; purpose: string }[];
  if (!secs.length) throw new WritError("Save an outline first.");
  const serp = must(await db.from("research_items").select("statement").eq("piece_id", piece.id).eq("source_type", "serp").eq("status", "approved"), "Could not read the research") as { statement: string }[];
  const c = await readContract(db, piece.id);
  return {
    code: piece.code, scope: "outline", title: piece.title, primary_keyword: piece.primary_keyword, reader_question: c.core_question,
    scope_points: c.expectations.map((e, i) => ({ n: i + 1, text: e.text })), search_landscape: serp.map((r) => r.statement),
    outline: secs.map((s) => `${s.position}. ${s.heading} (${s.purpose})`),
    checks: { seo: [...OUTLINE_SEO_KEYS], geo: [...OUTLINE_GEO_KEYS] },
  };
}

/** Saves the outline's SEO/GEO check in pieces.seo_geo_outline. */
export async function saveOutlineChecks(db: SupabaseClient, ref: string, checks: SeoGeoItem[]) {
  const piece = await findPiece(db, ref);
  if (!flagOn(piece.recipe, "outline.seo_geo_check")) throw new WritError("The outline SEO and GEO check is switched off for this piece's format.");
  const n = must(await db.from("piece_sections").select("id").eq("piece_id", piece.id), "Could not read the outline") as { id: string }[];
  if (!n.length) throw new WritError("Save an outline first.");
  const clean = checks.map((c) => {
    if (!SEO_GEO_KEYS_OUTLINE[c.area]?.includes(c.check)) throw new WritError(`"${c.check}" is not an outline ${String(c.area).toUpperCase()} check. Use: SEO ${OUTLINE_SEO_KEYS.join(", ")}; GEO ${OUTLINE_GEO_KEYS.join(", ")}.`);
    return { area: c.area, check: c.check, label: c.label?.trim() || CHECK_LABEL(c.check), status: c.status, evidence: (c.evidence ?? "").trim(), fix: c.status === "improve" ? (c.fix ?? "").trim() : "" };
  });
  if (!clean.length) throw new WritError("Give at least one check result.");
  const up = await db.from("pieces").update({ seo_geo_outline: { checked_at: new Date().toISOString(), checks: clean } }).eq("id", piece.id).select("id");
  must(up, "Could not save the check");
  if (!up.data?.length) throw new WritError("Could not save the check: no access to this piece.");
  return { saved: true, checks: clean.length, to_improve: clean.filter((c) => c.status === "improve").length };
}

/** One entry point for everything Claude reads before running a check. */
export async function getReviewInput(db: SupabaseClient, ref: string, scope: "analysis" | "outline" | "section" | "piece", sectionId?: string) {
  if (scope === "analysis") return getAnalysisInput(db, ref);
  if (scope === "outline") return getOutlineCheckInput(db, ref);
  if (scope === "section") {
    if (!sectionId) throw new WritError("Give the section_id for a section check.");
    return getCheckInput(db, ref, sectionId);
  }
  return getCheckInput(db, ref);
}
