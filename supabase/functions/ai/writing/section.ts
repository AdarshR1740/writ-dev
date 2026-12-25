// One section: the brief, talking points, the optional AI draft, revising from feedback, and the leader voice edit.
// Moved out of ai/writing.ts without changes to what the tasks do.

import { UserError } from "../../_shared/cors.ts";
import { admin } from "../../_shared/supabase.ts";
import { type Piece, type SectionRow, approvedItems, sectionTexts, contextFor, formatName, on, requireStep, setting, logEvent } from "../../_shared/context.ts";
import { type Prepared } from "../prepared.ts";
import { promptSet } from "../../_shared/prompt-overrides.ts";
import { type FamilyRow, isOneSection, sectionFamily } from "../../_shared/outline.ts";
import { type AiBody } from "../../_shared/schemas.ts";
import { COMPANY_RULES_NOTE, str, obj, list, sectionFor, task } from "./common.ts";

// Section brief: crisp bullets, never prose
// ---------------------------------------------------------------------------

export const BRIEF_SYSTEM = `ROLE
You write the brief for ONE section of a piece. The writer will write the section by hand from your bullets, so the bullets must carry content, not style.

WHAT YOU RECEIVE
- <section>: the heading, its purpose, the contract expectations it owes, and sometimes its planned structure (blocks such as answer, bullets, table).
- <outline>: the whole piece's plan.
- <section_research>: numbered approved items, [1], [2], and so on.

STEPS
1. Read the expectations this section owes. Each one must be covered by at least one bullet.
2. Read the approved items. Pick the facts this section needs.
3. If the research shows a tension, or a company insight that contradicts the consensus, and it belongs in this section, add a bullet for it.
4. Write 4 to 10 bullets in a sensible order. Put the "answer:" bullet first.
5. If <section> lists a planned structure, cover each planned block with at least one bullet, in the same order. Use the block type as the label (for example "table: rows = three tools; columns = cost, setup time").

BULLET RULES
- Format: "label: content". Labels are short, such as answer, what, use, adopter, limit, cost, our view.
- Fragments and keywords only. No full sentences, no transitions, no adjectives, nothing quotable. Elaborate phrasing would leak into the writer's style and make the text read as AI-written.
- One idea per bullet.
- The first bullet is "answer:": the section's core answer in a few words, so the writer can open with it.
- Use only approved research. Never add a fact that is not in an item.
- "refs" lists the numbers of the items a bullet uses. A bullet that is the writer's own argument or experience has an empty list.

EXAMPLE (invented subject; shows the style only)
- answer: virtual copy of the supply network; tests changes before they happen  (refs: [4])
- adopter: Acme Foods, 2023  (refs: [7])
- limit: data integration cost  (refs: [9])
- our view: customers stall at data prep  (refs: [])`;

// Short, single-section formats (a LinkedIn post, a social post).
export const BRIEF_SHORT = `SHORT FORMAT (this overrides the steps above)
This is a short, single-section format. Write 3 to 6 bullets in exactly this order:
- hook: the idea of the opening line (not its wording)
- answer: the one point
- proof: one or two facts or a story, with refs
- close: the takeaway or a question; add a call to action only if the brief has one`;

const briefSchema = obj({ bullets: list(obj({ text: str, refs: list({ type: "integer" }) })) });

export async function prepareBrief(userId: string, body: AiBody): Promise<Prepared> {
  const { piece, section } = await sectionFor(userId, body);
  requireStep(piece, on(piece, "sections.brief"), "The section brief");
  if (section.status === "research") throw new UserError("Finish this section's research first.");
  const single = isOneSection(setting<string>(piece, "outline.mode"));
  // Single-section formats have no section research: brief from the piece-level research.
  const items = await approvedItems(piece.id, single ? undefined : section.id);
  // Wiring: section, outline, the approved research. No voice: bullets carry content only.
  const context = single
    ? await contextFor(piece, ["brief", "piece_items"], section)
    : await contextFor(piece, ["outline", "section_items"], section);
  const prompts = await promptSet(piece.company_id);
  const system = single
    ? `${prompts("brief.base", BRIEF_SYSTEM)}\n\n${prompts("brief.short", BRIEF_SHORT)}`
    : prompts("brief.base", BRIEF_SYSTEM);
  return task<{ bullets: { text: string; refs: number[] }[] }>("section_brief", "reason", piece, userId, system, context,
    briefSchema, 800, async (data, cost, model) => {
      const bullets = data.bullets.map((b) => ({
        text: b.text.trim(),
        refs: b.refs.map((n) => items.find((i) => i.n === n)?.id).filter((x): x is string => Boolean(x)),
      })).filter((b) => b.text);
      await logEvent(piece, userId, "brief_suggested", { section: section.id });
      return { bullets, cost_usd: cost, model };
    });
}

// ---------------------------------------------------------------------------
// Talking points for one section: the default way a section is prepared for the writer
// ---------------------------------------------------------------------------

export const SECTION_POINTS_SYSTEM = `ROLE
You prepare ONE section of a B2B article so that the writer can write it without leaving the screen. You do not write the section. You give the writer what they need: the points to make, how to make them, and the evidence behind each. Your aim is to strengthen the section and make it a really good source to write from.

WHAT YOU RECEIVE
- <brief>, <reader_contract>: the subject, the primary keyword and what the reader expects.
- <section>: this section's heading, purpose, the contract expectations it owes, and its planned sub-sections in order.
- <outline>: the whole article's plan.
- <earlier_sections>: what the sections before this one already cover, so you don't repeat them.
- <research>: numbered items found for this piece and this section: [1], [2] and so on.

STEPS
1. Read what the section owes the reader and its planned sub-sections.
2. For each planned sub-section, in order, work out the points the writer should make. Add a point for any expectation the section owes that no sub-section covers.
3. For each point, say how to make it, and pull in the best evidence from <research>.
4. Look for what would make the section stronger than a typical article: a sharper angle, a worked example, a comparison, a number that makes the point land. Include it only when <research> or the brief supports it.
5. Suggest 2 or 3 alternative headings for the section, specific to its sub-topic.
6. If the planned sub-sections leave something out that this section needs, suggest an extra sub-section and say why.
7. Say where the research is thin and the writer will need their own view or experience.

POINT FIELDS
- point: the idea or claim, in plain words, one short sentence.
- direction: how to treat it: what to say, the angle, an example to use, what to avoid. Directions, not finished sentences or quotable lines.
- evidence: the specific fact, figure or finding to use, with where it comes from in a few words. Empty when no research supports the point.
- refs: the numbers of the research items it uses. Empty when none.
- sub_section: the planned sub-section it belongs to (its kind and note), or "" when it belongs to none.

RULES
- Use only <research> for facts, figures, names and dates. Never invent a customer, number or claim. A point with no evidence is the writer's own view: say so in "direction".
- Do not repeat what <earlier_sections> already covers; build on it or refer to it.
- Never use the words "Introduction", "Overview" or "Conclusion" in a heading.
- Write plain words. Do not write the section's prose: no transitions, no polished sentences the writer could paste in.
- 4 to 10 points. Quality over count.

OUTPUT
- titles: 2 or 3 alternative headings.
- points: the list of points, in the order the section should make them.
- extra_sub_sections: each with "heading" and "why". Empty when the plan is enough.
- thin: where the research is thin, one line each. Empty when it is well covered.`;

const sectionPointsSchema = obj({
  titles: list(str),
  points: list(obj({ point: str, direction: str, evidence: str, refs: list({ type: "integer" }), sub_section: str })),
  extra_sub_sections: list(obj({ heading: str, why: str })),
  thin: list(str),
});

/** The same for a section with no content plan: nothing to group by, and no extra parts to suggest. */
const plainPointsSchema = obj({ titles: list(str), points: list(obj({ point: str, direction: str, evidence: str, refs: list({ type: "integer" }) })), thin: list(str) });

/** Whether a section is a main heading whose sub-headings are written as their own sections. */
async function hasSubHeadings(piece: Piece, section: Awaited<ReturnType<typeof sectionFor>>["section"]): Promise<boolean> {
  if (section.level === 3) return false;
  const { data } = await sectionTexts<FamilyRow>(piece.id, "position, heading, purpose");
  return sectionFamily(data ?? [], section.position).children.length > 0;
}

type PointsData = {
  titles: string[];
  points: { point: string; direction: string; evidence: string; refs: number[]; sub_section?: string }[];
  extra_sub_sections?: { heading: string; why: string }[];
  thin: string[];
};
type NumberedItem = Awaited<ReturnType<typeof approvedItems>>[number] & { scope: "section" | "piece"; n: number };

/** Checks the model's talking points, saves them on the section (with the brief that follows from them) and moves it on to writing. */
async function savePoints(
  piece: Piece, section: SectionRow, userId: string, parent: boolean, planned: boolean,
  sectionItems: Awaited<ReturnType<typeof approvedItems>>, all: NumberedItem[],
  data: PointsData, cost: number | null, model: string,
) {
  // A piece-level item the points lean on is copied into this section's research, so the fact check can see it.
  const sectionStatements = new Map(sectionItems.map((i) => [i.statement, i.id]));
  const idOf = async (n: number): Promise<string | null> => {
    const item = all.find((i) => i.n === n);
    if (!item) return null;
    if (item.scope === "section") return item.id;
    const known = sectionStatements.get(item.statement);
    if (known) return known;
    const { data: src } = await admin.from("research_items").select("*").eq("id", item.id).single();
    if (!src) return null;
    const { data: copy, error } = await admin.from("research_items").insert({
      company_id: src.company_id, piece_id: src.piece_id, scope: "section", section_key: section.id, source_id: src.source_id,
      card_id: src.card_id, statement: src.statement, quote: src.quote, source_type: src.source_type, secondary: src.secondary,
      // A copy keeps what is known about its quote. Without this it would say "cited", also for a quote that was not found.
      quote_status: src.quote_status, quote_check: src.quote_check, quote_checked_at: src.quote_checked_at,
      status: "approved", edited: src.edited, reviewed_by: userId, reviewed_at: new Date().toISOString(),
    }).select("id").single();
    if (error) throw error;
    sectionStatements.set(item.statement, copy.id);
    return copy.id as string;
  };
  const points: { point: string; direction: string; evidence: string; refs: string[]; sub_section: string }[] = [];
  for (const p of data.points.slice(0, 12)) {
    const point = p.point.trim();
    if (!point) continue;
    const refs = [...new Set((await Promise.all([...new Set(p.refs)].map(idOf))).filter((x): x is string => Boolean(x)))];
    points.push({ point, direction: p.direction.trim(), evidence: p.evidence.trim(), refs, sub_section: planned ? (p.sub_section ?? "").trim() : "" });
  }
  if (!points.length) throw new UserError("The AI didn't return any talking points. Try again.");
  const stored = {
    titles: [...new Set(data.titles.map((t) => t.trim()).filter((t) => t && t !== section.heading))].slice(0, 4),
    points,
    extra_sub_sections: (parent || !planned ? [] : data.extra_sub_sections ?? []).map((e) => ({ heading: e.heading.trim(), why: e.why.trim() })).filter((e) => e.heading).slice(0, 5),
    thin: data.thin.map((t) => t.trim()).filter(Boolean).slice(0, 12),
    prepared_at: new Date().toISOString(),
  };
  // The brief is kept in step with the points (it is what an optional AI draft and the checks work from), and the
  // section moves on to writing: no manual research review or brief confirmation in this flow.
  const brief = points.slice(0, 10).map((p) => ({ text: `${p.point}${p.direction ? `: ${p.direction}` : ""}`.slice(0, 400), refs: p.refs }));
  const patch: Record<string, unknown> = { points: stored, brief };
  if (section.status === "research" || section.status === "brief") patch.status = "writing";
  const { error } = await admin.from("piece_sections").update(patch).eq("id", section.id);
  if (error) throw error;
  await logEvent(piece, userId, "section_prepared", { section: section.id, points: points.length });
  return { points: stored, cost_usd: cost, model };

}

export async function prepareSectionPoints(userId: string, body: AiBody): Promise<Prepared> {
  const { piece, section } = await sectionFor(userId, body);
  const parent = await hasSubHeadings(piece, section);
  const planned = Boolean(section.structure?.length);
  requireStep(piece, !isOneSection(setting<string>(piece, "outline.mode")), "Section talking points");
  if (section.status === "written") throw new UserError("This section is already written. Reopen it to prepare it again.");
  // Research for this section, then the piece's own approved research, as one numbered list.
  const sectionItems = await approvedItems(piece.id, section.id);
  const pieceItems = await approvedItems(piece.id);
  const all = [
    ...sectionItems.map((i) => ({ ...i, scope: "section" as const })),
    ...pieceItems.map((i) => ({ ...i, scope: "piece" as const })),
  ].map((i, idx) => ({ ...i, n: idx + 1 }));
  const researchText = all.map((i) => `[${i.n}] (${i.source_type}${i.source ? `; ${i.source}` : ""}) ${i.statement}`).join("\n") || "(none)";
  const { data: before } = await admin.from("piece_sections").select("position, heading, points").eq("piece_id", piece.id)
    .lt("position", section.position).order("position");
  const earlier = (before ?? []).map((s) => {
    const pts = ((s.points as { points?: { point: string }[] } | null)?.points ?? []).map((p) => p.point).slice(0, 6);
    return `${s.position}. ${s.heading}${pts.length ? `: ${pts.join("; ")}` : ""}`;
  }).join("\n") || "(this is the first section)";
  // Wiring: brief, contract, the section and the outline, what earlier sections cover, and the research. No voice.
  const context = await contextFor(piece, ["brief", "contract", "outline"], section);
  const user = `${context}\n\n<earlier_sections>\n${earlier}\n</earlier_sections>\n\n<research>\n${researchText}\n</research>`;
  return task<PointsData>(
    "section_points", "reason", piece, userId, (await promptSet(piece.company_id))("section_points", SECTION_POINTS_SYSTEM) + `\n\n${POINTS_WHY_NOTE}` + (parent ? `

${POINTS_PARENT_NOTE}` : planned ? "" : `

${POINTS_NO_PLAN_NOTE}`), user, parent || planned ? sectionPointsSchema : plainPointsSchema, 3500,
    (data, cost, model) => savePoints(piece, section, userId, parent, planned, sectionItems, all, data, cost, model));
}

// ---------------------------------------------------------------------------
// Optional AI draft (manual writing is the default)
// ---------------------------------------------------------------------------

export const DRAFT_SYSTEM = `ROLE
You draft ONE section of a piece for a company's writer, who will edit it afterwards.

WHAT YOU RECEIVE
- <section>: the heading and purpose. <outline>: the whole piece's plan.
- <section_research> (or <approved_research>): numbered approved items.
- <core_voice>, <format_profile>, <voice_memory>: how the company writes.
- <brief>: the bullets to follow.
- <section> may list a planned structure: the blocks the section is made of.

STEPS
1. Follow the brief bullets in order. Cover the content of every bullet; do not reuse its wording.
   If a planned structure is given, build the section from its blocks in order: answer = a short standalone answer of about 40 to 60 words; bullets = a "- " list; steps = a numbered list; table = a markdown table; subheading = a "### " line; faq = the question in bold, then a short answer; example, data, quote, takeaway = a short paragraph of that kind.
2. Open with the "answer:" bullet's point, in one or two plain sentences.
3. For each fact or figure, use the approved item it comes from and say in the text where it comes from.
4. Write in the company's core voice, with the habits of the format profile, and obey the voice memory.

RULES
- Use only the approved research for facts and figures. Do NOT add any other number, name, date or factual claim. Reasoning that follows from the research or the notes is not a new claim (see PROSE).
- Bullets without a research item are the writer's own view. Write them as that view and add no facts.
- No heading for the section itself (the writer adds it), no preamble, no closing summary, no "In conclusion".
- Without a planned structure, write prose, organised under headings as HEADINGS says. With one, use the formatting its blocks call for, and the headings HEADINGS asks for.
- Never write the section as one block of prose when the structure lists several blocks.

OUTPUT
- text: the section text only.`;

/**
 * Added to every draft prompt: how the section is organised under headings. Without it the draft only gets a heading when
 * the plan has a block of the kind "subheading", so most sections came out as one run of paragraphs.
 */
export const DRAFT_HEADINGS_NOTE = `HEADINGS
The section's own heading (H2) is added separately: never write one, and never use "#" or "##". Organise the section with:
- ### (H3) for each part of the section that stands on its own: a planned block of the kind steps, table, example, data, faq or subheading, or a group of points that belong to one planned sub-section. Open each with an H3 that names that part specifically, in plain words.
- #### (H4) for a smaller part inside an H3, only when that part needs its own label.
A short opening (an "answer" block or a first paragraph) comes before the first heading and has none. A section with only one or two small parts needs no headings. Headings are short noun phrases, plain statements or direct questions, never "Introduction", "Overview" or "Conclusion". Where the company's voice, voice memory or format profile says how to word headings, follow it: it wins over this rule. Otherwise use one style through the whole section. Inside an faq block, the questions stay in bold and are not headings.`;

/**
 * Added to every draft prompt, also when the company has its own version of it: the notes are clipped on purpose (they are
 * made for writing by hand), so the draft has to develop them. Mirrored in mcp-server/src/prompts.ts (DRAFT_RULES).
 */
export const DRAFT_PROSE_NOTE = `PROSE
Write developed prose. The points, brief bullets, evidence and section purpose are planning notes: raw material, never finished wording.
- Do not copy a note's wording or turn each note into one sentence. Say the idea in your own words and give it the room it needs. A note with a few words swapped is still a copy, and so is a figure of speech taken from a note. Names, figures, quotes and fixed terms stay as they are.
  Note: "Start with the night shift: fewer handovers to manage."
  Copied: "You should start with the night shift, as there are fewer handovers to manage."
  Developed: "The night shift is the easier place to begin. It hands work over less often, so there are fewer moments when a new step can be missed or passed on wrongly."
- Use full sentences in paragraphs, in list items and after a bold label. Only headings and table cells may be fragments.
- For each main point, say why it matters to this reader or what follows from it, unless the text already makes that plain.
- Connect each point to the one before it, so the reader can follow the argument. A heading is not a link: the first sentence under it still picks up from what came before. Combine notes that belong together, and do not give every point its own heading with one short paragraph under it, unless the planned structure asks for it. Vary sentence length: a run of short, flat statements reads as notes.
- Reasoning is allowed: explain a cause, a consequence or what a fact means for the reader, when it follows from the research or the notes. A new fact, figure, name, date or claimed result is not allowed. If no reason can be given honestly, leave it out.
- Never write the planning instructions into the text, such as a caution about how to word a claim.
- Explaining is not padding. Do not repeat a point, add filler or announce what comes next.
- Where the format is slides, a thread, a caption or a script, or the company's voice or format profile asks for short lines, keep them short on purpose. They must still be clear on their own.
Before you answer, read the text against the notes once. Rewrite each sentence that still follows a note's wording, and each paragraph that could be moved elsewhere without the reader noticing (parts that stand alone by design, such as faq answers, table rows, slides or thread posts, are fine).`;

/** Added to every talking points prompt: the reason behind each point. Mirrored in mcp-server/src/prompts.ts (step 5). */
export const POINTS_WHY_NOTE = `WHY EACH POINT MATTERS
In "direction", also say why the point matters to this reader, or what follows from it, so the writer can explain it and not only state it. Take the reason from <research> or <brief>. If neither gives one, do not invent it: add a line to "thin" that names the point and asks the writer why it matters, as one question. This comes before any other question in "thin".
Before you answer, go through the points one by one: each has its reason in "direction", or its own question in "thin". Repeating the point in other words is not a reason.
Speak to the writer directly in "direction": "Explain...", "Warn against...", "Show...". Never write about the writer, as in "Tell the writer to..." or "The writer should...".`;

/** Replaces the headings note for a main heading (H2) that has sub-headings: they are written as their own sections. */
export const DRAFT_PARENT_NOTE = `MAIN HEADING WITH SUB-HEADINGS
The sub-headings listed in <section> are written separately, each from its own points. Write only the opening of this main heading: one to three short paragraphs, about 60 to 150 words, that frame what the reader will find under it and say what matters most. Do not cover, summarise or preview the sub-headings' content in detail. Use no headings at all: no "#", "##", "###" or "####". Its own heading is added separately. This limit wins over any planned structure or talking points.`;

/** Added to the points prompt for a main heading (H2) that has sub-headings, in place of the usual number of points. */
export const POINTS_PARENT_NOTE = `MAIN HEADING WITH SUB-HEADINGS
This section's sub-headings (listed in <section>) are prepared separately, each with its own points. Work out only the points for the opening of this main heading: 2 to 4 points that frame the whole part and set up its sub-headings. Add no point that belongs to a sub-heading, and suggest no extra sub-sections. This overrides "4 to 10 points" and step 6.`;

/** Replaces the headings note when the section is itself a sub-heading (H3): it never writes its own heading and never goes above H4. */
export const DRAFT_SUBHEADING_NOTE = `SUB-HEADING SECTION
This section is itself a sub-heading (H3) under a main heading. Its own heading is added separately: never write it, and never use "#", "##" or "###". Use #### (H4) only for a smaller part inside it that needs its own label; a planned block of the kind subheading is written as ####. A short opening comes first, with no heading. Word a heading as a short noun phrase, a plain statement or a direct question, as the company's voice, voice memory or format profile asks, and never "Introduction", "Overview" or "Conclusion".`;

/**
 * Replaces the headings note when the piece is one section (its format has no outline): the only heading above the text is the
 * piece's title, so its main parts are H2. The editor follows the same rule (web/src/lib/headingRule.ts).
 */
export const DRAFT_ONE_SECTION_NOTE = `HEADINGS
This piece is one section, and its only heading so far is its title (H1). The title is added separately: never write it, and never use "#".
A post, caption, script or email has no headings at all, however long it is. Use headings only when the format is an article or another long read, or when the format profile or the planned structure asks for them. Then organise the text with:
- ## (H2) for each main part that stands on its own. A planned block of the kind subheading is written as ##, not ###.
- ### (H3) for a smaller part inside an H2, only when that part needs its own label.
A short opening comes before the first heading and has none. Headings are short noun phrases, plain statements or direct questions, never "Introduction", "Overview" or "Conclusion". Where the company's voice, voice memory or format profile says how to word headings, follow it: it wins over this rule. Otherwise use one style through the whole piece. Inside an faq block, the questions stay in bold and are not headings.`;

/** Added to the revise prompt when the piece is one section: its text may hold H2s, which the revise prompt otherwise rules out. */
export const REVISE_ONE_SECTION_NOTE = `HEADING LEVELS
This piece is one section, so its main parts are ## headings. Keep the levels the text has. Where you add a heading, use ## for a main part and ### inside one, never #. This replaces the rule above about heading levels.`;

/** Added when the piece is a post planned in beats (the format's outline is "beats"). */
export const DRAFT_BEATS_NOTE = `BEATS
This piece is one short post. <section> lists its beats in order: each has a name and what goes there. Follow them in that order, and give each its place in the post, so one leads into the next.
The names are the writer's own labels. Never write a beat's name in the text.
Write no headings at all: never start a line with "#" and a space. Hashtags are allowed where the format calls for them. The title is added separately: never write it. This replaces every rule above about headings.`;

/**
 * Added to the draft prompt when the section has no content plan: the AI chooses the form. Never for the opening of a main
 * heading with sub-headings, and never for a piece that is one section. Mirrored in mcp-server/src/prompts.ts (DRAFT_RULES).
 */
export const DRAFT_FORM_NOTE = `FORM
This section has no planned structure, so you choose its form. This replaces the rule "Without a planned structure, write prose". Let the content of each part decide:
- a comparison of two or more things on the same points: a markdown table
- a procedure the reader follows in order: a numbered list
- parallel points of the same kind: a "- " list
- an argument, an explanation or a story: prose
Prose carries the section, and most sections need no more than one table or list. Never add one only for variety, and never to break up an argument.
Slides, thread posts and scripts keep the form of their format: no table or list that the format does not use.`;

/** Added to the points prompt when the section has no content plan: its points are one list, with no parts to group them by. */
export const POINTS_NO_PLAN_NOTE = `NO PLANNED SUB-SECTIONS
This section has no planned sub-sections. Work out its points from its heading, its purpose and the expectations it owes, in the order the reader needs them. This replaces steps 2 and 6: do not group the points by part, and do not suggest sub-sections. Leave "sub_section" and "extra_sub_sections" out of the answer.`;

/** Added to every draft prompt: sources are linked in the text, so the writer can open each one and decide whether to keep it. */
export const DRAFT_LINKS_NOTE = `INLINE SOURCES
When the text uses a fact, figure or finding from a research item, link it in line as a markdown link, [text](URL), on the source's name or on the phrase that carries the fact. Take the URL from that item's "url" line in <section_research>. Use only URLs given there and never invent one. Link a source once per paragraph at most. An item with no url is not linked.`;

/** Added to the draft prompt when the section has talking points (the Writing step's prepare run). */
export const DRAFT_POINTS_NOTE = `TALKING POINTS
<talking_points> lists what this section must address, each with the direction for it and its evidence. Address every point, in order, following the planned structure. Use the evidence given and say where it comes from. A point marked "no evidence" is the writer's own view: write it as a view and add no facts. Do not number the points or write the section as a list of them.`;

/** What the section is meant to cover, for the AI: its talking points (with evidence cited as [n]), or the hand-made brief. */
export async function sectionGuide(piece: Piece, section: Awaited<ReturnType<typeof sectionFor>>["section"]): Promise<{ points: boolean; guide: string }> {
  const points = section.points?.points?.length ? section.points.points : null;
  if (points) {
    // The evidence is cited by the same [n] as in <section_research>.
    const numbered = await approvedItems(piece.id, section.id);
    const nOf = (id: string) => numbered.find((i) => i.id === id)?.n;
    return {
      points: true,
      guide: `<talking_points>\n${points.map((p, i) => {
        const cites = p.refs.map(nOf).filter((n): n is number => n !== undefined).map((n) => ` [${n}]`).join("");
        return `${i + 1}. ${p.point}${p.direction ? ` | direction: ${p.direction}` : ""}${p.evidence ? ` | evidence: ${p.evidence}${cites}` : " | no evidence"}${p.sub_section ? ` | for: ${p.sub_section}` : ""}`;
      }).join("\n")}\n</talking_points>`,
    };
  }
  return { points: false, guide: `<brief>\n${(section.brief ?? []).map((b) => `- ${b.text}`).join("\n") || "(no brief: write from the section and research)"}\n</brief>` };
}

export async function prepareDraft(userId: string, body: AiBody): Promise<Prepared> {
  const { piece, section } = await sectionFor(userId, body);
  requireStep(piece, on(piece, "writing.ai_draft"), "AI drafting");
  if (!section.points?.points?.length && !section.brief?.length && on(piece, "sections.brief")) throw new UserError("Confirm the brief first.");
  // Wiring for drafting: section, outline, section research, core voice, format profile, and the talking points
  // (or the brief for a section prepared by hand).
  const single = isOneSection(setting<string>(piece, "outline.mode"));
  const beats = setting<string>(piece, "outline.mode") === "beats";
  const context = await contextFor(piece,
    single ? ["brief", "piece_items", "core_voice", "format_profile", "voice_memory"]
      : ["outline", "section_items", "core_voice", "format_profile", "voice_memory"], section);
  const { points: hasPoints, guide } = await sectionGuide(piece, section);
  const points = hasPoints ? [true] : null;
  const parent = await hasSubHeadings(piece, section);
  // With no content plan the AI chooses the form, so it is told the format: a script or a thread has no tables.
  const form = !single && !parent && !section.structure?.length;
  const format = form ? await formatName(piece) : "";
  const user = `${context}\n\n${guide}`;
  const draftSystem = (await promptSet(piece.company_id))("draft", DRAFT_SYSTEM) + `\n\n${beats ? DRAFT_BEATS_NOTE : single ? DRAFT_ONE_SECTION_NOTE : section.level === 3 ? DRAFT_SUBHEADING_NOTE : parent ? DRAFT_PARENT_NOTE : DRAFT_HEADINGS_NOTE}\n\n${DRAFT_PROSE_NOTE}\n\n${DRAFT_LINKS_NOTE}` + (form ? `\n\n${DRAFT_FORM_NOTE}${format ? `\nThis piece's format: ${format}.` : ""}` : "") + (points ? `\n\n${DRAFT_POINTS_NOTE}` : "") + `\n\n${COMPANY_RULES_NOTE}`;
  return task<{ text: string }>("section_draft", "write", piece, userId, draftSystem, user, obj({ text: str }), parent ? 1500 : points ? 3500 : 2500,
    async (data, cost, model) => {
      const patch: Record<string, unknown> = { ai_draft: data.text };
      if (!section.content.trim()) patch.content = data.text;
      const { error } = await admin.from("piece_sections").update(patch).eq("id", section.id);
      if (error) throw error;
      await logEvent(piece, userId, "section_ai_drafted", { section: section.id });
      return { text: data.text, replaced: !section.content.trim(), cost_usd: cost, model };
    });
}

// ---------------------------------------------------------------------------
// Revising a section from the writer's feedback, as small edits the writer accepts one by one
// ---------------------------------------------------------------------------

export const REVISE_SYSTEM = `ROLE
You revise part of one section of a B2B article, following the writer's feedback. You change as little as the feedback needs, and the writer accepts or ignores each change.

WHAT YOU RECEIVE
- <section>: the heading, purpose and planned structure. <outline>: the whole article's plan.
- <talking_points> or <brief>: what the section is meant to cover.
- <section_research>: numbered approved items, each with its url.
- <core_voice>, <format_profile>, <voice_memory>: how the company writes.
- <feedback>: what the writer wants changed.
- <scope>: whether the change is limited to the whole section, one part of it, or a selected passage, and which passage.
- <text>: the whole section as it is now, in Markdown.

STEPS
1. Read the feedback and decide exactly which passages it affects. Stay inside <scope>.
2. For each, write the smallest edit that does what the writer asked, in the company's voice, keeping the surrounding text, links and formatting.
3. Return edits, not a rewrite of the section.

EDIT FIELDS
- original: the passage to replace, copied EXACTLY from <text>, Markdown marks included, and long enough to appear only once.
- replacement: the new passage, in Markdown.
- reason: a few words on what it does.

RULES
- When <scope> is a part or a selection, every "original" must lie inside the passage given there. Never edit outside it.
- Change only what the feedback asks for. Do not reword for style, and do not touch sentences the feedback doesn't mention.
- New facts, figures, names and dates come only from <section_research>. Keep the inline source links, [text](URL), on facts you keep or add, and never invent a URL or a fact.
- Keep the heading levels: ### and ####, never ## or #.
- If the feedback needs something you don't have (a fact the research lacks), make no edit for that part and say so in "reply".
- At most 10 edits.

OUTPUT
- reply: 1 or 2 sentences: what you changed, and anything you couldn't do and why.
- edits: the list of edits. Empty when nothing should change.`;

const reviseSchema = obj({
  reply: str,
  edits: list(obj({ original: str, replacement: str, reason: str })),
});

export type ReviseScope = "section" | "part" | "selection";
export interface ReviseRequest { text: string; feedback: string; scope: ReviseScope; excerpt: string }

/** Reads and checks what the writer sent: the text they see now, what they want changed, and how far the change may reach. */
export function readReviseRequest(body: AiBody): ReviseRequest {
  // What the writer sees now (it may not be saved yet), what they want, and how far the change may reach.
  const text = (body.text ?? "");
  const feedback = (body.feedback ?? "").trim();
  if (!text.trim()) throw new UserError("There is no text to revise yet.");
  if (!feedback) throw new UserError("Say what should change.");
  if (text.length > 60_000 || feedback.length > 4_000) throw new UserError("That is too long to revise in one go.");
  const scope: ReviseScope = body.scope === "selection" ? "selection" : body.scope === "part" ? "part" : "section";
  const excerpt = scope === "section" ? "" : (body.excerpt ?? "");
  if (scope !== "section" && !excerpt.trim()) throw new UserError("Select the passage to revise first.");
  if (scope !== "section") {
    // The passage must be in the text, and only once: otherwise "inside the passage" would be ambiguous.
    const first = text.indexOf(excerpt.trim());
    if (first < 0) throw new UserError("The selected passage has changed. Select it again.");
    if (text.indexOf(excerpt.trim(), first + 1) >= 0) throw new UserError("That passage appears more than once. Select a little more of it, so it is unique.");
  }
  return { text, feedback, scope, excerpt };
}

/**
 * Keeps only the edits that can be applied cleanly: the passage is really there, once, and (for a part or a selection)
 * inside the passage the writer pointed at. Edits that overlap an earlier one are dropped.
 */
export function usableEdits(
  rawEdits: { original: string; replacement: string; reason: string }[],
  { text, scope, excerpt }: Pick<ReviseRequest, "text" | "scope" | "excerpt">,
): { original: string; replacement: string; reason: string }[] {
  const found = rawEdits.flatMap((e) => {
    const original = e.original;
    if (!original.trim() || original === e.replacement) return [];
    const at = text.indexOf(original);
    if (at < 0 || text.indexOf(original, at + 1) >= 0) return [];
    if (scope !== "section") {
      // For a part or a selection the edit must lie inside the passage the writer chose.
      const from = text.indexOf(excerpt.trim());
      if (from < 0 || at < from || at + original.length > from + excerpt.trim().length) return [];
    }
    return [{ at, end: at + original.length, original, replacement: e.replacement, reason: e.reason.trim() }];
  }).sort((a, b) => a.at - b.at);
  const edits: { original: string; replacement: string; reason: string }[] = [];
  let upTo = -1;
  for (const e of found) {
    if (e.at < upTo) continue;
    upTo = e.end;
    edits.push({ original: e.original, replacement: e.replacement, reason: e.reason });
  }
  return edits;
}

export async function prepareRevise(userId: string, body: AiBody): Promise<Prepared> {
  const { piece, section } = await sectionFor(userId, body);
  requireStep(piece, on(piece, "writing.ai_draft"), "AI revision");
  if (section.status === "written") throw new UserError("This section is marked written. Reopen it to revise it.");
  const { text, feedback, scope, excerpt } = readReviseRequest(body);

  const single = isOneSection(setting<string>(piece, "outline.mode"));
  // Wiring: section, outline, section research (with urls), core voice, format profile, voice memory, the points or brief.
  const beats = setting<string>(piece, "outline.mode") === "beats";
  const context = await contextFor(piece,
    single ? ["brief", "piece_items", "core_voice", "format_profile", "voice_memory"]
      : ["outline", "section_items", "core_voice", "format_profile", "voice_memory"], section);
  const { guide } = await sectionGuide(piece, section);
  const scopeText = scope === "section"
    ? `section: the whole section may change.`
    : `${scope}: change only this passage.\n<passage>\n${excerpt.trim()}\n</passage>`;
  const user = `${context}\n\n${guide}\n\n<feedback>\n${feedback}\n</feedback>\n\n<scope>\n${scopeText}\n</scope>\n\n<text>\n${text}\n</text>`;
  const system = `${(await promptSet(piece.company_id))("revise", REVISE_SYSTEM)}${beats ? `\n\n${DRAFT_BEATS_NOTE}` : single ? `\n\n${REVISE_ONE_SECTION_NOTE}` : ""}\n\n${DRAFT_LINKS_NOTE}\n\n${COMPANY_RULES_NOTE}`;
  return task<{ reply: string; edits: { original: string; replacement: string; reason: string }[] }>(
    "section_revise", "write", piece, userId, system, user, reviseSchema, 3000,
    async (data, cost, model) => {
      const edits = usableEdits(data.edits, { text, scope, excerpt });
      await logEvent(piece, userId, "section_revision_proposed", { section: section.id, scope, edits: edits.length });
      return { reply: data.reply, edits: edits.slice(0, 10), cost_usd: cost, model };
    });
}

// ---------------------------------------------------------------------------
// Editing a section to sound like one of the company's leaders, as small edits the writer accepts one by one
// ---------------------------------------------------------------------------

export const VOICE_SYSTEM = `ROLE
You edit text so it sounds like a named company leader wrote it, without changing what it says. The writer accepts or ignores each change.

WHAT YOU RECEIVE
- <voice>: the leader's name, role and a description of how they write.
- <heading>: the section's heading, for context only.
- <text>: the section as it is now, in Markdown.

STEPS
1. Read the whole text first.
2. Read the description of how the leader writes.
3. Find the passages whose wording, sentence length, rhythm or opening differ from that voice.
4. For each, write the smallest edit that makes it sound like them. Leave passages that already fit alone.

EDIT FIELDS
- original: the passage to replace, copied EXACTLY from <text>, Markdown marks included, and long enough to appear only once.
- replacement: the new passage, in Markdown.
- reason: a few words on what it does.

RULES
- Change wording, rhythm and openings only. Every fact, number, name, date, quote and link stays exactly as it is.
- Never add a claim, example or source that is not already in the text.
- Keep the Markdown: heading levels, lists, links and emphasis.
- Do not invent traits the description does not give.
- At most 20 edits.

OUTPUT
- reply: 1 or 2 sentences: how the text now reads, or why nothing needed changing.
- edits: the list of edits. Empty when the text already fits the voice.`;

export async function prepareVoice(userId: string, body: AiBody): Promise<Prepared> {
  const { piece, section } = await sectionFor(userId, body);
  if (section.status === "written") throw new UserError("This section is marked written. Reopen it to edit it.");
  const text = (body.text ?? "");
  if (!text.trim()) throw new UserError("There is no text to edit yet.");
  if (text.length > 60_000) throw new UserError("That section is too long to edit in one go.");
  const { data: voice } = await admin.from("leader_voices").select("name, role, profile")
    .eq("id", (body.voice_id ?? "")).eq("company_id", piece.company_id).maybeSingle();
  if (!voice) throw new UserError("That leader voice no longer exists. Choose one again.");
  if (!String(voice.profile ?? "").trim()) throw new UserError(`${voice.name} has no description of how they write yet. Add one on the Leader voices page.`);
  const who = String(voice.role ?? "").trim() ? `${voice.name} (${String(voice.role).trim()})` : String(voice.name);
  const user = `<voice>
${who}

HOW ${String(voice.name).toUpperCase()} WRITES
${String(voice.profile).trim()}
</voice>

<heading>
${section.heading}
</heading>

<text>
${text}
</text>`;
  const system = `${(await promptSet(piece.company_id))("voice_edit", VOICE_SYSTEM)}

${DRAFT_LINKS_NOTE}`;
  return task<{ reply: string; edits: { original: string; replacement: string; reason: string }[] }>(
    "section_voice", "write", piece, userId, system, user, reviseSchema, 4000,
    async (data, cost, model) => {
      // Keep only edits that apply cleanly: the passage is in the text exactly once, and no two edits overlap.
      const found = data.edits.flatMap((e) => {
        if (!e.original.trim() || e.original === e.replacement) return [];
        const at = text.indexOf(e.original);
        if (at < 0 || text.indexOf(e.original, at + 1) >= 0) return [];
        return [{ at, end: at + e.original.length, original: e.original, replacement: e.replacement, reason: e.reason.trim() }];
      }).sort((a, b) => a.at - b.at);
      const edits: { original: string; replacement: string; reason: string }[] = [];
      let upTo = -1;
      for (const e of found) {
        if (e.at < upTo) continue;
        upTo = e.end;
        edits.push({ original: e.original, replacement: e.replacement, reason: e.reason });
      }
      await logEvent(piece, userId, "section_voice_proposed", { section: section.id, edits: edits.length });
      return { reply: data.reply, edits: edits.slice(0, 20), cost_usd: cost, model };
    });
}

/** Records that the writer accepted AI-suggested revisions in a section. No model call, no cost. */
export async function logRevision(userId: string, body: AiBody) {
  const { piece, section } = await sectionFor(userId, body);
  const edits = Math.max(0, Math.min(50, Number(body.edits) || 0));
  await logEvent(piece, userId, "section_revision_accepted", { section: section.id, edits });
  return { ok: true };
}

// ---------------------------------------------------------------------------
