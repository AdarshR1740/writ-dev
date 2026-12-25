// The outline's alignment check: does the outline still fit the idea, and does it answer the core question?
// It advises only: it never changes the outline. Spec: docs/specs/outline-redesign.md, criteria 28 to 39.

import { UserError } from "../../_shared/cors.ts";
import { admin } from "../../_shared/supabase.ts";
import { type OutlineRowDb, type Piece, loadPiece, logEvent, requireStep, sectionTexts, setting } from "../../_shared/context.ts";
import { type Prepared } from "../prepared.ts";
import { promptSet } from "../../_shared/prompt-overrides.ts";
import { isOneSection } from "../../_shared/outline.ts";
import { type AiBody } from "../../_shared/schemas.ts";
import { str, obj, list, pieceFor, task } from "./common.ts";

export const ALIGNMENT_SYSTEM = `ROLE
You check the outline of one piece of B2B content before it is written. You say whether the outline still fits the idea the piece started from, and whether a reader who follows it gets an answer to the core question. You judge the plan. You do not rewrite it.

WHAT YOU RECEIVE
- <idea>: the title, and when the writer gave them the topic, primary keyword, goal and audience.
- <core_question> (sometimes): the one question the piece must answer for its reader.
- <scope_points> (sometimes): the numbered points the piece owes its reader.
- <outline>: the main sections in reading order, numbered. Each has a heading, and may have a direction (what the section does for the reader), the numbers of the scope points linked to it, and sub-headings.
Anything that is not there was left out on purpose. Do not judge it and do not mention it.

STEPS
1. Put the idea in one line for yourself: what the piece is about, for whom, and what it should lead to.
2. Go through the sections one at a time. Does the heading, with its direction, serve that idea? Does it do what its linked points ask?
3. Look at the outline as a whole. Does each section have its own job, and does the order make sense to this reader?
4. When there is a <core_question>, decide whether the sections together answer it.
5. Give the verdict.

WHAT COUNTS AS A PROBLEM
- A section about a neighbouring subject, or one that takes the piece away from the idea.
- A section that suits another reader or another goal than the ones given.
- A section whose heading and direction do not do what a linked point asks.
- Two sections that do the same job.
- A section the reader cannot follow yet, because what it builds on comes later.

WHAT IS NOT A PROBLEM
- A scope point that no section covers. The writer can already see that.
- A section with no direction, or with no linked point.
- Search, keywords, the wording of a heading, layout, length, the number of sections, or missing research and proof.

RULES
- Judge only what you are given. Do not bring in outside facts.
- Report only what would change the piece for its reader. An outline with no problems is a good answer. Never add one to fill the list.
- Say what is wrong and why it matters to this idea. Do not write a new heading, a new direction or a new outline.
- Name a section by its heading. Never write a section number or a point number in "title" or "text".

OUTPUT
- core_question (only when there is a <core_question>): "status" is "answered", "partly" or "not_answered". "text" is one sentence that names the sections that answer it, or says what is still missing.
- problems: at most 6, the most important first. "section" is the number of the main section it is about; for a sub-heading, the main section it is under; for two sections, the later one. "title" is a few words that name the section and the problem. "text" is one sentence that explains it.
- verdict: "matches" when nothing pulls the piece away from its idea, "mostly" when a few things do, "pulls_away" when the outline as a whole has become a different piece.`;

const CORE_STATUS = ["answered", "partly", "not_answered"] as const;
const VERDICTS = ["matches", "mostly", "pulls_away"] as const;
const MAX_PROBLEMS = 6;

/** What the AI answers. A main section goes by its number in the outline it was given. */
export interface RawAlignment {
  core_question?: { status: typeof CORE_STATUS[number]; text: string };
  problems: { section: number; title: string; text: string }[];
  verdict: typeof VERDICTS[number];
}

/** What is saved in pieces.outline_alignment, and shown in the app and through the connector. */
export interface Alignment {
  checked_at: string;
  verdict: typeof VERDICTS[number];
  /** Null when the piece has no core question. */
  core_question: { status: typeof CORE_STATUS[number]; text: string } | null;
  /** By section id, so that a section's number on the page is always the one it has now. */
  problems: { section_id: string; title: string; text: string }[];
  /** What the piece does not have, so the check could not use it. */
  skipped: ("goal" | "core_question" | "points")[];
  /** outline_basis() as it was when the check read the piece. A different one now means the result is out of date. */
  basis: { outline: string; scope: string };
}

/**
 * The result to save. A problem about a section that does not exist is dropped, and the verdict is made to agree with what is left:
 * nothing to look at is always "matches", and anything to look at never is.
 */
export function alignmentResult(
  raw: RawAlignment,
  read: { sectionIds: string[]; question: boolean } & Pick<Alignment, "skipped" | "basis">,
): Alignment {
  // Not every provider holds the model to the schema, so the shape is checked here.
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const core = read.question ? { status: raw?.core_question?.status as typeof CORE_STATUS[number], text: text(raw?.core_question?.text) } : null;
  if (!Array.isArray(raw?.problems) || (core && !(CORE_STATUS.includes(core.status) && core.text))) {
    throw new UserError("The AI gave an incomplete answer. Try the check again.", 502);
  }
  const problems = raw.problems
    .map((p) => ({ section_id: read.sectionIds[p?.section - 1], title: text(p?.title), text: text(p?.text) }))
    .filter((p) => p.section_id && p.title && p.text)
    .slice(0, MAX_PROBLEMS);
  const open = problems.length > 0 || (core !== null && core.status !== "answered");
  return {
    checked_at: new Date().toISOString(),
    verdict: !open ? "matches" : raw.verdict === "pulls_away" ? "pulls_away" : "mostly",
    core_question: core,
    problems,
    skipped: read.skipped,
    basis: read.basis,
  };
}

type Row = OutlineRowDb & { id: string };
type Point = { id: string; text: string };

const block = (name: string, lines: (string | false)[]) => `<${name}>\n${lines.filter(Boolean).join("\n")}\n</${name}>`;

/** The text the AI reads: only what the piece has, and the main sections numbered as they are on the page. */
function alignmentInput(piece: Piece, question: string, points: Point[], rows: Row[]): string {
  const linked = new Set(rows.flatMap((r) => r.expectation_ids ?? []));
  const line = (label: string, value: string) => Boolean(value?.trim()) && `${label}: ${value.trim()}`;
  let n = 0;
  const outline = rows.flatMap((r) => {
    if (r.level === 3) return [`   - Sub-heading: ${r.heading}${r.purpose ? ` (${r.purpose})` : ""}`];
    const covers = points.flatMap((p, i) => (r.expectation_ids?.includes(p.id) ? [i + 1] : []));
    return [
      `${++n}. ${r.heading}`,
      Boolean(r.purpose) && `   Direction: ${r.purpose}`,
      covers.length > 0 && `   Linked points: ${covers.join(", ")}`,
    ];
  });
  return [
    block("idea", [
      line("Title", piece.title), line("Topic", piece.topic), line("Primary keyword", piece.primary_keyword),
      line("Goal", piece.goal), line("Audience", piece.audience_notes),
    ]),
    question && block("core_question", [question]),
    // Marked here as well as ruled out in the prompt, so it holds when a company has its own version of the prompt.
    points.length > 0 && block("scope_points", points.map((p, i) =>
      `${i + 1}. ${p.text}${linked.has(p.id) ? "" : " (no section covers this yet; the writer can already see that)"}`)),
    block("outline", outline),
  ].filter(Boolean).join("\n\n");
}

export async function prepareAlignment(userId: string, body: AiBody): Promise<Prepared> {
  const { id } = await pieceFor(userId, body);
  // The fingerprints come first, and everything the check reads is read after them. A change made in between, or while the AI runs,
  // then shows as "out of date" instead of being missed.
  const { data: basis, error: basisError } = await admin.rpc("outline_basis", { target_piece: id });
  if (basisError) throw basisError;
  const piece = await loadPiece(id);
  requireStep(piece, !isOneSection(setting<string>(piece, "outline.mode")), "The alignment check");
  if (piece.outline_confirmed_at) throw new UserError("The outline is confirmed. Reopen it to check it again.");
  const { data: scope, error: scopeError } = await admin.from("piece_contracts").select("core_question, expectations").eq("piece_id", id).maybeSingle();
  if (scopeError) throw scopeError;
  const { data, error } = await sectionTexts<Row>(id, "id, position, heading, purpose, expectation_ids");
  if (error) throw error;
  const rows = data ?? [];
  const sectionIds = rows.filter((r) => r.level !== 3).map((r) => r.id);
  if (!sectionIds.length) throw new UserError("Add a section first.");

  const question = (scope?.core_question ?? "").trim();
  const points = (scope?.expectations ?? []) as Point[];
  const skipped: Alignment["skipped"] = [
    ...(piece.goal?.trim() ? [] : ["goal" as const]),
    ...(question ? [] : ["core_question" as const]),
    ...(points.length ? [] : ["points" as const]),
  ];
  const schema = obj({
    ...(question ? { core_question: obj({ status: { type: "string", enum: CORE_STATUS }, text: str }) } : {}),
    problems: list(obj({ section: { type: "integer" }, title: str, text: str })),
    verdict: { type: "string", enum: VERDICTS },
  });
  const system = (await promptSet(piece.company_id))("alignment", ALIGNMENT_SYSTEM);
  return task<RawAlignment>("alignment_check", "reason", piece, userId, system, alignmentInput(piece, question, points, rows), schema, 900,
    async (raw, cost, model) => {
      const alignment = alignmentResult(raw, { sectionIds, question: Boolean(question), skipped, basis });
      const { error: saveError } = await admin.from("pieces").update({ outline_alignment: alignment }).eq("id", id);
      if (saveError) throw saveError;
      await logEvent(piece, userId, "outline_alignment_check", { verdict: alignment.verdict, problems: alignment.problems.length });
      return { alignment, cost_usd: cost, model };
    });
}
