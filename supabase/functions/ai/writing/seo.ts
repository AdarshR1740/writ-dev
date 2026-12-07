// SEO and GEO: the checks, fixing the gaps with AI, and checking again after a fix.
// Moved out of ai/writing.ts without changes to what the tasks do.

import { UserError } from "../../_shared/cors.ts";
import { admin } from "../../_shared/supabase.ts";
import { type OutlineRowDb, type Piece, sectionTexts, contextFor, on, requireStep, logEvent } from "../../_shared/context.ts";
import { type Prepared } from "../prepared.ts";
import { type PromptSet, promptSet } from "../../_shared/prompt-overrides.ts";
import { assemble, outlinePrefix } from "../../_shared/assemble.ts";
import { type OutlineChange, applyOutlineChanges } from "../../_shared/outline.ts";
import { type AiBody } from "../../_shared/schemas.ts";
import { str, obj, list, pieceFor, sectionFor, task } from "./common.ts";
import { blockSchema } from "./outline.ts";

// SEO and GEO checks (outline and finished piece). Based on common SEO/GEO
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

export const SEO_GEO_CHECKS = {
  outline: `Checks for an OUTLINE (judge the plan, not prose):

SEO
- intent: the outline's shape serves the search intent of the primary keyword.
- title: the working title states the topic plainly with the primary keyword near the start, in about 60 characters or fewer.
- headings: every section heading is descriptive and specific to its sub-topic; no generic placeholders such as "Introduction", "The current landscape", "Key considerations" or "Conclusion".
- answer_first: the first section delivers the core answer instead of background.
- questions: the questions people ask (from the search landscape) are covered by a section, or deliberately left out for a reason that fits the contract.
- coverage_gap: the outline covers at least one thing ranking pages skip or get wrong.

GEO
- extractable_sections: sections are planned so each can open with a short, standalone answer.
- structure: comparisons are planned as tables and procedures as numbered steps where the content calls for it.
- first_party: at least one section is built on the company's own insight or data.`,
  final: `Checks for the FINISHED PIECE:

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

Also write a meta title (60 characters or fewer, primary keyword near the start) and a meta description (140 to 155 characters, plain value statement with the keyword once).`,
};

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
  const scope = body.scope === "final" ? "final" : "outline";
  const areas = scope === "outline"
    ? (on(piece, "outline.seo_geo_check") ? ["seo", "geo"] : [])
    : [...(on(piece, "checks.seo") ? ["seo"] : []), ...(on(piece, "checks.geo") ? ["geo"] : [])];
  requireStep(piece, areas.length > 0, scope === "outline" ? "The outline SEO/GEO check" : "The SEO/GEO check");
  const { data: serp } = await admin.from("research_items").select("statement").eq("piece_id", piece.id)
    .eq("source_type", "serp").eq("status", "approved");
  const landscape = (serp ?? []).map((r) => `- ${r.statement}`).join("\n") || "(no search-landscape items were approved)";
  let subject: string;
  if (scope === "outline") {
    const { data: secs } = await admin.from("piece_sections").select("position, heading, purpose").eq("piece_id", piece.id)
      .order("position");
    if (!secs?.length) throw new UserError("Save an outline first.");
    subject = `<outline>\n${secs.map((x) => `${x.position}. ${x.heading} (${x.purpose})`).join("\n")}\n</outline>`;
  } else {
    const { data: secs } = await sectionTexts(piece.id, "heading, content");
    const text = assemble(secs ?? []);
    if (!text.trim()) throw new UserError("Nothing written yet.");
    subject = `<piece>\n# ${piece.title}\n\n${text}\n</piece>`;
  }
  // Wiring: brief (keyword), contract, search landscape, and the outline or piece. No voice.
  const context = await contextFor(piece, ["brief", "contract"]);
  const user = `${context}\n\n<search_landscape>\n${landscape}\n</search_landscape>\n\n${subject}`;
  const prompts = await promptSet(piece.company_id);
  const system = `${prompts("seo.base", SEO_GEO_BASE)}\n\n${prompts(`seo.${scope}`, SEO_GEO_CHECKS[scope])}${
    areas.length === 1 ? `\n\nThis format only uses the ${areas[0].toUpperCase()} checks: return only those.` : ""}`;
  const schema = scope === "final"
    ? obj({ checks: list(checkItem), meta_title: str, meta_description: str })
    : obj({ checks: list(checkItem) });
  return task<{ checks: Record<string, string>[]; meta_title?: string; meta_description?: string }>(
    "seo_geo_check", "reason", piece, userId, system, user, schema, 1800, async (data, cost, model) => {
      const result = { checked_at: new Date().toISOString(), ...data, checks: data.checks.filter((c) => areas.includes(c.area)) };
      const { error } = await admin.from("pieces").update(scope === "final" ? { seo_geo_final: result } : { seo_geo_outline: result })
        .eq("id", piece.id);
      if (error) throw error;
      await logEvent(piece, userId, `seo_geo_${scope}_check`, {
        improve: data.checks.filter((c) => c.status === "improve").length,
      });
      return { ...result, cost_usd: cost, model };
    },
  );
}

// ---------------------------------------------------------------------------
// Fixing SEO and GEO gaps with AI
// ---------------------------------------------------------------------------

export const SEO_FIX_OUTLINE = `ROLE
You improve an article outline so that it fixes the gaps a search (SEO) and answer-engine (GEO) review found. You make small changes to the plan. You never rewrite it and you never delete anything.

WHAT YOU RECEIVE
- <brief>, <reader_contract>: the subject, the primary keyword and the numbered expectations the piece owes.
- <search_landscape>: what ranking pages cover and skip, and what people ask.
- <gaps>: the review's "improve" items. Each has a check name, what the reviewer saw, and a suggested fix.
- <outline>: the current sections, numbered, each with its purpose, the contract expectations it serves, and its planned blocks (numbered within the section).

STEPS
1. Read each gap. Decide which section or sections it affects.
2. Address EVERY gap that a change to the outline or the working title can fix. Do not stop after a few. When a gap says "each section" or "every section", give each section that lacks the thing its own change.
3. For each gap, make the smallest change that fixes it, as one or more entries in "changes".
4. Leave every section and block that no gap needs exactly as it is.

CHANGES (use exactly these words for "kind"; sections and blocks are numbered as in <outline>)
- edit_title: change the working title. "heading" is the new title, written out in full. Use it for a title gap, keeping the topic and putting the primary keyword near the start; keep it within the length the gap names.
- edit_section: reword section "position". "heading" and "purpose" are the new text (leave one empty to keep it). "expectations" lists contract expectation numbers the section should ALSO serve.
- add_section: a new section, placed just after section "after" (0 = first), with "heading", "purpose", "expectations" and its "blocks".
- move_section: move section "position" to just after section "after" (0 = first).
- add_block: add the "blocks" to section "position". "index" is where the first one goes (1 = first), or 0 for the end.
- edit_block: change block number "index" of section "position" into the one block in "blocks".

EVERY CHANGE HAS ALL FIELDS
Use 0 for numbers, "" for text and [] for lists that a kind doesn't use. "check" is the check name of the gap the change fixes.

RULES
- Never delete a section, a block or a contract expectation. Reordering is allowed when a gap needs it, for example putting the direct answer first.
- At most 12 changes. A gap that neither the outline nor the title can fix gets none; say so in "reply".
- Headings stay specific to the sub-topic. Never "Introduction", "Overview" or "Conclusion".
- Never suggest keyword stuffing, repeating the keyword, or padding.
- A meta title or meta description gap is dealt with in "reply" as a suggestion; the outline has neither.
- Block types are: answer, paragraph, bullets, steps, table, example, data, subheading, faq, quote, takeaway. Each block has a one-line "note" saying what goes in it for this section.
- Do not invent facts, customers or figures.

OUTPUT
- reply: 1 to 3 sentences saying what you changed and which gaps it fixes, and what you could not fix in the outline.
- changes: the list of changes.`;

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

/** Added to the outline fix prompt when the outline has sub-headings (H3). */
export const SEO_FIX_LEVELS_NOTE = `SUB-HEADINGS
Lines marked (sub-heading) sit under the main heading above them. You may edit a sub-heading's heading or purpose, or add blocks to it, but never move one. A section you add is always a main heading: use "after" to say which section it follows, and it is placed after that main heading's last sub-heading. Contract expectations belong to main headings only.`;

const OUTLINE_CHANGE_KINDS = ["edit_title", "edit_section", "add_section", "move_section", "add_block", "edit_block"] as const;
const fixOutlineSchema = obj({
  reply: str,
  changes: list(obj({
    kind: { type: "string", enum: [...OUTLINE_CHANGE_KINDS] },
    position: { type: "integer" },
    after: { type: "integer" },
    index: { type: "integer" },
    heading: str,
    purpose: str,
    expectations: list({ type: "integer" }),
    blocks: list(blockSchema),
    check: str,
  })),
});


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

/** Asks for small changes to the outline that close the flagged SEO and GEO gaps. */
async function proposeOutlineFix(piece: Piece, userId: string, gaps: SavedGap[], gapText: string, prompts: PromptSet): Promise<Prepared> {
  if (piece.stage !== "outline") throw new UserError("The outline can be improved while it is open.");
  const { data: secs } = await sectionTexts<OutlineRowDb>(piece.id, "position, heading, purpose, expectation_ids, structure, depth");
  if (!secs?.length) throw new UserError("Save an outline first.");
  const { data: c } = await admin.from("piece_contracts").select("expectations").eq("piece_id", piece.id).single();
  const expectations = (c?.expectations ?? []) as { id: string }[];
  const { data: serp } = await admin.from("research_items").select("statement").eq("piece_id", piece.id)
    .eq("source_type", "serp").eq("status", "approved");
  const landscape = (serp ?? []).map((r) => `- ${r.statement}`).join("\n") || "(none)";
  const context = await contextFor(piece, ["brief", "contract"]);
  const numbersOf = (s: { expectation_ids?: unknown }) =>
    ((s.expectation_ids ?? []) as string[]).map((id) => expectations.findIndex((e) => e.id === id) + 1).filter((n) => n > 0);
  const blocksOf = (s: { structure?: unknown }) => (Array.isArray(s.structure) ? s.structure : []) as { type: string; note: string }[];
  // Blocks are numbered within their section so the AI can point at one.
  const outline = secs.map((s) =>
    `${outlinePrefix(s, s.position)}${s.heading} (${s.purpose})${blocksOf(s).map((b, i) => `\n   ${i + 1}. ${b.type}: ${b.note}`).join("")}\n   serves expectations: ${numbersOf(s).join(", ") || "none"}`,
  ).join("\n");
  const user = `${context}\n\n<search_landscape>\n${landscape}\n</search_landscape>\n\n${gapText}\n\n<outline>\n${outline}\n</outline>`;
  return task<{ reply: string; changes: OutlineChange[] }>(
    "seo_fix_outline", "reason", piece, userId,
    prompts("seo_fix.outline", SEO_FIX_OUTLINE) + (secs.some((s) => s.level === 3) ? `\n\n${SEO_FIX_LEVELS_NOTE}` : ""), user, fixOutlineSchema, 3000,
    async (data, cost, model) => {
      // The AI proposes small changes; they are applied here, and nothing in the outline can be removed by them.
      const { rows, title, summary } = applyOutlineChanges(
        secs.map((s) => ({ position: s.position, heading: s.heading, purpose: s.purpose, expectations: numbersOf(s), blocks: blocksOf(s), level: s.level, depth: s.depth })),
        expectations.length,
        data.changes,
        piece.title,
      );
      await logEvent(piece, userId, "seo_fix_outline_suggested", { gaps: gaps.length, ...summary, title: title !== null });
      return {
        reply: data.reply,
        summary,
        // A new working title, when the fix changes it. The screen applies it (and can undo it).
        ...(title !== null ? { title } : {}),
        sections: rows.map((r) => ({ heading: r.heading, purpose: r.purpose, expectations: r.expectations, blocks: r.blocks, level: r.level, depth: r.depth })),
        cost_usd: cost,
        model,
      };
    },
  );
}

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
  const scope = body.scope === "final" ? "final" : "outline";
  requireStep(piece, scope === "outline" ? on(piece, "outline.seo_geo_check") : on(piece, "checks.seo") || on(piece, "checks.geo"),
    "Fixing SEO and GEO gaps");
  const { data: saved } = await admin.from("pieces").select("seo_geo_outline, seo_geo_final").eq("id", piece.id).single();
  const result = (scope === "outline" ? saved?.seo_geo_outline : saved?.seo_geo_final) as { checks: (Gap & { status: string })[] } | null;
  // Issues the writer ignored are left alone.
  const gaps = (result?.checks ?? []).filter((c) => c.status === "improve" && c.fix && !(c as { ignored?: boolean }).ignored);
  if (!gaps.length) throw new UserError("Run the check first. There is nothing to improve yet.");
  const gapText = `<gaps>\n${gaps.map((g) => `- ${g.check} (${g.label}): saw: ${g.evidence || "n/a"} | suggested fix: ${g.fix}`).join("\n")}\n</gaps>`;
  const prompts = await promptSet(piece.company_id);

  return scope === "outline"
    ? proposeOutlineFix(piece, userId, gaps, gapText, prompts)
    : proposeFinalFix(piece, userId, gaps, gapText, prompts);
}

// ---------------------------------------------------------------------------
// After a fix: only the flagged issues are checked again
// ---------------------------------------------------------------------------

export const SEO_VERIFY_SYSTEM = `ROLE
You check whether changes to an article outline fixed the issues a search (SEO) and answer-engine (GEO) review flagged. You do not look for new issues.

WHAT YOU RECEIVE
- <brief>, <reader_contract>: the subject, the primary keyword and the expectations the piece owes.
- <search_landscape>: what ranking pages cover and skip, and what people ask.
- <outline>: the outline as it is now, with each section's purpose and planned blocks.
- <issues_to_check>: the issues flagged earlier. Each has a check name, what the reviewer saw, and the suggested fix.

STEPS
For each issue, decide from the outline as it is now whether the issue is closed. Closed means the outline now does what the suggested fix asked, or something equivalent.

RULES
- Judge only the listed issues. Never add an issue and never raise anything else.
- Never suggest keyword density, repeating the keyword or padding.
- When unsure, answer "open": an issue is closed only when the outline clearly addresses it.
- "reason" is one short plain sentence for the writer, pointing at the part of the outline you looked at.
- Return one result for every issue, with its exact check name.

OUTPUT
- results: a list. Each has "check" (the check name), "closed" (true or false) and "reason".`;

const seoVerifySchema = obj({ results: list(obj({ check: str, closed: { type: "boolean" }, reason: str })) });

export async function prepareSeoVerify(userId: string, body: AiBody): Promise<Prepared> {
  const piece = await pieceFor(userId, body);
  requireStep(piece, on(piece, "outline.seo_geo_check"), "The outline SEO/GEO check");
  if (piece.stage !== "outline") throw new UserError("The outline can be checked while it is open.");
  const { data: saved } = await admin.from("pieces").select("seo_geo_outline").eq("id", piece.id).single();
  const result = saved?.seo_geo_outline as { checks: (Gap & { status: string })[] } | null;
  const flagged = (result?.checks ?? []).filter((c) => c.status === "improve" && !(c as { ignored?: boolean }).ignored);
  if (!flagged.length) throw new UserError("Nothing is flagged.");
  const { data: secs } = await sectionTexts<OutlineRowDb>(piece.id, "position, heading, purpose, structure");
  if (!secs?.length) throw new UserError("Save an outline first.");
  const { data: serp } = await admin.from("research_items").select("statement").eq("piece_id", piece.id)
    .eq("source_type", "serp").eq("status", "approved");
  const landscape = (serp ?? []).map((r) => `- ${r.statement}`).join("\n") || "(none)";
  const context = await contextFor(piece, ["brief", "contract"]);
  const outline = secs.map((s) => {
    const blocks = (Array.isArray(s.structure) ? s.structure : []) as { type: string; note: string }[];
    return `${outlinePrefix(s, s.position)}${s.heading} (${s.purpose})${blocks.map((b) => `\n   - ${b.type}: ${b.note}`).join("")}`;
  }).join("\n");
  const issues = flagged.map((g) => `- ${g.check} (${g.label}): saw: ${g.evidence || "n/a"} | suggested fix: ${g.fix}`).join("\n");
  const user = `${context}\n\n<search_landscape>\n${landscape}\n</search_landscape>\n\n<outline>\n${outline}\n</outline>\n\n<issues_to_check>\n${issues}\n</issues_to_check>`;
  const prompts = await promptSet(piece.company_id);
  return task<{ results: { check: string; closed: boolean; reason: string }[] }>(
    "seo_geo_verify", "reason", piece, userId, prompts("seo.verify", SEO_VERIFY_SYSTEM), user, seoVerifySchema, 1500,
    async (data, cost, model) => {
      const byCheck = new Map<string, { closed: boolean; reason: string }>();
      for (const r of data.results) {
        if (flagged.some((f) => f.check === r.check) && !byCheck.has(r.check)) byCheck.set(r.check, { closed: r.closed === true, reason: r.reason.trim() });
      }
      // Read the saved result again, then update only the flagged checks: closed ones become "fine", open ones keep the reason.
      const { data: fresh } = await admin.from("pieces").select("seo_geo_outline").eq("id", piece.id).single();
      const cur = fresh?.seo_geo_outline as ({ checks: (Gap & { status: string })[] } & Record<string, unknown>) | null;
      if (!cur) throw new UserError("The saved check is gone. Run it again.");
      const checks = cur.checks.map((c) => {
        const r = byCheck.get(c.check);
        if (!r || c.status !== "improve") return c;
        return r.closed ? { ...c, status: "fine", evidence: r.reason, fix: "" } : { ...c, evidence: r.reason };
      });
      const { error } = await admin.from("pieces").update({ seo_geo_outline: { ...cur, checks, verified_at: new Date().toISOString() } }).eq("id", piece.id);
      if (error) throw error;
      const closed = [...byCheck.values()].filter((r) => r.closed).length;
      await logEvent(piece, userId, "seo_geo_outline_verified", { closed, open: byCheck.size - closed });
      return { closed, open: byCheck.size - closed, cost_usd: cost, model };
    },
  );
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
