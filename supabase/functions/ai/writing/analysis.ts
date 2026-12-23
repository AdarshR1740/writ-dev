// Analysis before the outline: the alignment check, the fixes for what it found, and the check that the fixes closed it.
// Moved out of ai/writing.ts without changes to what the tasks do.

import { UserError } from "../../_shared/cors.ts";
import { admin } from "../../_shared/supabase.ts";
import { type OutlineRowDb, approvedItems, sectionTexts, contextFor, on, requireStep, setting, logEvent } from "../../_shared/context.ts";
import { type Prepared } from "../prepared.ts";
import { promptSet } from "../../_shared/prompt-overrides.ts";
import { outlinePrefix } from "../../_shared/assemble.ts";
import { isOneSection } from "../../_shared/outline.ts";
import { type AiBody } from "../../_shared/schemas.ts";
import { str, obj, list, pieceFor, task } from "./common.ts";

// ---------------------------------------------------------------------------
// Analysis (before the outline)
// ---------------------------------------------------------------------------

export const ANALYSIS_SYSTEM = `ROLE
You check whether a piece of B2B content is still on the topic it started with, before it is outlined. You do not write the piece.

WHAT YOU RECEIVE
- <brief>: the original intent: the title, topic, primary keyword and goal the piece started with.
- <reader_contract>: the current intent: the core question and the points the piece owes the reader.
- <approved_research>: numbered items, written [1], [2], and so on. They are references for drafting later. Do not judge the sources, their quality, their wording or whether they agree with each other.

STEPS
1. Write the original intent down for yourself in one line, from the brief's topic and primary keyword.
2. Compare the reader contract with it. Does the core question, and each point, still serve that intent?
3. Compare the approved research with the intent and with the contract. Taken together, does it cover what the piece is about, or has it moved onto a neighbouring subject?
4. Report what you found, in the parts below.

THE PARTS
- alignment: "verdict" is "aligned" when the contract and research both match the original intent, "partly" when some of either has moved away, "drifted" when most has. "summary" is one or two sentences naming the original intent and how the current contract and research relate to it.
- drift: places where the contract or the research moves away from the original intent. Describe each by theme, not item by item: one entry for a group of research that covers the same neighbouring subject, one for a contract point that has moved. Entry: "text" says what moved away and where (which contract point, or what that part of the research covers); "items" lists the numbers of the items in that group, as references only, and is empty when it is about the contract alone; "points" lists the numbers of the contract expectations involved, numbered as in <reader_contract>, and is empty when it is about the research alone.
- gaps: important questions that the original intent implies for this reader and that no approved item answers. Entry: "text" names the gap; "expert_question" is ONE specific question the company's own expert could answer from experience; "points" lists the numbers of the contract expectations the gap belongs to, numbered as in <reader_contract>, or is empty.
- contract_suggestions: changes to the reader contract that would bring it back in line with the original intent, such as a point to add, narrow or drop. Entry: "change" says what to change; "why" says why. The writer decides.

RULES
- Judge fit with the topic only. Use only the brief, the contract and the approved items. Don't bring in outside facts.
- Never comment on a source: not on whether it is reliable, a vendor, secondary, dated or one-sided, and not on whether its figures can be trusted. Say what the research covers or lacks, nothing about where it came from.
- Be concrete and brief: one or two sentences per entry.
- Never write item numbers or point numbers inside "text". Say what the research covers, not which item; the numbers go in "items" and "points" only.
- Report only gaps that matter: at most four. Do not list a gap just because a contract point has little research behind it; list it when the missing material would change what the piece can say. Merge gaps that share a cause.
- If there is nothing real for a part, return an empty list for it. Never pad. A verdict of "aligned" with empty lists is a good answer.`;

const analysisSchema = obj({
  alignment: obj({ verdict: { type: "string", enum: ["aligned", "partly", "drifted"] }, summary: str }),
  drift: list(obj({ text: str, items: list({ type: "integer" }), points: list({ type: "integer" }) })),
  gaps: list(obj({ text: str, expert_question: str, points: list({ type: "integer" }) })),
  contract_suggestions: list(obj({ change: str, why: str })),
});

export async function prepareAnalysis(userId: string, body: AiBody): Promise<Prepared> {
  const piece = await pieceFor(userId, body);
  requireStep(piece, on(piece, "analysis.enabled"), "Analysis");
  if (!["outline", "writing", "done"].includes(piece.stage)) throw new UserError("Finish research first.");
  // Wiring: brief, contract and approved research as plain statements (no source details, since sources aren't
  // judged here). No voice.
  const context = await contextFor(piece, ["brief", "contract", "piece_items_plain"]);
  // The ids behind the numbers the model will use, so the screen can open "item 4" or "point 2" even after the
  // lists change.
  const itemIds = (await approvedItems(piece.id)).map((i) => i.id);
  const { data: contractRow } = await admin.from("piece_contracts").select("expectations").eq("piece_id", piece.id).maybeSingle();
  const pointIds = ((contractRow?.expectations ?? []) as { id: string }[]).map((e) => e.id);
  const off = [
    ["gaps", "analysis.gaps"],
    ["contract_suggestions", "analysis.contract_suggestions"],
  ].filter(([, path]) => !on(piece, path)).map(([field]) => field);
  const base = (await promptSet(piece.company_id))("analysis", ANALYSIS_SYSTEM);
  const system = off.length ? `${base}\n\nThis format doesn't use: ${off.join(", ")}. Return empty lists for those.` : base;
  return task<Record<string, unknown>>("analysis", "reason", piece, userId, system, context, analysisSchema, 2500,
    async (data, cost, model) => {
      const analysis = { ...data, item_ids: itemIds, point_ids: pointIds };
      const { error } = await admin.from("pieces").update({ analysis }).eq("id", piece.id);
      if (error) throw error;
      await logEvent(piece, userId, "analysis_run");
      return { analysis, cost_usd: cost, model };
    });
}

// ---------------------------------------------------------------------------
// Fixes for what the alignment check found
// ---------------------------------------------------------------------------

export const ANALYSIS_FIX_SYSTEM = `ROLE
You propose concrete fixes for a piece of B2B content whose reader contract and research have been checked against the topic the piece started with. You do not write the piece.

WHAT YOU RECEIVE
- <brief>: the original intent: the title, topic, primary keyword and goal.
- <reader_contract>: the core question and the numbered expectations (the scope points).
- <approved_research>: numbered items. Do not judge the sources, only whether an item fits the topic.
- <analysis>: what the alignment check found: the verdict, where the plan drifts, gaps and suggested contract changes.
- <outline>: the sections so far, each with the numbers of the scope points it covers.

STEPS
1. Read what the analysis found.
2. For each finding that one of the actions below can fix, propose the smallest change that fixes it.
3. Propose nothing for a finding that none of the actions can fix. A gap, for example, needs the company's own expert, so it is left alone.

THE ACTIONS
- reject_item: "item" is the number of approved research that is off the topic, taken from where the plan drifts. Rejecting keeps the item; the writer can restore it.
- edit_point: "point" is the number of a scope point that has drifted; "text" is its new wording. Keep what still fits.
- remove_point: "point" is a scope point that does not serve the original intent and cannot be fixed by rewording.
- add_point: "text" is a new scope point that the original intent needs and the contract lacks. To also add an outline section for it, fill "heading" and "purpose"; otherwise leave them empty.
- add_section: "points" lists the numbers of existing scope points that an open gap in <analysis> names and that no outline section covers; "heading" and "purpose" describe one new section that covers them and gives the gap a home. The heading is a reader-facing section title; the purpose says what the section tells the reader. Points that share a gap go in one section.

EVERY PROPOSAL HAS ALL FIELDS
Use 0 for "item" and "point", "" for "text", "heading" and "purpose", and [] for "points" when an action doesn't use them. "why" is one short plain sentence for the writer saying what the change fixes. Write it as you would explain it to a colleague: refer to things by what they are about ("the landing-page section", "the research on AI incidents"), never by a ref or a number, and never use the words "gap", "drift", "finding", "entry", "ref", "expectation" or "scope point". "resolves" lists the "ref" values (such as "drift-0" or "suggestion-1") of the entries in <analysis> that this change fully settles, so the writer's list can drop them; list none you are unsure of, and never invent a ref. A gap is never settled by these actions.

RULES
- Every proposal must answer a specific finding in <analysis>: an entry under drift, a suggested contract change, or an open gap whose scope point has no outline section yet. Do not look for improvements of your own. Fixing a finding once settles it; do not propose a second change for the same thing.
- add_section is only for scope points that an open gap names and that no section covers. It may be proposed when <outline> has no sections yet. Never propose a section for a point that already has one.
- If the verdict is "aligned", the analysis has no drift entries and no suggested contract changes, and no open gap names a scope point without a section, return an empty list.
- Judge fit with the topic only. Use only what you are given. Never invent facts and never reword research items.
- Never comment on a source's reliability.
- Propose at most 10 changes, fewer when fewer will do. If nothing needs fixing, return an empty list.
- Scope points are things the reader needs, in plain words, not tasks for the writer.
- Never remove the last scope point.`;

const FIX_TYPES = ["reject_item", "edit_point", "remove_point", "add_point", "add_section", "research_gap"] as const;

/** Added to the system prompt when the writer ticked "use AI to address these" for the gaps. */
export const RESEARCH_GAP_RULES = `

ONE MORE ACTION FOR THIS REQUEST
- research_gap: "text" is a short question for a web search; "resolves" holds the "ref" of the one open gap it is for. Judge each gap by what its description says is missing, not by the question put to the company's expert. Use it whenever the missing material is something published that a web search can find: how a method or check works, accepted practice or standards, regulator or platform guidance, what studies and vendors report. Many gaps have a general part (published practice) and a part only the company can answer (what it saw, did or measured): search for the general part and leave the rest to the expert. Skip a gap only when nothing about it could be found on the web, because it is entirely about the company's own results or decisions. At most one research_gap per gap. A search adds sources to the research; it does not settle the gap.
- This action may answer a gap in <analysis> even though the other rules say gaps are left alone.`;
const analysisFixSchema = obj({
  proposals: list(obj({
    type: { type: "string", enum: [...FIX_TYPES] },
    why: str,
    item: { type: "integer" },
    point: { type: "integer" },
    text: str,
    heading: str,
    purpose: str,
    points: list({ type: "integer" }),
    resolves: list(str),
  })),
});

/** One proposed change, with ids the screen can apply. */
interface FixProposal {
  id: string;
  type: (typeof FIX_TYPES)[number];
  why: string;
  item_id?: string;
  item_text?: string;
  point_id?: string;
  point_text?: string;
  /** New wording for edit_point, or the text of the point add_point creates. */
  text?: string;
  /** add_point: the id the new point will have, so a section can point at it. */
  new_point_id?: string;
  /** A new section, for add_section or add_point. */
  heading?: string;
  purpose?: string;
  point_ids?: string[];
  /** The findings (their "ref" in <analysis>) this change settles. */
  resolves?: string[];
  /** research_gap: the gap the search is for. */
  gap_text?: string;
}

function newPointId(): string {
  return crypto.randomUUID().slice(0, 8);
}

/** The outline, one line per section, with the numbers of the scope points each one covers. */
function coverageOutline(secs: OutlineRowDb[], points: { id: string }[]): string {
  return secs.map((s, i) => {
    const covers = points.flatMap((p, j) => (s.expectation_ids ?? []).includes(p.id) ? [j + 1] : []);
    return `${outlinePrefix(s, i + 1)}${s.heading}${s.purpose ? ` (${s.purpose})` : ""} covers points: ${covers.join(", ") || "none"}`;
  }).join("\n");
}

/** What the saved alignment check found, with the entries the writer settled or ignored left out. */
function openFindings(
  analysis: unknown,
  points: { id: string }[],
  secs: { expectation_ids?: unknown }[] | null,
  withGaps: boolean,
) {
  const found = analysis as {
    alignment?: { verdict?: string };
    drift?: unknown[];
    contract_suggestions?: unknown[];
    gaps?: { points?: number[]; ignored?: boolean }[];
  };
  // Gaps the writer ignored are left alone: no section is proposed for them.
  // The refs a proposal may name are the positions in the stored lists, counted before anything is filtered out.
  const validRefs = new Set<string>([
    ...(found.gaps ?? []).map((_, i) => `gap-${i}`),
    ...(found.drift ?? []).map((_, i) => `drift-${i}`),
    ...(found.contract_suggestions ?? []).map((_, i) => `suggestion-${i}`),
  ]);
  const settled = (x: unknown) => Boolean((x as { ignored?: boolean; resolved?: boolean }).ignored || (x as { resolved?: boolean }).resolved);
  // Gaps still open, by their ref and text, before the lists are filtered (a research_gap may only name one of these).
  // A gap already searched for isn't searched for again until the check is run again.
  const openGaps = new Map((found.gaps ?? []).flatMap((g, i) => (settled(g) || (g as { researched?: number }).researched
    ? [] : [[`gap-${i}`, (g as { text?: string }).text ?? ""] as [string, string]])));
  found.gaps = (found.gaps ?? []).filter((g) => !settled(g));
  found.drift = (found.drift ?? []).filter((d) => !settled(d));
  found.contract_suggestions = (found.contract_suggestions ?? []).filter((c) => !settled(c));
  // A section can only fix a gap: it must cover a scope point an open gap names and no section covers yet. Once it
  // exists the point is covered, so the same fix is never proposed twice.
  const covered = new Set((secs ?? []).flatMap((s) => s.expectation_ids as string[]));
  const gapPointIds = new Set((found.gaps ?? []).flatMap((g) => g.points ?? [])
    .map((n) => points[n - 1]?.id).filter((id): id is string => Boolean(id) && !covered.has(id)));
  const nothingToFix = found.alignment?.verdict === "aligned" && !found.drift?.length && !found.contract_suggestions?.length
    && gapPointIds.size === 0 && !(withGaps && openGaps.size > 0);
  return { validRefs, openGaps, gapPointIds, nothingToFix };
}

/** What the proposal builder needs to know about the piece and the check. */
export interface FixContext {
  items: { id: string; statement: string }[];
  points: { id: string; text: string }[];
  validRefs: Set<string>;
  openGaps: Map<string, string>;
  gapPointIds: Set<string>;
  canEditScope: boolean;
  canAddSections: boolean;
  maxPoints: number;
  withGaps: boolean;
  nothingToFix: boolean;
}

export type RawFix = { type: string; why: string; item: number; point: number; text: string; heading: string; purpose: string; points: number[]; resolves: string[] };

/** Turns the model's numbered proposals into ones the screen can apply, dropping any that don't fit or repeat. */
export function buildFixProposals(proposals: RawFix[], ctx: FixContext): FixProposal[] {
  const { items, points, validRefs, openGaps, gapPointIds, canEditScope, canAddSections, maxPoints, withGaps, nothingToFix } = ctx;
  const out: FixProposal[] = [];
  const usedItems = new Set<string>();
  const usedPoints = new Set<string>();
  const sectionPoints = new Set<string>();
  const usedGaps = new Set<string>();
  let removed = 0;
  let added = 0;
  // An "aligned" check with nothing under drift or suggestions has nothing to fix, whatever the model says.
  for (const p of nothingToFix ? [] : proposals.slice(0, 10)) {
    const why = p.why.trim();
    const heading = p.heading.trim();
    const purpose = p.purpose.trim();
    const text = p.text.trim();
    const id = `${p.type}-${out.length + 1}`;
    // Which findings this change settles, kept only when they are real ones.
    // Only evidence settles a gap, and a search only adds items to review, so no proposal settles one. A
    // research_gap names its gap here only to say which gap the search is for.
    const named = [...new Set((p.resolves ?? []).filter((r) => validRefs.has(r)))];
    const resolves = p.type === "research_gap" ? named : named.filter((r) => !r.startsWith("gap-"));
    if (p.type === "reject_item") {
      const it = items[p.item - 1];
      if (!it || usedItems.has(it.id)) continue;
      usedItems.add(it.id);
      out.push({ id, type: p.type, why, item_id: it.id, item_text: it.statement, resolves });
    } else if (p.type === "edit_point" || p.type === "remove_point") {
      const pt = points[p.point - 1];
      if (!canEditScope || !pt || usedPoints.has(pt.id)) continue;
      if (p.type === "edit_point" && (!text || text === pt.text.trim())) continue;
      if (p.type === "remove_point" && points.length - removed <= 1) continue;
      usedPoints.add(pt.id);
      if (p.type === "remove_point") removed++;
      out.push({ id, type: p.type, why, point_id: pt.id, point_text: pt.text, resolves, ...(p.type === "edit_point" ? { text } : {}) });
    } else if (p.type === "add_point") {
      if (!canEditScope || !text || points.length - removed + added >= maxPoints) continue;
      added++;
      out.push({ id, type: p.type, why, text, new_point_id: newPointId(), resolves, ...(canAddSections && heading ? { heading, purpose } : {}) });
    } else if (p.type === "add_section") {
      const ids = [...new Set(p.points.map((n) => points[n - 1]?.id).filter((x): x is string => Boolean(x)))]
        .filter((x) => gapPointIds.has(x) && !sectionPoints.has(x));
      if (!canAddSections || !heading || !ids.length) continue;
      ids.forEach((x) => sectionPoints.add(x));
      out.push({ id, type: p.type, why, heading, purpose, point_ids: ids, resolves });
    } else if (p.type === "research_gap") {
      // One search per open gap, and only when the writer asked for it. Never counted as settling the gap here:
      // the search adds items to review, and the next check says whether the gap is closed.
      const gapRef = resolves.find((r) => openGaps.has(r) && r.startsWith("gap-"));
      if (!withGaps || !gapRef || !text || usedGaps.has(gapRef)) continue;
      usedGaps.add(gapRef);
      out.push({ id, type: p.type, why, text, gap_text: openGaps.get(gapRef), resolves: [gapRef] });
    }
  }
  return out;
}

export async function prepareAnalysisFix(userId: string, body: AiBody): Promise<Prepared> {
  const piece = await pieceFor(userId, body);
  requireStep(piece, on(piece, "analysis.enabled"), "Analysis");
  const { data: row } = await admin.from("pieces").select("analysis, outline_confirmed_at, stage").eq("id", piece.id).single();
  if (row?.stage !== "outline" || row.outline_confirmed_at) throw new UserError("Fixes can be applied before the outline is confirmed.");
  if (!row.analysis) throw new UserError("Run the alignment check first.");

  const items = await approvedItems(piece.id);
  const { data: c } = await admin.from("piece_contracts").select("expectations").eq("piece_id", piece.id).maybeSingle();
  const points = (c?.expectations ?? []) as { id: string; text: string }[];
  // The check's numbers ([3], "point 2") belong to the research and scope as they were when it ran. If either has
  // changed since, they no longer line up, so the check has to be run again first.
  const ran = row.analysis as { item_ids?: string[]; point_ids?: string[] };
  if (ran.item_ids?.join() !== items.map((i) => i.id).join() || ran.point_ids?.join() !== points.map((x) => x.id).join()) {
    throw new UserError("The research or scope has changed since the check. Run the check again first.");
  }
  const { data: secs } = await sectionTexts<OutlineRowDb>(piece.id, "heading, purpose, expectation_ids");
  const outline = coverageOutline(secs ?? [], points);
  const context = `${await contextFor(piece, ["brief", "contract", "piece_items_plain", "analysis"])}\n\n<outline>\n${outline || "(no sections yet)"}\n</outline>`;

  const canEditScope = setting<string>(piece, "contract.mode") !== "off";
  const canAddSections = !isOneSection(setting<string>(piece, "outline.mode"));
  const withGaps = body.include_gaps === true;
  const { validRefs, openGaps, gapPointIds, nothingToFix } = openFindings(row.analysis, points, secs, withGaps);
  const maxPoints = setting<string>(piece, "contract.mode") === "lite" ? 2 : 7;
  const ctx: FixContext = { items, points, validRefs, openGaps, gapPointIds, canEditScope, canAddSections, maxPoints, withGaps, nothingToFix };
  const system = (await promptSet(piece.company_id))("analysis_fix", ANALYSIS_FIX_SYSTEM)
    + (canEditScope ? "" : "\n\nThis format has no scope: do not propose edit_point, remove_point or add_point.")
    + (canAddSections ? "" : "\n\nThis format has no outline sections: do not propose add_section, and leave heading and purpose empty.")
    + (withGaps ? RESEARCH_GAP_RULES : "");

  return task<{ proposals: RawFix[] }>(
    "analysis_fix", "reason", piece, userId, system, context, analysisFixSchema, 2500,
    async (data, cost, model) => {
      const out = buildFixProposals(data.proposals, ctx);
      await logEvent(piece, userId, "analysis_fixes_proposed", { count: out.length });
      return { proposals: out, cost_usd: cost, model };
    });
}

// ---------------------------------------------------------------------------
// Checking whether the fixes closed what the alignment check found
// ---------------------------------------------------------------------------

export const ANALYSIS_VERIFY_SYSTEM = `ROLE
You check whether the changes made to a piece of B2B content settled the problems an earlier alignment check found. You do not look for new problems.

WHAT YOU RECEIVE
- <brief>, <reader_contract>, <approved_research>, <outline>: the piece as it is now.
- <findings_to_check>: the problems found earlier. Each has a "ref", a "kind", a description, and what has been done about it since.

STEPS
For each finding, decide whether it is now closed.
- gap: closed only when <approved_research> now holds material that answers what the gap says is missing. An outline section alone does not close a gap, and neither does a search whose results do not answer it.
- adjustment (research that drifted off the topic, or a suggested change to a scope point): closed when the scope point now says what the finding asked for, or the research that drifted is no longer approved.

RULES
- Judge only the listed findings, and only against what you are given. Never add a finding and never raise anything new.
- Judge fit with the topic, not the quality of sources. Never comment on a source's reliability.
- When unsure, answer "open": a finding is closed only when the material is clearly there.
- "reason" is one short plain sentence for the writer. Refer to things by what they are about, never by a ref or a number, and never use the words "gap", "drift", "finding" or "entry".
- Return one result for every finding, with its exact ref.`;

const analysisVerifySchema = obj({
  results: list(obj({ ref: str, closed: { type: "boolean" }, reason: str })),
});

type VerifyEntry = { text?: string; change?: string; why?: string; points?: number[]; items?: number[]; ignored?: boolean; resolved?: boolean; researched?: number; sectioned?: boolean };
type VerifyFinding = { ref: string; kind: string; description: string; scope_points?: string[]; done_since?: string[] };

/** The findings of the saved check that are still open, each with what has been done about it since. */
function openVerifyFindings(analysis: unknown, approvedIds: Set<string>, points: { id: string; text: string }[]): VerifyFinding[] {
  type Entry = VerifyEntry;
  const a = analysis as { gaps?: Entry[]; drift?: Entry[]; contract_suggestions?: Entry[]; item_ids?: string[]; point_ids?: string[] };
  // The check numbered scope points as they were; map each number to the point's current wording.
  const pointTexts = (nums: number[] = []) => nums.flatMap((n) => {
    const p = points.find((x) => x.id === a.point_ids?.[n - 1]);
    return p ? [p.text] : [];
  });

  // The refs are positions in the saved lists, counted before anything is skipped (the screen uses the same ones).
  const findings: VerifyFinding[] = [];
  const open = (x: Entry) => !x.ignored && !x.resolved;
  (a.gaps ?? []).forEach((g, i) => {
    if (!open(g)) return;
    const done: string[] = [];
    if (g.researched) done.push(`a web search added ${g.researched} sources to the approved research`);
    if (g.sectioned) done.push("an outline section was added for it");
    findings.push({ ref: `gap-${i}`, kind: "gap", description: g.text ?? "", scope_points: pointTexts(g.points), done_since: done });
  });
  (a.drift ?? []).forEach((d, i) => {
    if (!open(d)) return;
    const named = (d.items ?? []).map((n) => a.item_ids?.[n - 1]).filter((id): id is string => Boolean(id));
    const dropped = named.filter((id) => !approvedIds.has(id)).length;
    findings.push({
      ref: `drift-${i}`, kind: "adjustment", description: d.text ?? "", scope_points: pointTexts(d.points),
      done_since: named.length ? [`${dropped} of the ${named.length} research items it names are no longer approved`] : [],
    });
  });
  (a.contract_suggestions ?? []).forEach((s, i) => {
    if (!open(s)) return;
    findings.push({ ref: `suggestion-${i}`, kind: "adjustment", description: `${s.change ?? ""} (${s.why ?? ""})` });
  });
  return findings;
}

export async function prepareAnalysisVerify(userId: string, body: AiBody): Promise<Prepared> {
  const piece = await pieceFor(userId, body);
  requireStep(piece, on(piece, "analysis.enabled"), "Analysis");
  const { data: row } = await admin.from("pieces").select("analysis, outline_confirmed_at, stage").eq("id", piece.id).single();
  if (row?.stage !== "outline" || row.outline_confirmed_at) throw new UserError("Checking again works before the outline is confirmed.");
  if (!row.analysis) throw new UserError("Run the alignment check first.");

  const items = await approvedItems(piece.id);
  const approvedIds = new Set(items.map((i) => i.id));
  const { data: c } = await admin.from("piece_contracts").select("expectations").eq("piece_id", piece.id).maybeSingle();
  const points = (c?.expectations ?? []) as { id: string; text: string }[];
  const findings = openVerifyFindings(row.analysis, approvedIds, points);
  if (!findings.length) throw new UserError("Nothing is left to check.");

  const { data: secs } = await sectionTexts<OutlineRowDb>(piece.id, "heading, purpose, expectation_ids");
  const outline = coverageOutline(secs ?? [], points);
  const context = `${await contextFor(piece, ["brief", "contract", "piece_items_plain"])}\n\n<outline>\n${outline || "(no sections yet)"}\n</outline>\n\n<findings_to_check>\n${JSON.stringify(findings, null, 1)}\n</findings_to_check>`;
  const system = (await promptSet(piece.company_id))("analysis_verify", ANALYSIS_VERIFY_SYSTEM);

  return task<{ results: { ref: string; closed: boolean; reason: string }[] }>(
    "analysis_verify", "reason", piece, userId, system, context, analysisVerifySchema, 2000,
    async (data, cost, model) => {
      const valid = new Set(findings.map((f) => f.ref));
      const byRef = new Map<string, { closed: boolean; reason: string }>();
      for (const r of data.results) {
        if (valid.has(r.ref) && !byRef.has(r.ref)) byRef.set(r.ref, { closed: r.closed === true, reason: r.reason.trim() });
      }
      // Read the saved check again, so an Ignore made a moment ago isn't overwritten. Closed findings are marked
      // resolved; open ones keep the reason. Nothing else about the check changes.
      const { data: fresh } = await admin.from("pieces").select("analysis").eq("id", piece.id).single();
      const cur = fresh?.analysis as { gaps?: Record<string, unknown>[]; drift?: Record<string, unknown>[]; contract_suggestions?: Record<string, unknown>[] } | null;
      if (!cur) throw new UserError("The saved check is gone. Run the check again.");
      const mark = (list: Record<string, unknown>[] | undefined, prefix: string) => list?.map((x, i) => {
        const r = byRef.get(`${prefix}-${i}`);
        if (!r) return x;
        return r.closed ? { ...x, resolved: true, verify_note: undefined } : { ...x, verify_note: r.reason };
      });
      const next = { ...cur, gaps: mark(cur.gaps, "gap"), drift: mark(cur.drift, "drift"), contract_suggestions: mark(cur.contract_suggestions, "suggestion"), fixes_applied: true };
      const { error } = await admin.from("pieces").update({ analysis: next }).eq("id", piece.id);
      if (error) throw error;
      const closedRefs = [...byRef].filter(([, r]) => r.closed).map(([ref]) => ref);
      await logEvent(piece, userId, "analysis_verified", { closed: closedRefs.length, open: byRef.size - closedRefs.length });
      return { closed_refs: closedRefs, open: byRef.size - closedRefs.length, cost_usd: cost, model };
    });
}

// ---------------------------------------------------------------------------
