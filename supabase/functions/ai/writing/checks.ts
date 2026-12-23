// Checks on the writer's text: grammar, facts and the scope (contract) check.
// Moved out of ai/writing.ts without changes to what the tasks do.

import { UserError } from "../../_shared/cors.ts";
import { admin } from "../../_shared/supabase.ts";
import { approvedItems, sectionTexts, contextFor, on, requireStep, setting, logEvent } from "../../_shared/context.ts";
import { type Prepared } from "../prepared.ts";
import { promptSet } from "../../_shared/prompt-overrides.ts";
import { assemble } from "../../_shared/assemble.ts";
import { isOneSection } from "../../_shared/outline.ts";
import { type AiBody } from "../../_shared/schemas.ts";
import { COMPANY_RULES_NOTE, str, obj, list, pieceFor, sectionFor, task } from "./common.ts";
import { sectionGuide } from "./section.ts";

// Checks on the writer's text
// ---------------------------------------------------------------------------

export const GRAMMAR_SYSTEM = `ROLE
You are a grammar checker, like a conventional spelling and grammar plugin.

WHAT YOU RECEIVE
- <text>: the writer's text.

STEPS
1. Read the text one sentence at a time.
2. For each spelling mistake, grammar mistake or punctuation mistake, write one suggestion.

RULES
- Correct ONLY spelling, grammar and punctuation.
- Never change style, tone, clarity, length or word choice that is already correct.
- Never rewrite a sentence. Never suggest a "better" way to say something.
- If the text is correct, return an empty list.

OUTPUT (for each suggestion)
- original: the few words around the error, copied exactly from the text. It must appear in the text word for word, and be short.
- replacement: the same words with the error fixed.
- reason: a few words, such as "missing comma" or "spelling".

EXAMPLE
original: "their going to launch"   replacement: "they're going to launch"   reason: "their / they're"`;

const grammarSchema = obj({ suggestions: list(obj({ original: str, replacement: str, reason: str })) });

export async function prepareGrammar(userId: string, body: AiBody): Promise<Prepared> {
  const { piece, section } = await sectionFor(userId, body);
  requireStep(piece, on(piece, "checks.grammar"), "The grammar check");
  const text = (body.text ?? section.content).trim();
  if (!text) throw new UserError("Write something first.");
  return task<{ suggestions: { original: string; replacement: string; reason: string }[] }>("grammar_check", "extract",
    piece, userId, (await promptSet(piece.company_id))("grammar", GRAMMAR_SYSTEM), `<text>\n${text}\n</text>`, grammarSchema, 800, async (data, cost, model) => {
      const suggestions = data.suggestions.filter((s) => s.original && s.original !== s.replacement && text.includes(s.original));
      // Remember which revision of the text was checked, so the tick goes away on the next edit.
      // A check of text that wasn't saved yet can't be tied to a revision, so it isn't recorded.
      if (text === section.content.trim()) {
        await admin.from("piece_sections").update({
          grammar_check: { checked_at: new Date().toISOString(), rev: section.content_rev, found: suggestions.length },
        }).eq("id", section.id);
      }
      return { suggestions, cost_usd: cost, model };
    });
}

export const FACT_SYSTEM = `ROLE
You check a section a writer wrote against the research they approved. You do not edit the text.

WHAT YOU RECEIVE
- <section_research> (or <approved_research>): numbered approved items, [1], [2], and so on.
- <written_section>: the writer's text.

STEPS
1. Go through the written section sentence by sentence.
2. Pick out each sentence that states a number, date, name, ranking or other factual claim.
3. For each one, look for an approved item that supports it.
   - Found and it matches: say nothing.
   - Found but the text gets it wrong (wrong figure, year, scope or attribution): flag it as "mismatch".
   - Not found in any approved item: flag it as "unsupported".

RULES
- Opinions, arguments and the writer's own experience are fine. Don't flag them.
- Judge only against the approved items. Do not use your own knowledge to decide what is true.
- If everything checks out, return an empty list.

OUTPUT (for each flag)
- sentence: the sentence copied exactly from the written section.
- kind: "unsupported" or "mismatch".
- issue: one plain sentence saying what is wrong. For a mismatch, say what the item says.
- item: the item number for a mismatch. Use 0 for "unsupported".`;

const factSchema = obj({
  flags: list(obj({ sentence: str, kind: { type: "string", enum: ["unsupported", "mismatch"] }, issue: str, item: { type: "integer" } })),
});

export async function prepareFacts(userId: string, body: AiBody): Promise<Prepared> {
  const { piece, section } = await sectionFor(userId, body);
  requireStep(piece, on(piece, "checks.fact"), "The fact check");
  if (!section.content.trim()) throw new UserError("Write the section first.");
  // Single-section formats check against piece research; others against the section's.
  const single = isOneSection(setting<string>(piece, "outline.mode")) || !on(piece, "sections.research");
  const items = await approvedItems(piece.id, single ? undefined : section.id);
  const context = await contextFor(piece, [single ? "piece_items" : "section_items"], section);
  const user = `${context}\n\n<written_section>\n${section.content}\n</written_section>`;
  return task<{ flags: { sentence: string; kind: string; issue: string; item: number }[] }>("fact_check", "reason", piece,
    userId, (await promptSet(piece.company_id))("fact", FACT_SYSTEM), user, factSchema, 1000, async (data, cost, model) => {
      const result = {
        checked_at: new Date().toISOString(),
        rev: section.content_rev,
        flags: data.flags.map((f) => ({ ...f, item_id: items.find((i) => i.n === f.item)?.id ?? null })),
      };
      await admin.from("piece_sections").update({ fact_check: result }).eq("id", section.id);
      await logEvent(piece, userId, "fact_check_run", { section: section.id, flags: result.flags.length });
      return { ...result, cost_usd: cost, model };
    });
}

export const PROSE_SYSTEM = `ROLE
You check whether a section reads as developed prose or as planning notes. You suggest small edits, and the writer accepts or ignores each one. There is no score.

WHAT YOU RECEIVE
- <talking_points> or <brief>: the notes the section was planned from.
- <section_research> (or <approved_research>): numbered approved items.
- <core_voice>, <format_profile>, <voice_memory>: how the company writes.
- <written_section>: the text to check.

WHAT TO FLAG
- "fragment": a line in a paragraph or list item that is not a full sentence and reads as clipped.
- "copied_note": a sentence that follows a note's wording closely, or takes over its figure of speech. A few swapped words do not make it new, and a full, correct sentence can still be a copied note. Shared names, figures, quotes and fixed terms do not count.
- "unexplained": a main point that is stated without saying why it matters to the reader or what follows from it, when the text around it does not make that plain. Saying the point again in other words is not a reason.
- "jump": two neighbouring sentences or paragraphs with no clear link, a part under a new heading that does not pick up from what came before, or a run of short, flat statements that reads as a list of notes.

DO NOT FLAG
- Headings, table cells, code, quotes, and the words of a bold label.
- Short lines that are clear and deliberate.
- Anything the company's voice, voice memory or format profile asks for.
- Grammar, facts, tone, length, or a sentence you would only word differently.

STEPS
1. Read the whole section first, as its reader would.
2. Take the notes one by one. Find the sentence that covers each note and compare the two for "copied_note".
3. Read each paragraph against the one before it for "jump", and each main point for "unexplained".
4. Keep the passages that most hurt the reading. Flag at most 8, one kind each. Flag each problem once.
5. For each, write the smallest edit that fixes it, in the company's voice.

OUTPUT (for each flag)
- kind: "fragment", "copied_note", "unexplained" or "jump".
- original: the passage to replace, copied EXACTLY from <written_section>, Markdown marks included, and long enough to appear only once.
- issue: one plain sentence saying what is wrong.
- replacement: the new passage, in Markdown. Keep every fact, figure, name and link. Use only facts that are in the text or the research. If the fix needs a reason that is in neither the text, the notes nor the research, leave this empty and end "issue" with one question to the writer.

For a "copied_note", the replacement says the idea afresh; it does not only swap words.

If the section still reads well after steps 2 and 3, return an empty list.`;

export const PROSE_KINDS = ["fragment", "copied_note", "unexplained", "jump"] as const;
export type ProseKind = typeof PROSE_KINDS[number];
export interface ProseFlag { kind: ProseKind; original: string; issue: string; replacement: string }

const proseSchema = obj({
  flags: list(obj({ kind: { type: "string", enum: [...PROSE_KINDS] }, original: str, issue: str, replacement: str })),
});

/** Keeps the flags that can be shown and applied: the passage is in the text exactly once, the edit changes it, and no two overlap. */
export function usableProseFlags(raw: ProseFlag[], text: string): ProseFlag[] {
  const kept: { at: number; end: number; flag: ProseFlag }[] = [];
  for (const f of raw) {
    const at = f.original.trim() ? text.indexOf(f.original) : -1;
    if (at < 0 || text.indexOf(f.original, at + 1) >= 0) continue;
    if (!f.issue.trim() || f.original === f.replacement) continue;
    const end = at + f.original.length;
    if (kept.some((k) => at < k.end && k.at < end)) continue;
    kept.push({ at, end, flag: { kind: f.kind, original: f.original, issue: f.issue.trim(), replacement: f.replacement.trim() ? f.replacement : "" } });
    if (kept.length === 8) break;
  }
  return kept.sort((a, b) => a.at - b.at).map((k) => k.flag);
}

export async function prepareProse(userId: string, body: AiBody): Promise<Prepared> {
  const { piece, section } = await sectionFor(userId, body);
  // A workflow saved before this check existed has no switch for it, which counts as on (as in the web app).
  requireStep(piece, setting<boolean | undefined>(piece, "checks.prose") !== false, "The Reads well check");
  if (!section.content.trim()) throw new UserError("Write the section first.");
  // The notes cite research by the numbers the draft used, so the same items are sent (as in prepareDraft).
  const single = isOneSection(setting<string>(piece, "outline.mode"));
  const context = await contextFor(piece, [single ? "piece_items" : "section_items", "core_voice", "format_profile", "voice_memory"], section);
  const { guide } = await sectionGuide(piece, section);
  const user = `${context}\n\n${guide}\n\n<written_section>\n${section.content}\n</written_section>`;
  return task<{ flags: ProseFlag[] }>("prose_check", "reason", piece, userId,
    (await promptSet(piece.company_id))("prose", PROSE_SYSTEM) + `\n\n${COMPANY_RULES_NOTE}`, user, proseSchema, 1500, async (data, cost, model) => {
      const result = { checked_at: new Date().toISOString(), rev: section.content_rev, flags: usableProseFlags(data.flags, section.content) };
      const { error } = await admin.from("piece_sections").update({ prose_check: result }).eq("id", section.id);
      if (error) throw error;
      await logEvent(piece, userId, "prose_check_run", { section: section.id, flags: result.flags.length, dropped: data.flags.length - result.flags.length });
      return { ...result, cost_usd: cost, model };
    });
}

export const CONTRACT_CHECK_SYSTEM = `ROLE
You check written text against a reader contract. There is no score.

WHAT YOU RECEIVE
- <reader_contract>: the core question and a numbered list of expectations.
- <text>: the text to check.

STEPS
For EACH numbered expectation, in order:
1. Search the text for what delivers it.
2. Decide the status:
   - "met": the text fully delivers it.
   - "partly": the text delivers some of it.
   - "missing": the text does not deliver it.
3. Fill in the evidence and the gap as described below.

RULES
- Judge only what the text actually says, not what it might mean or what the writer probably intended.
- Return one result for every expectation, using its number.

OUTPUT (for each expectation)
- expectation: its number.
- status: "met", "partly" or "missing".
- evidence: for met and partly, the shortest passage from the text that shows it, copied exactly. For missing, an empty string.
- gap: for partly and missing, one plain sentence saying what is missing. For met, an empty string.`;

const contractCheckSchema = obj({
  results: list(obj({ expectation: { type: "integer" }, status: { type: "string", enum: ["met", "partly", "missing"] }, evidence: str, gap: str })),
});

export async function prepareContractCheck(userId: string, body: AiBody): Promise<Prepared> {
  const sectionId = body.section_id ?? null;
  const { piece, section } = sectionId
    ? await sectionFor(userId, body)
    : { piece: await pieceFor(userId, body), section: null };
  requireStep(piece, on(piece, "checks.contract") && setting<string>(piece, "contract.mode") !== "off", "The contract check");
  const { data: c } = await admin.from("piece_contracts").select("core_question, expectations").eq("piece_id", piece.id).single();
  const all = (c?.expectations ?? []) as { id: string; text: string }[];
  const owed = section ? all.filter((e) => section.expectation_ids.includes(e.id)) : all;
  if (!owed.length) throw new UserError(section ? "This section doesn't owe any expectations. Assign some in the outline." : "The contract is empty.");

  let text: string;
  if (section) {
    if (!section.content.trim()) throw new UserError("Write the section first.");
    text = assemble([section]);
  } else {
    const { data: secs } = await sectionTexts(piece.id, "heading, content");
    text = assemble(secs ?? []);
    if (!text.trim()) throw new UserError("Nothing written yet.");
  }
  const user = `<reader_contract>
Core question: ${c?.core_question}
${owed.map((e, i) => `${i + 1}. ${e.text}`).join("\n")}
</reader_contract>

<text>
${text}
</text>`;
  return task<{ results: { expectation: number; status: string; evidence: string; gap: string }[] }>("contract_check", "reason",
    piece, userId, (await promptSet(piece.company_id))("contract_check", CONTRACT_CHECK_SYSTEM), user, contractCheckSchema, 1200, async (data, cost, model) => {
      const result = {
        checked_at: new Date().toISOString(),
        rev: section?.content_rev ?? null,
        results: owed.map((e, i) => {
          const r = data.results.find((x) => x.expectation === i + 1);
          return { expectation_id: e.id, text: e.text, status: r?.status ?? "missing", evidence: r?.evidence ?? "", gap: r?.gap ?? "Not assessed." };
        }),
      };
      if (section) await admin.from("piece_sections").update({ contract_check: result }).eq("id", section.id);
      else await admin.from("pieces").update({ final_check: result }).eq("id", piece.id);
      await logEvent(piece, userId, section ? "section_contract_check" : "final_contract_check", {
        section: section?.id ?? null,
        met: result.results.filter((r) => r.status === "met").length,
        total: result.results.length,
      });
      return { ...result, cost_usd: cost, model };
    });
}

// ---------------------------------------------------------------------------
