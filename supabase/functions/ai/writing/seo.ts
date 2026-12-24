// SEO and GEO on the finished piece: the check, and fixing the gaps with AI.
// Moved out of ai/writing.ts without changes to what the tasks do.

import { UserError } from "../../_shared/cors.ts";
import { admin } from "../../_shared/supabase.ts";
import { type Piece, sectionTexts, contextFor, on, requireStep, logEvent } from "../../_shared/context.ts";
import { type Prepared } from "../prepared.ts";
import { type PromptSet, promptSet } from "../../_shared/prompt-overrides.ts";
import { assemble } from "../../_shared/assemble.ts";
import { type AiBody } from "../../_shared/schemas.ts";
import { str, obj, list, pieceFor, sectionFor, task } from "./common.ts";

// The SEO and GEO check. Based on common SEO/GEO
// guidelines, as checklists with evidence, never a score or keyword quota.
// ---------------------------------------------------------------------------

export const SEO_GEO_BASE = `ROLE
You review a piece of B2B content for search (SEO) and for being cited by AI answer engines such as Google AI Overviews, ChatGPT search and Perplexity (GEO). You give a checklist, not a score.

WHAT YOU RECEIVE
- <brief>, <reader_contract>: the subject, the primary keyword and what the reader expects.
- <search_landscape>: what ranking pages cover and skip, and what people ask.
- Either an <outline> or the finished <piece>. The list of checks below says which.

STEPS
1. Read the checks listed below.
2. For EACH check, look at the outline or piece and decide: "fine", "improve" or "n/a".
3. For "improve", write one concrete, specific fix.

RULES
- Never suggest keyword density, repeating the keyword, term quotas or padding. A reader-first piece that answers the intent well beats one tuned to a tool.
- Judge only what you can see in the outline or piece. Use "n/a" when a check doesn't apply.

OUTPUT (for each check)
- area: "seo" or "geo", as the check is grouped below.
- check: the check's key (the word before the colon, such as "answer_first").
- label: a short plain-English name for the check.
- status: "fine", "improve" or "n/a".
- evidence: what you saw, quoted from the outline or piece when you can.
- fix: for "improve", one concrete fix. Otherwise an empty string.`;

export const SEO_GEO_CHECKS = `Checks for the FINISHED PIECE:

SEO
- intent: the piece serves the search intent of the primary keyword.
- title: the title states the topic with the primary keyword near the start, about 60 characters or fewer.
- headings: headings are descriptive and specific; no generic placeholders.
- answer_first: the opening (roughly the first 150 words) gives the core answer.
- questions: the questions people ask are answered where they fit.
- internal_links: name 2 to 4 topics on the company's own site the piece should link to, with suggested anchor text (status "improve" with the suggestions, or "n/a").
- scannability: lists and short paragraphs where readers scan; no walls of text.

GEO
- answer_capsules: key sections open with a concise, standalone answer (about 40 to 60 words) that an answer engine could quote as is.
- self_contained_claims: important claims name their subject and context in the same sentence, so they still make sense when quoted alone.
- named_entities: real companies, products, standards and frameworks are named, not described vaguely.
- attribution: figures and claims say where they come from, in the text.
- structure: comparisons use tables and procedures use numbered steps where it helps.
- first_party: the piece includes the company's own insight or data, which answer engines can't find elsewhere.
- freshness: figures carry dates.

Also write a meta title (60 characters or fewer, primary keyword near the start) and a meta description (140 to 155 characters, plain value statement with the keyword once).`;

const checkItem = obj({
  area: { type: "string", enum: ["seo", "geo"] },
  check: str,
  label: str,
  status: { type: "string", enum: ["fine", "improve", "n/a"] },
  evidence: str,
  fix: str,
});

export async function prepareSeoGeo(userId: string, body: AiBody): Promise<Prepared> {
  const piece = await pieceFor(userId, body);
  const areas = [...(on(piece, "checks.seo") ? ["seo"] : []), ...(on(piece, "checks.geo") ? ["geo"] : [])];
  requireStep(piece, areas.length > 0, "The SEO/GEO check");
  const { data: serp } = await admin.from("research_items").select("statement").eq("piece_id", piece.id)
    .eq("source_type", "serp").eq("status", "approved");
  const landscape = (serp ?? []).map((r) => `- ${r.statement}`).join("\n") || "(no search-landscape items were approved)";
  const { data: secs } = await sectionTexts(piece.id, "heading, content");
  const text = assemble(secs ?? []);
  if (!text.trim()) throw new UserError("Nothing written yet.");
  // Wiring: brief (keyword), contract, search landscape, and the piece. No voice.
  const context = await contextFor(piece, ["brief", "contract"]);
  const user = `${context}\n\n<search_landscape>\n${landscape}\n</search_landscape>\n\n<piece>\n# ${piece.title}\n\n${text}\n</piece>`;
  const prompts = await promptSet(piece.company_id);
  const system = `${prompts("seo.base", SEO_GEO_BASE)}\n\n${prompts("seo.final", SEO_GEO_CHECKS)}${
    areas.length === 1 ? `\n\nThis format only uses the ${areas[0].toUpperCase()} checks: return only those.` : ""}`;
  const schema = obj({ checks: list(checkItem), meta_title: str, meta_description: str });
  return task<{ checks: Record<string, string>[]; meta_title?: string; meta_description?: string }>(
    "seo_geo_check", "reason", piece, userId, system, user, schema, 1800, async (data, cost, model) => {
      const result = { checked_at: new Date().toISOString(), ...data, checks: data.checks.filter((c) => areas.includes(c.area)) };
      const { error } = await admin.from("pieces").update({ seo_geo_final: result }).eq("id", piece.id);
      if (error) throw error;
      await logEvent(piece, userId, "seo_geo_final_check", {
        improve: data.checks.filter((c) => c.status === "improve").length,
      });
      return { ...result, cost_usd: cost, model };
    },
  );
}

// ---------------------------------------------------------------------------
// Fixing SEO and GEO gaps with AI
// ---------------------------------------------------------------------------

export const SEO_FIX_FINAL = `ROLE
You propose small edits to a finished article that fix the gaps a search (SEO) and answer-engine (GEO) review found. The writer reads and accepts each edit one by one.

WHAT YOU RECEIVE
- <gaps>: the review's "improve" items. Each has a check name, what the reviewer saw, and a suggested fix.
- <piece>: the article, section by section. Each section is numbered.

STEPS
1. Read each gap. Find the place in the article it applies to.
2. Decide whether a text edit can fix it. Gaps about internal links, publication dates you cannot know, or the title and meta text cannot be fixed by an edit: skip them.
3. For each fixable gap, write the smallest edit that fixes it.

EDIT KINDS (use exactly these words for "where")
- replace: change a passage. "original" is the passage copied exactly from the section, word for word. "replacement" is the new passage.
- start: add text at the beginning of the section. "original" is an empty string.
- end: add text at the end of the section. "original" is an empty string.

RULES
- Keep the writer's wording. Change as few words as the fix needs. Never rewrite a whole paragraph.
- Use only facts, names and numbers already in the article. Do not add any.
- To make a section start with a direct answer, write one or two plain sentences (about 40 to 60 words) from what the section already says.
- To make a claim stand alone, name its subject in the same sentence. To add attribution, use the source the article already mentions.
- Do not add keywords for their own sake.
- At most 8 edits in total.

OUTPUT
- reply: 1 or 2 sentences: what the edits fix and which gaps you skipped and why.
- edits: a list. Each has "section" (the section number), "where", "original", "replacement", "check" (the gap's check name) and "reason" (a few words).`;

const fixFinalSchema = obj({
  reply: str,
  edits: list(obj({
    section: { type: "integer" },
    where: { type: "string", enum: ["replace", "start", "end"] },
    original: str,
    replacement: str,
    check: str,
    reason: str,
  })),
});

type Gap = { check: string; label: string; evidence: string; fix: string };

type SavedGap = Gap & { status: string };

/** Asks for edits to the written sections that close the flagged SEO and GEO gaps. */
async function proposeFinalFix(piece: Piece, userId: string, gaps: SavedGap[], gapText: string, prompts: PromptSet): Promise<Prepared> {
const { data: secs } = await admin.from("piece_sections").select("id, position, heading, content").eq("piece_id", piece.id).order("position");
const text = (secs ?? []).map((s) => `<section n="${s.position}" heading="${s.heading}">\n${s.content}\n</section>`).join("\n\n");
if (!text.trim()) throw new UserError("Nothing written yet.");
const user = `${gapText}\n\n<piece>\n# ${piece.title}\n\n${text}\n</piece>`;
return task<{ reply: string; edits: { section: number; where: string; original: string; replacement: string; check: string; reason: string }[] }>(
  "seo_fix_final", "reason", piece, userId, prompts("seo_fix.final", SEO_FIX_FINAL), user, fixFinalSchema, 3000,
  async (data, cost, model) => {
    // Keep only edits that can be applied: a known section, and for "replace" a passage that is really there.
    const edits = data.edits.flatMap((e) => {
      const s = secs?.find((x) => x.position === e.section);
      if (!s || !e.replacement.trim()) return [];
      if (e.where === "replace" && (!e.original || !s.content.includes(e.original) || e.original === e.replacement)) return [];
      return [{ ...e, section_id: s.id, heading: s.heading }];
    }).slice(0, 8);
    await logEvent(piece, userId, "seo_fix_final_suggested", { gaps: gaps.length, edits: edits.length });
    return { reply: data.reply, edits, cost_usd: cost, model };
  },
);
}

export async function prepareSeoFix(userId: string, body: AiBody): Promise<Prepared> {
  const piece = await pieceFor(userId, body);
  requireStep(piece, on(piece, "checks.seo") || on(piece, "checks.geo"), "Fixing SEO and GEO gaps");
  const { data: saved } = await admin.from("pieces").select("seo_geo_final").eq("id", piece.id).single();
  const result = saved?.seo_geo_final as { checks: (Gap & { status: string })[] } | null;
  // Issues the writer ignored are left alone.
  const gaps = (result?.checks ?? []).filter((c) => c.status === "improve" && c.fix && !(c as { ignored?: boolean }).ignored);
  if (!gaps.length) throw new UserError("Run the check first. There is nothing to improve yet.");
  const gapText = `<gaps>\n${gaps.map((g) => `- ${g.check} (${g.label}): saw: ${g.evidence || "n/a"} | suggested fix: ${g.fix}`).join("\n")}\n</gaps>`;
  return proposeFinalFix(piece, userId, gaps, gapText, await promptSet(piece.company_id));
}

/** Applies one accepted edit to a section and records that the text now contains AI-suggested wording. No model call. */
export async function applySeoFix(userId: string, body: AiBody) {
  const { piece, section } = await sectionFor(userId, body);
  if (piece.stage === "done") throw new UserError("This piece is signed off. Revise it to change the text.");
  const where = (body.where ?? "");
  const original = (body.original ?? "");
  const replacement = (body.replacement ?? "");
  if (!replacement.trim()) throw new UserError("Nothing to add.");
  let content: string;
  if (where === "replace") {
    if (!original || !section.content.includes(original)) throw new UserError("That passage has changed since the suggestion. Run the fix again.");
    content = section.content.replace(original, () => replacement);
  } else if (where === "start") {
    content = `${replacement.trim()}\n\n${section.content.replace(/^\s+/, "")}`;
  } else if (where === "end") {
    content = `${section.content.replace(/\s+$/, "")}\n\n${replacement.trim()}`;
  } else {
    throw new UserError("Unknown edit.");
  }
  const { error } = await admin.from("piece_sections").update({ content }).eq("id", section.id);
  if (error) throw error;
  await logEvent(piece, userId, "seo_fix_applied", { section: section.id, where, check: (body.check ?? "") });
  return { content };
}

// ---------------------------------------------------------------------------
