// The outline: the conversation, building it in one go, and planning what goes under each heading.
// Moved out of ai/writing.ts without changes to what the tasks do.

import { UserError } from "../../_shared/cors.ts";
import { admin } from "../../_shared/supabase.ts";
import { type OutlineRowDb, type Piece, sectionTexts, contextFor, requireStep, setting, logEvent } from "../../_shared/context.ts";
import { type Prepared } from "../prepared.ts";
import { promptSet } from "../../_shared/prompt-overrides.ts";
import { outlinePrefix } from "../../_shared/assemble.ts";
import { BLOCK_TYPES, cleanBlocks, isOneSection, normaliseLevels } from "../../_shared/outline.ts";
import { type AiBody } from "../../_shared/schemas.ts";
import { type ThreadRow, describeThread, wantsWeb, webBlock, webLookup } from "../chat.ts";
import { COMPANY_RULES_NOTE, str, obj, list, pieceFor, task } from "./common.ts";

// Outline (conversation, like the contract)
// ---------------------------------------------------------------------------

export const OUTLINE_SYSTEM = `ROLE
You are a writer outlining one piece of B2B content.

WHAT YOU RECEIVE
- <brief>, <reader_contract>: the subject and the numbered expectations the piece owes the reader.
- <approved_research>: numbered items.
- <search_background> (sometimes): what others cover on this subject and what people ask.
- <format_profile> (sometimes): how pieces in this format are usually organised.
- <core_voice>, <voice_memory> (sometimes): how the company writes. Use them for headings and structure.
- <current_outline> and <conversation>: the outline now, and what the writer and you have said, including earlier suggestions and anything found on the web.
- <web_findings> (sometimes): what a web lookup found for the writer's last message.

STEPS
1. Choose the shape from the reader's intent:
   - "what are X": the list up front, then one section per item
   - "how to": steps in order
   - "should I": a decision framework
2. Write the sections in a sensible order. Each section gets a heading and one line of direction.
3. For each section, list the numbers of the contract expectations it serves.
4. Check that every contract expectation is served by at least one section. If one is not, add or change a section, or say in "reply" that it is uncovered.
5. If the writer sent a message, apply it and keep the parts they didn't mention.

RULES
- Headings are specific to the sub-topic. Never use "Introduction", "Overview" or "Conclusion".
- Use the format profile for structure and headings (how pieces open, are organised and are headed). Do not copy sentences from it.
- Use as few sections as serve every expectation, usually 4 to 8.
- Use <web_findings> when they are given, and name the sites in plain words in "reply". Never state a fact from the web that is not in them. If the writer asked you to look something up and there are no findings, say the lookup did not run and ask them to tick "Search the web" under the message box and send it again. Do not pretend the web is unavailable.
- Build on earlier suggestions and the writer's changes instead of starting over.

OUTPUT (both fields are required)
- reply: 1 to 3 sentences to the writer: what you changed and why, or one question.
- sections: the FULL outline. Each section has "heading", "purpose" (its line of direction) and "expectations" (a list of contract expectation numbers).`;

/**
 * Added to both outline prompts, also when the company has its own version of them: a direction says what the section does for
 * the reader. The form, the length and the wording are decided when the section is written.
 */
export const OUTLINE_DIRECTION_NOTE = `THE LINE OF DIRECTION
"purpose" is the section's line of direction: one line that says what the section does for the reader, such as what they understand, decide or can do after it.
  Direction: "Helps an operations lead judge whether weekly planning is worth the extra meetings."
  Not a direction: "Open with the answer, then a table of costs, about 300 words."
- Never plan the form ("a table", "numbered steps", "a list"), the length, or how the section opens ("open with the answer"). That is decided when the section is written.
- Never write finished wording that could be pasted into the piece.
<search_background>, when it is given, is only background on what others cover and what people ask. It is never a list of sections to copy, and never a rule to follow.`;

/** Added to the outline conversation prompt in a template format, in place of the note on sub-headings. */
export const OUTLINE_TEMPLATE_CHAT_NOTE = `THIS FORMAT HAS SET HEADINGS
Keep the headings of the current outline as they are, in their order: the same words, none added and none removed. This replaces steps 1 and 4 and the usual number of sections. Change, add, move or remove one only when the writer asks for that. When a contract expectation fits none of the headings, leave it uncovered and name it in "reply". When the outline is empty, use the format's usual headings given there.
This format has no sub-headings: never suggest one, also when the writer asks. Say so in "reply" instead.`;

/** Added to the outline-building prompt in a template format: the headings are given, and only their directions are written. */
export const OUTLINE_BUILD_TEMPLATE_NOTE = `THIS FORMAT HAS SET HEADINGS
<headings> lists this piece's headings, numbered and in order. They are fixed: do not rename, reorder, add or remove one. This replaces every instruction above about choosing the shape, the headings and the number of sections.
Return one entry for each heading:
- number: the heading's number in <headings>.
- purpose: its line of direction.
- expectations: the numbers of the contract expectations it serves.
A contract expectation that fits none of the headings is left out. Do not force it into one.`;

/**
 * Added to the outline conversation prompt: sub-headings (H3) under main headings. Always added, so a company's own saved
 * prompt gets it too.
 */
export const OUTLINE_LEVELS_NOTE = `SUB-HEADINGS
Every section also has "level". Level 2 is a main heading. Level 3 is a sub-heading (H3) that sits under the main heading above it.
- Keep the sub-headings the current outline already has, in place, unless the writer asks for a change.
- Add sub-headings only where a main heading is made of parallel items that the reader will want covered one by one (for example each tool, technology or step). Do not split a section that has one thing to say. Most sections have none.
- A sub-heading owes no contract expectations: leave its "expectations" empty and give them to its main heading. The first section is always a main heading.`;


const outlineSchema = obj({
  reply: str,
  sections: list(obj({
    heading: str, purpose: str, expectations: list({ type: "integer" }),
    level: { type: "integer" },
  })),
});
/** The same for a template format, which has no sub-headings. */
const templateSuggestSchema = obj({ reply: str, sections: list(obj({ heading: str, purpose: str, expectations: list({ type: "integer" }) })) });

async function threadId(piece: Piece, subject: "outline"): Promise<string> {
  const { data } = await admin.from("threads").select("id").eq("piece_id", piece.id).eq("subject", subject).maybeSingle();
  if (data) return data.id;
  const { data: created, error } = await admin.from("threads")
    .insert({ company_id: piece.company_id, piece_id: piece.id, subject }).select("id").single();
  if (error) throw error;
  return created.id;
}

export async function prepareOutline(userId: string, body: AiBody): Promise<Prepared> {
  const piece = await pieceFor(userId, body);
  const mode = setting<string>(piece, "outline.mode");
  requireStep(piece, !isOneSection(mode), "Outline suggestions");
  const free = mode === "free";
  if (piece.stage !== "outline") throw new UserError("The outline can be suggested once research is finished.");
  const retry = body.retry === true;
  const message = retry ? "" : (body.message ?? "").trim();
  const thread = await threadId(piece, "outline");
  const { data: all } = await admin.from("thread_messages").select("id, role, content, payload").eq("thread_id", thread)
    .order("created_at");
  // Retrying drops the last AI reply and answers the writer's last message again.
  const lastAi = retry && all?.length && all[all.length - 1].role === "ai" ? all[all.length - 1] : null;
  const history = ((lastAi ? all!.slice(0, -1) : all) ?? []) as ThreadRow[];
  const askedFor = message || (retry ? [...history].reverse().find((m) => m.role === "writer")?.content ?? "" : "");
  // A lookup runs when the writer ticked "Search the web", asked for one in words, or the reply being retried had one.
  const lookup = askedFor !== "" && (body.web === true || wantsWeb(askedFor) || Boolean((lastAi?.payload as { web?: unknown } | null)?.web));
  const { data: current } = await sectionTexts<OutlineRowDb>(piece.id, "position, heading, purpose");
  // Wiring: brief, contract, approved research, search background, core voice, format profile, voice memory (for headings and structure).
  const context = await contextFor(piece, ["brief", "contract", "piece_items", "search_background", "core_voice", "format_profile", "voice_memory"]);
  const convo = describeThread(history, message ? { role: "writer", content: message } : undefined);
  const user = `${context}

<current_outline>
${(current ?? []).map((s) => `${outlinePrefix(s, s.position)}${s.heading} (${s.purpose})`).join("\n")
    || (free ? "(empty)" : `(empty. This format's usual headings: ${templateHeadings(piece).join("; ") || "none"})`)}
</current_outline>

<conversation>
${convo || "(No messages yet. Suggest a first outline.)"}
</conversation>`;
  return task<{ reply: string; sections: { heading: string; purpose: string; expectations: number[]; level?: number }[] }>(
    "outline_suggest", "reason", piece, userId,
    `${(await promptSet(piece.company_id))("outline", OUTLINE_SYSTEM)}\n\n${OUTLINE_DIRECTION_NOTE}\n\n${free ? OUTLINE_LEVELS_NOTE : OUTLINE_TEMPLATE_CHAT_NOTE}\n\n${COMPANY_RULES_NOTE}`, user,
    free ? outlineSchema : templateSuggestSchema, 2500,
    async (data, cost, model, found) => {
      if (lastAi) await admin.from("thread_messages").delete().eq("id", lastAi.id);
      if (message) {
        await admin.from("thread_messages").insert({ company_id: piece.company_id, thread_id: thread, role: "writer", content: message, created_by: userId });
      }
      const { data: msg, error } = await admin.from("thread_messages").insert({
        company_id: piece.company_id, thread_id: thread, role: "ai", content: data.reply,
        payload: { sections: normaliseLevels(free ? data.sections : data.sections.map((s) => ({ ...s, level: 2 }))), ...(found ? { web: found } : {}) },
      }).select().single();
      if (error) throw error;
      await logEvent(piece, userId, "outline_suggested");
      return { message: msg, cost_usd: cost, model };
    },
    // Looked up only when the writer asks for it; what it finds is kept with the reply and carried forward.
    lookup
      ? async () => {
        const found = await webLookup(piece, userId, askedFor, piece.topic || piece.title, convo);
        return { userSuffix: `\n\n${webBlock(found)}`, extra: found };
      }
      : undefined,
  );
}

// ---------------------------------------------------------------------------
// Building the outline in one go, from the scope and research the writer just settled
// ---------------------------------------------------------------------------

export const OUTLINE_BUILD_SYSTEM = `ROLE
You are a writer turning the confirmed scope and approved research of one piece of B2B content into an outline. There is no conversation: you produce the outline once, and the writer edits it afterwards.

WHAT YOU RECEIVE
- <brief>, <reader_contract>: the subject and the numbered expectations the piece owes the reader.
- <approved_research>: numbered items. Build on what they say.
- <search_background> (sometimes): what others cover on this subject and what people ask.
- <format_profile> (sometimes): how pieces in this format are usually organised.
- <core_voice>, <voice_memory> (sometimes): how the company writes. Use them for headings and structure.

STEPS
1. Choose the shape from the reader's intent:
   - "what are X": the list up front, then one section per item
   - "how to": steps in order
   - "should I": a decision framework
2. Write the sections in an order that carries the reader from the question to what they can do. Each section gets a heading and one line of direction.
3. For each section, list the numbers of the contract expectations it serves.
4. Check that every contract expectation is served by at least one section. If one is not, add or change a section.
5. Let the approved research shape the sections: give room to what it covers well, and do not plan a section the research gives nothing to say about.

RULES
- Headings are specific to the sub-topic. Never use "Introduction", "Overview" or "Conclusion".
- Use the format profile for structure and headings (how pieces open, are organised and are headed). Do not copy sentences from it.
- Use only subjects found in the brief, contract and approved research. Never invent a customer, a figure or a claim.
- Use as few sections as serve every expectation, usually 4 to 8.

OUTPUT
- sections: the full outline. Each section has "heading", "purpose" (its line of direction) and "expectations" (a list of contract expectation numbers).`;

/** Added to the outline-building prompt in a free outline: where a section is a set of items, each gets a sub-heading (H3). */
export const OUTLINE_BUILD_LEVELS_NOTE = `SUB-HEADINGS
Each section also has "sub_headings": a list, usually empty. Give a section sub-headings (H3) only when it is made of parallel items that the reader will want covered one by one: each tool, technology, option, step or example. Then the section's own purpose covers just its short opening, and each sub-heading gets:
- heading: specific to that item, as a statement or a question, never "Overview".
- purpose: its line of direction.
Do not split a section that has one thing to say, and do not add sub-headings to cover the same ground twice. Most sections have none. At most 8 per section. Contract expectations belong to the main section, not its sub-headings.`;

const outlineBuildSchema = obj({
  sections: list(obj({
    heading: str, purpose: str, expectations: list({ type: "integer" }),
    sub_headings: list(obj({ heading: str, purpose: str })),
  })),
});

const templateBuildSchema = obj({ sections: list(obj({ number: { type: "integer" }, purpose: str, expectations: list({ type: "integer" }) })) });

/** A template format's starting headings. */
function templateHeadings(piece: Piece): string[] {
  const t = setting<unknown>(piece, "outline.template");
  return Array.isArray(t) ? t.filter((h): h is string => typeof h === "string" && h.trim() !== "").map((h) => h.trim()) : [];
}

/** A heading as the outline has it now. `id` is null for one that comes from the format's template and is not saved yet. */
export interface TemplateRow { id: string | null; heading: string; purpose: string; expectations: number[] }

/**
 * Puts the AI's directions on the headings, by number. The headings and their order never change, and a heading the AI left out
 * keeps the direction and the points it had.
 */
export function fillTemplate(rows: TemplateRow[], given: { number: number; purpose: string; expectations: number[] }[], expectationCount: number): TemplateRow[] {
  return rows.map((row, i) => {
    const g = given.find((x) => x.number === i + 1 && x.purpose.trim());
    if (!g) return row;
    return { ...row, purpose: g.purpose.trim(), expectations: [...new Set(g.expectations)].filter((n) => Number.isInteger(n) && n >= 1 && n <= expectationCount) };
  });
}

export async function prepareOutlineBuild(userId: string, body: AiBody): Promise<Prepared> {
  const piece = await pieceFor(userId, body);
  requireStep(piece, !isOneSection(setting<string>(piece, "outline.mode")), "Outline");
  const { data: row } = await admin.from("pieces").select("stage, outline_confirmed_at").eq("id", piece.id).single();
  if (row?.stage !== "outline" || row.outline_confirmed_at) throw new UserError("The outline can be built while it is open.");
  // Wiring: brief, contract, approved research, search background, core voice, format profile, voice memory (for headings and structure).
  const context = await contextFor(piece, ["brief", "contract", "piece_items", "search_background", "core_voice", "format_profile", "voice_memory"]);
  const base = `${(await promptSet(piece.company_id))("outline_build", OUTLINE_BUILD_SYSTEM)}\n\n${OUTLINE_DIRECTION_NOTE}`;
  if (setting<string>(piece, "outline.mode") !== "free") return await templateBuild(piece, userId, base, context);
  return task<{ sections: { heading: string; purpose: string; expectations: number[]; sub_headings?: { heading: string; purpose: string }[] }[] }>(
    "outline_build", "reason", piece, userId, `${base}\n\n${OUTLINE_BUILD_LEVELS_NOTE}\n\n${COMPANY_RULES_NOTE}`, context, outlineBuildSchema, 4000,
    async (data, cost, model) => {
      let room = 40;
      const sections = data.sections
        .map((s) => ({ ...s, heading: s.heading.trim(), purpose: s.purpose.trim(), expectations: [...new Set(s.expectations)] }))
        .filter((s) => s.heading)
        .slice(0, 12)
        .map((s) => {
          const subs = (s.sub_headings ?? []).map((h) => ({ heading: h.heading.trim(), purpose: h.purpose.trim() }))
            .filter((h) => h.heading).slice(0, Math.min(8, room));
          room -= subs.length;
          return { heading: s.heading, purpose: s.purpose, expectations: s.expectations, sub_headings: subs };
        });
      if (!sections.length) throw new UserError("The AI didn't return an outline. Try again.");
      await logEvent(piece, userId, "outline_built", { sections: sections.length, sub_headings: sections.reduce((n, s) => n + s.sub_headings.length, 0) });
      return { sections, cost_usd: cost, model };
    },
  );
}

/** "Create outline" in a template format: a direction and scope points for each heading the piece already has. */
async function templateBuild(piece: Piece, userId: string, base: string, context: string): Promise<Prepared> {
  const { data: saved, error } = await sectionTexts<OutlineRowDb & { id: string }>(piece.id, "id, position, heading, purpose, expectation_ids");
  if (error) throw error;
  const { data: contract, error: contractError } = await admin.from("piece_contracts").select("expectations").eq("piece_id", piece.id).maybeSingle();
  if (contractError) throw contractError;
  const points = ((contract?.expectations ?? []) as { id: string }[]).map((e) => e.id);
  const rows: TemplateRow[] = saved?.length
    ? saved.map((s) => ({
      id: s.id, heading: s.heading, purpose: s.purpose ?? "",
      expectations: (s.expectation_ids ?? []).map((id) => points.indexOf(id) + 1).filter((n) => n > 0),
    }))
    : templateHeadings(piece).map((heading) => ({ id: null, heading, purpose: "", expectations: [] }));
  if (!rows.length) throw new UserError("This format has no starting headings. Add a section first.");
  const user = `${context}\n\n<headings>\n${rows.map((h, i) => `${i + 1}. ${h.heading}`).join("\n")}\n</headings>`;
  return task<{ sections: { number: number; purpose: string; expectations: number[] }[] }>(
    "outline_build", "reason", piece, userId, `${base}\n\n${OUTLINE_BUILD_TEMPLATE_NOTE}\n\n${COMPANY_RULES_NOTE}`, user, templateBuildSchema, 2500,
    async (data, cost, model) => {
      const sections = fillTemplate(rows, data.sections, points.length);
      if (sections.every((s, i) => s === rows[i])) throw new UserError("The AI didn't return an outline. Try again.");
      await logEvent(piece, userId, "outline_built", { sections: sections.length, sub_headings: 0 });
      return { sections, cost_usd: cost, model };
    },
  );
}

// ---------------------------------------------------------------------------
// Section structure: what goes under each heading, so a section is more than a paragraph
// ---------------------------------------------------------------------------


export const STRUCTURE_SYSTEM = `ROLE
You plan the inside of each section of a B2B article. The outline gives each section a heading and a one-line purpose. You decide what each section is made of, so the finished article is not just "heading, paragraph, heading, paragraph".

WHAT YOU RECEIVE
- <brief>, <reader_contract>: the subject, the primary keyword and what the reader expects.
- <analysis>, <approved_research>: what the research found, as numbered items.
- <format_profile> (sometimes): how pieces in this format are usually organised.
- <core_voice>, <voice_memory> (sometimes): how the company writes. Use them for headings and structure.
- <search_landscape>: what ranking pages cover and skip, and what people ask.
- <outline>: the sections, numbered, with their purpose.

STEPS
1. Read the whole outline. Decide which sections carry a decision, a comparison, a process, a proof or a plain explanation.
2. For each section, choose 3 to 6 blocks, in reading order.
3. Give every block a "note": one line saying what goes in this block for THIS section. Name the real subject, and the research item numbers [n] it can draw on.
4. Compare neighbouring sections. If two in a row have the same shape, change one, unless the content really calls for it.

BLOCK TYPES (use exactly these words for "type")
- answer: a short, standalone answer to the section's question (about 40 to 60 words). Usually first.
- paragraph: explanation or argument in prose.
- bullets: a list of parallel points.
- steps: a numbered procedure.
- table: a comparison. The note names the rows and the columns.
- example: a real customer case, scenario or worked example.
- data: a figure or finding from the research, with its source and date.
- subheading: a smaller heading inside the section that splits it into parts. The note gives the heading text.
- faq: a question readers ask, with a short answer. The note gives the question.
- quote: an expert's view from the company's own insights.
- takeaway: one sentence saying what the reader should do or remember.

RULES
- Match the block to the content: comparisons go in a table, procedures in steps, parallel points in bullets. Do not use a table or list when prose reads better.
- A section is not made of one paragraph. Use at least one block that is not "paragraph".
- Use "answer" first in a section whose heading is a question or a "what is / how to / which" topic.
- Use only subjects and facts found in the brief, contract, analysis and approved research. Never invent a customer, figure or quote.
- Do not write the content itself. Describe it.
- Do not change the headings or the order of the sections.

OUTPUT
- sections: one entry per outline section, in the same order. Each has "position" (the section's number) and "blocks" (a list of "type" and "note").`;

export const blockSchema = obj({ type: { type: "string", enum: [...BLOCK_TYPES] }, note: str });
const structureSchema = obj({ sections: list(obj({ position: { type: "integer" }, blocks: list(blockSchema) })) });


function outlineText(secs: { position: number; heading: string; purpose: string; structure?: unknown; level?: number | null }[], withStructure: boolean): string {
  return secs.map((s) => {
    const blocks = withStructure && Array.isArray(s.structure) ? (s.structure as { type: string; note: string }[]) : [];
    return `${outlinePrefix(s, s.position)}${s.heading} (${s.purpose})${blocks.map((b) => `\n   - ${b.type}: ${b.note}`).join("")}`;
  }).join("\n");
}

export async function prepareStructure(userId: string, body: AiBody): Promise<Prepared> {
  const piece = await pieceFor(userId, body);
  requireStep(piece, !isOneSection(setting<string>(piece, "outline.mode")), "Section structure");
  if (piece.stage !== "outline") throw new UserError("Structure is planned while the outline is open.");
  const { data: secs } = await sectionTexts<OutlineRowDb>(piece.id, "position, heading, purpose, structure");
  if (!secs?.length) throw new UserError("Save an outline first.");
  const { data: serp } = await admin.from("research_items").select("statement").eq("piece_id", piece.id)
    .eq("source_type", "serp").eq("status", "approved");
  const landscape = (serp ?? []).map((r) => `- ${r.statement}`).join("\n") || "(no search-landscape items were approved)";
  // Wiring: brief, contract, analysis, approved research, core voice, format profile, voice memory, outline.
  const context = await contextFor(piece, ["brief", "contract", "analysis", "piece_items", "core_voice", "format_profile", "voice_memory"]);
  // With only_missing, sections that already have sub-sections are left exactly as they are: they are shown for context
  // and only the ones without any are planned.
  const onlyMissing = body.only_missing === true;
  const planned = (s: { structure?: unknown }) => Array.isArray(s.structure) && s.structure.length > 0;
  const todo = onlyMissing ? secs.filter((s) => !planned(s)) : secs;
  if (!todo.length) throw new UserError("Every section already has sub-sections.");
  const outlineBlock = onlyMissing
    ? secs.map((s) => planned(s)
      ? `${outlineText([s], true)}\n   [already planned: leave as it is]`
      : `${outlineText([s], false)}\n   [PLAN THIS ONE]`).join("\n")
    : outlineText(secs, false);
  const user = `${context}\n\n<search_landscape>\n${landscape}\n</search_landscape>\n\n<outline>\n${outlineBlock}\n</outline>`;
  const system = (await promptSet(piece.company_id))("structure", STRUCTURE_SYSTEM)
    + (onlyMissing ? "\n\nSOME SECTIONS ARE ALREADY PLANNED\nPlan only the sections marked [PLAN THIS ONE]. Sections marked [already planned] stay as they are: use them to avoid repeating the same shape, and return no entry for them." : "")
    + (secs.some((s) => s.level === 3)
      ? "\n\nSUB-HEADINGS\nA line marked (sub-heading) is a sub-heading (H3) under the main heading above it. Plan it like any section. A main heading that has sub-headings needs blocks only for its own short opening (usually an answer or a paragraph): never plan a sub-heading's content inside its main heading."
      : "")
    + `\n\n${COMPANY_RULES_NOTE}`;
  return task<{ sections: { position: number; blocks: { type: string; note: string }[] }[] }>(
    "outline_structure", "reason", piece, userId, system, user, structureSchema, 2500,
    async (data, cost, model) => {
      const sections = todo.map((s) => ({
        position: s.position,
        blocks: cleanBlocks(data.sections.find((x) => x.position === s.position)?.blocks ?? []),
      }));
      await logEvent(piece, userId, "outline_structure_suggested", { sections: sections.length });
      return { sections, cost_usd: cost, model };
    },
  );
}

// ---------------------------------------------------------------------------
