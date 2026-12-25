import type { SupabaseClient } from "@supabase/supabase-js";
import { UUID, WritError, must, type PieceRow, type SectionRow } from "./core.js";
import { findPiece, sectionResearch, sectionRows } from "./read.js";
import { type Recipe } from "./setup.js";
import { isOneSection, type OutlineMode } from "../step-views.js";

// ---------------------------------------------------------------------------------------------------------------------
// Checks. The web app runs these on the server and saves the results in the piece's own fields; here Claude runs them
// (the prompts are in prompts.ts, mirrored from the app) and the results are saved in the same fields, in the same
// shapes, so the web app shows them. They are advisory: nothing here moves a stage. A section check is stamped with the
// section's content_rev, so the app shows it as current only while the text has not changed since.
// ---------------------------------------------------------------------------------------------------------------------

const GEO_KEYS = ["answer_capsules", "self_contained_claims", "named_entities", "attribution", "structure", "first_party", "freshness"] as const;
const SEO_KEYS = ["intent", "title", "headings", "answer_first", "questions", "internal_links", "scannability"] as const;
const SEO_GEO_KEYS_FINAL: Record<"seo" | "geo", readonly string[]> = { seo: SEO_KEYS, geo: GEO_KEYS };

export const flagOn = (r: Recipe | null | undefined, path: string) => path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], r) === true;
export const CHECK_LABEL = (key: string) => key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/** Approved research as the fact check sees it: a section's own items, or the piece's when sections have no research of their own. */
async function researchForChecks(db: SupabaseClient, piece: Pick<PieceRow, "id" | "recipe">, sectionId: string) {
  const sectionScoped = !isOneSection((piece.recipe?.outline?.mode ?? "free") as OutlineMode) && flagOn(piece.recipe, "sections.research");
  if (sectionScoped) return sectionResearch(db, piece.id, sectionId);
  const r = await db.from("research_items").select("id, statement, source_type, sources(title, url)").eq("piece_id", piece.id).eq("scope", "piece").eq("status", "approved").order("created_at").order("id");
  return must(r, "Could not read the research").map((row, i) => {
    const src = Array.isArray(row.sources) ? row.sources[0] : row.sources;
    return { n: i + 1, id: row.id as string, statement: row.statement as string, type: row.source_type as string, source: (src?.title as string) || (src?.url as string) || "", url: (src?.url as string) || "" };
  });
}

async function loadPieceForChecks(db: SupabaseClient, pieceId: string) {
  return must(await db.from("pieces").select("id, code, title, topic, primary_keyword, stage, recipe").eq("id", pieceId).maybeSingle(), "Piece") as
    Pick<PieceRow, "id" | "code" | "title" | "topic" | "primary_keyword" | "stage" | "recipe">;
}

/** Which checks the piece's format switches on. The contract check also needs a scope step (contract mode not off). */
function enabledChecks(recipe: Recipe | null | undefined) {
  return {
    grammar: flagOn(recipe, "checks.grammar"),
    fact: flagOn(recipe, "checks.fact"),
    // A workflow saved before this check existed has no switch for it, which counts as on (as in the web app).
    prose: recipe?.checks?.prose !== false,
    contract: flagOn(recipe, "checks.contract") && recipe?.contract?.mode !== "off",
    seo: flagOn(recipe, "checks.seo"),
    geo: flagOn(recipe, "checks.geo"),
  };
}

/**
 * Everything Claude needs to run the checks on one section, or on the whole piece when no section is given: the saved text,
 * the research items numbered as the fact check expects, and the scope points the text owes, numbered as the contract
 * check expects. The checks run on the text saved in Writ (not on a draft held only in chat).
 */
export async function getCheckInput(db: SupabaseClient, ref: string, sectionId?: string) {
  const piece = await findPiece(db, ref);
  const enabled = enabledChecks(piece.recipe);
  const contract = await db.from("piece_contracts").select("core_question, expectations").eq("piece_id", piece.id).maybeSingle();
  if (contract.error) throw new WritError(`Could not read the scope: ${contract.error.message}`);
  const c = (contract.data as { core_question?: string; expectations?: { id: string; text: string }[] } | null) ?? {};
  const all = c.expectations ?? [];
  if (sectionId) {
    if (!UUID.test(sectionId.trim())) throw new WritError("section_id must be the id shown by writ_get_piece.");
    const s = must(await db.from("piece_sections").select("id, piece_id, heading, purpose, status, content, content_rev, expectation_ids, points, brief").eq("id", sectionId.trim()).maybeSingle(), "Section") as
      Pick<SectionRow, "id" | "piece_id" | "heading" | "purpose" | "status" | "content" | "expectation_ids"> & { content_rev: number; points: { points?: { point: string; direction?: string }[] } | null; brief: { text: string }[] | null };
    if (s.piece_id !== piece.id) throw new WritError("That section belongs to a different piece.");
    if (!s.content.trim()) throw new WritError("This section has no saved text yet, so there is nothing to check.");
    const owed = all.filter((e) => (s.expectation_ids ?? []).includes(e.id));
    return {
      code: piece.code, scope: "section", enabled: { grammar: enabled.grammar, fact: enabled.fact, prose: enabled.prose, contract: enabled.contract && owed.length > 0 },
      section: { id: s.id, heading: s.heading, purpose: s.purpose, text: s.content, content_rev: s.content_rev },
      research: enabled.fact || enabled.prose ? (await researchForChecks(db, piece, s.id)).map(({ n, type, source, statement, url }) => ({ n, type, source, statement, url })) : [],
      reader_question: c.core_question ?? "",
      // The notes the text was planned from, so the prose check can tell a sentence that only repeats one.
      ...(enabled.prose ? { notes: s.points?.points?.length ? s.points.points.map((p) => [p.point, p.direction].filter(Boolean).join(": ")) : (s.brief ?? []).map((b) => b.text) } : {}),
      scope_points_owed: owed.map((e) => ({ n: all.findIndex((x) => x.id === e.id) + 1, text: e.text })).map((e, i) => ({ n: i + 1, text: e.text })),
    };
  }
  // Stands for exactly this text, so a result is never saved for text that changed. Read first: a change in between then makes the
  // basis old, never the text. A database without it works as before.
  const basis = await db.rpc("piece_text_basis", { target_piece: piece.id });
  const secs = must(await sectionRows(db, piece.id, "heading, content") as { data: unknown; error: { message: string } | null }, "Could not read the sections") as unknown as { heading: string; content: string; level?: number }[];
  const text = secs.map((x) => `${x.level === 3 ? "###" : "##"} ${x.heading}\n\n${x.content}`).join("\n\n");
  if (!secs.some((x) => x.content.trim())) throw new WritError("Nothing is written yet, so there is nothing to check.");
  const serp = must(await db.from("research_items").select("statement").eq("piece_id", piece.id).eq("source_type", "serp").eq("status", "approved"), "Could not read the research") as { statement: string }[];
  return {
    ...(basis.error ? {} : { basis: basis.data as string }),
    code: piece.code, scope: "piece", enabled: { contract: enabled.contract && all.length > 0, seo: enabled.seo, geo: enabled.geo },
    title: piece.title, primary_keyword: piece.primary_keyword, reader_question: c.core_question ?? "",
    scope_points: all.map((e, i) => ({ n: i + 1, text: e.text })),
    search_landscape: serp.map((r) => r.statement),
    piece_text: `# ${piece.title}\n\n${text}`,
  };
}

type ContractResult = { expectation: number; status: "met" | "partly" | "missing"; evidence?: string; gap?: string };

/** One stored result per expectation, in the app's shape; an expectation the model skipped is stored as "missing". */
function contractResults(exp: { id: string; text: string }[], results: ContractResult[]) {
  return exp.map((e, i) => {
    const r = results.find((x) => x.expectation === i + 1);
    // A result that is not "met" always says what is missing, so the web app never shows a blank gap line.
    const gap = !r ? "Not assessed." : r.status === "met" ? "" : (r.gap ?? "").trim() || (r.status === "partly" ? "Only partly delivered." : "Not delivered.");
    return { expectation_id: e.id, text: e.text, status: r?.status ?? "missing", evidence: r?.evidence ?? "", gap };
  });
}

export type ProseFlag = { kind: "fragment" | "copied_note" | "unexplained" | "jump"; original: string; issue: string; replacement?: string };

/** The flags the app can show and apply (the same rules as usableProseFlags in supabase/functions/ai/writing/checks.ts). */
function usableProseFlags(raw: ProseFlag[], text: string) {
  const kept: { at: number; end: number; flag: Required<ProseFlag> }[] = [];
  for (const f of raw) {
    const at = f.original.trim() ? text.indexOf(f.original) : -1;
    if (at < 0 || text.indexOf(f.original, at + 1) >= 0) continue;
    if (!f.issue.trim() || f.original === f.replacement) continue;
    const end = at + f.original.length;
    if (kept.some((k) => at < k.end && k.at < end)) continue;
    kept.push({ at, end, flag: { kind: f.kind, original: f.original, issue: f.issue.trim(), replacement: f.replacement?.trim() ? f.replacement : "" } });
    if (kept.length === 8) break;
  }
  return kept.sort((a, b) => a.at - b.at).map((k) => k.flag);
}

/** Saves the grammar, fact, prose and contract check results for one section, stamped with the text version they were run on. */
export async function saveSectionChecks(db: SupabaseClient, sectionId: string, contentRev: number, a: {
  grammar?: { suggestions: { original: string; replacement: string; reason?: string }[] };
  fact?: { flags: { sentence: string; kind: "unsupported" | "mismatch"; issue: string; item?: number }[] };
  prose?: { flags: ProseFlag[] };
  contract?: { results: ContractResult[] };
}) {
  const id = sectionId.trim();
  if (!UUID.test(id)) throw new WritError("section_id must be the id shown by writ_get_piece.");
  if (!a.grammar && !a.fact && !a.prose && !a.contract) throw new WritError("Give at least one of grammar, fact, prose or contract.");
  const s = must(await db.from("piece_sections").select("id, piece_id, content, content_rev, expectation_ids").eq("id", id).maybeSingle(), "Section") as
    Pick<SectionRow, "id" | "piece_id" | "content" | "expectation_ids"> & { content_rev: number };
  if (!s.content.trim()) throw new WritError("This section has no saved text yet, so there is nothing to check.");
  if (s.content_rev !== contentRev) throw new WritError("The section's text changed after it was read for checking. Read it again with writ_get_check_input and re-run the checks.");
  const piece = await loadPieceForChecks(db, s.piece_id);
  const on = enabledChecks(piece.recipe);
  const patch: Record<string, unknown> = {};
  const out: Record<string, unknown> = {};
  const checked_at = new Date().toISOString();
  if (a.grammar) {
    if (!on.grammar) throw new WritError("The grammar check is switched off for this piece's format.");
    // The app drops suggestions whose text is not in the section; so does this.
    const kept = a.grammar.suggestions.filter((x) => x.original.trim() && x.original !== x.replacement && s.content.includes(x.original));
    patch.grammar_check = { checked_at, rev: s.content_rev, found: kept.length };
    out.grammar = { found: kept.length, suggestions: kept, dropped: a.grammar.suggestions.length - kept.length };
  }
  if (a.fact) {
    if (!on.fact) throw new WritError("The fact check is switched off for this piece's format.");
    const items = await researchForChecks(db, piece, s.id);
    const flags = a.fact.flags.map((f) => {
      if (!f.sentence.trim() || !f.issue.trim()) throw new WritError("Each fact flag needs the sentence and what is wrong with it.");
      const n = f.kind === "unsupported" ? 0 : (f.item ?? 0);
      if (f.kind === "mismatch" && !items.some((r) => r.n === n)) throw new WritError(`A mismatch must name the research item it conflicts with (1 to ${items.length}).`);
      return { sentence: f.sentence.trim(), kind: f.kind, issue: f.issue.trim(), item: n, item_id: items.find((r) => r.n === n)?.id ?? null };
    });
    patch.fact_check = { checked_at, rev: s.content_rev, flags };
    out.fact = { flags: flags.length };
  }
  if (a.prose) {
    if (!on.prose) throw new WritError("The Reads well check is switched off for this piece's format.");
    const flags = usableProseFlags(a.prose.flags, s.content);
    patch.prose_check = { checked_at, rev: s.content_rev, flags };
    out.prose = { flags: flags.length, dropped: a.prose.flags.length - flags.length };
  }
  if (a.contract) {
    const ct = await db.from("piece_contracts").select("expectations").eq("piece_id", piece.id).maybeSingle();
    const all = ((ct.data as { expectations?: { id: string; text: string }[] } | null)?.expectations) ?? [];
    const owed = all.filter((e) => (s.expectation_ids ?? []).includes(e.id));
    if (!on.contract || !owed.length) throw new WritError("The contract check is off for this format, or this section owes no scope points.");
    const results = contractResults(owed, a.contract.results);
    patch.contract_check = { checked_at, rev: s.content_rev, results };
    out.contract = { met: results.filter((r) => r.status === "met").length, partly: results.filter((r) => r.status === "partly").length, missing: results.filter((r) => r.status === "missing").length };
  }
  // Conditional on the text version, so a result never lands on text that has since changed.
  const up = await db.from("piece_sections").update(patch).eq("id", s.id).eq("content_rev", s.content_rev).select("id");
  must(up, "Could not save the check results");
  if (!up.data?.length) throw new WritError("The section's text changed while the checks were being saved. Re-run them on the new text.");
  return { saved: true, ...out, note: "These are advisory. If the writer changes the text, the checks show as out of date in Writ until they are run again." };
}

export type SeoGeoItem = { area: "seo" | "geo"; check: string; label?: string; status: "fine" | "improve" | "n/a"; evidence?: string; fix?: string };

/** Saves the final contract check and/or the final SEO/GEO check for the whole piece. */
export async function saveFinalChecks(db: SupabaseClient, ref: string, a: {
  contract?: { results: ContractResult[] };
  seo_geo?: { checks: SeoGeoItem[]; meta_title?: string; meta_description?: string };
  /** From getCheckInput: the text the checks ran on. */
  basis?: string;
}) {
  if (!a.contract && !a.seo_geo) throw new WritError("Give the contract results or the SEO/GEO checks.");
  const piece = await findPiece(db, ref);
  if (piece.stage !== "writing" && piece.stage !== "done") throw new WritError(`The final checks run once the piece is being written (this piece is at ${piece.stage}).`);
  if (a.basis !== undefined) {
    const now = await db.rpc("piece_text_basis", { target_piece: piece.id });
    if (now.error) throw new WritError(`Could not compare the text: ${now.error.message}`);
    if (now.data !== a.basis) throw new WritError("The text changed after you read it for the final checks. Nothing was saved. Read it again with writ_get_check_input and run the checks on the new text.");
  }
  const on = enabledChecks(piece.recipe);
  const patch: Record<string, unknown> = {};
  const out: Record<string, unknown> = {};
  const checked_at = new Date().toISOString();
  if (a.contract) {
    const ct = await db.from("piece_contracts").select("expectations").eq("piece_id", piece.id).maybeSingle();
    const all = ((ct.data as { expectations?: { id: string; text: string }[] } | null)?.expectations) ?? [];
    if (!on.contract || !all.length) throw new WritError("The contract check is off for this format, or the piece has no scope points.");
    const results = contractResults(all, a.contract.results);
    patch.final_check = { checked_at, rev: null, results, ...(a.basis === undefined ? {} : { basis: a.basis }) };
    out.contract = { met: results.filter((r) => r.status === "met").length, partly: results.filter((r) => r.status === "partly").length, missing: results.filter((r) => r.status === "missing").length };
  }
  if (a.seo_geo) {
    const areas = (["seo", "geo"] as const).filter((x) => on[x]);
    if (!areas.length) throw new WritError("The SEO and GEO checks are switched off for this piece's format.");
    const checks = a.seo_geo.checks.filter((c) => areas.includes(c.area)).map((c) => {
      if (!SEO_GEO_KEYS_FINAL[c.area].includes(c.check)) throw new WritError(`"${c.check}" is not a ${c.area.toUpperCase()} check. Use: ${SEO_GEO_KEYS_FINAL[c.area].join(", ")}.`);
      return { area: c.area, check: c.check, label: c.label?.trim() || CHECK_LABEL(c.check), status: c.status, evidence: (c.evidence ?? "").trim(), fix: c.status === "improve" ? (c.fix ?? "").trim() : "" };
    });
    const meta_title = (a.seo_geo.meta_title ?? "").trim();
    const meta_description = (a.seo_geo.meta_description ?? "").trim();
    patch.seo_geo_final = { checked_at, checks, meta_title, meta_description };
    out.seo_geo = { checks: checks.length, to_improve: checks.filter((c) => c.status === "improve").length, meta_title_length: meta_title.length, meta_description_length: meta_description.length };
  }
  const up = await db.from("pieces").update(patch).eq("id", piece.id).select("id");
  must(up, "Could not save the check results");
  if (!up.data?.length) throw new WritError("Could not save the check results: no access to this piece.");
  return { saved: true, ...out };
}
