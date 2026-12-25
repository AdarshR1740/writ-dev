import type { SupabaseClient } from "@supabase/supabase-js";
import { isOneSection, type OutlineMode } from "../step-views.js";
import { flagOn } from "./checks.js";
import { UUID, WritError, must, type PieceRow, type SectionRow } from "./core.js";
import { findPiece, fromCard, mustBeSignedOff, relatedPieces, sectionRows, versionsOf, type CardOrigin } from "./read.js";
import { getSetup, pickCompany, pickFormat, type Recipe } from "./setup.js";

// ---------------------------------------------------------------------------------------------------------------------
// Finished pieces (docs/specs/mcp-finished-pieces.md): read one, confirm that it is still accurate, start a new version, and make
// new pieces from it. The database keeps the rules; what is here explains them before a call is refused.
// ---------------------------------------------------------------------------------------------------------------------

export const FINISHED_MIGRATION = "20261231000000_finished_pieces.sql";
type DbError = { code?: string; message: string };
const notApplied = (e: DbError) => e.code === "PGRST202" || /could not find the function/i.test(e.message);
const migrationHint = `This needs one database change in Writ that is not applied yet (migration ${FINISHED_MIGRATION}). Ask whoever runs Writ's database to apply it. Nothing was changed.`;
const ASK_FIRST = "Ask the writer first. On their yes, call again with writer_approved true.";
const ref = (p: { code: string; version: number }) => `${p.code} v${p.version}`;

type ResearchRow = {
  id: string; scope: string; section_key: string | null; source_id: string | null; card_id: string | null; statement: string; quote: string; source_type: string;
  secondary: boolean; quote_status: string; quote_check: string | null; quote_checked_at: string | null;
  sources: { title: string; url: string | null; published: string | null } | { title: string; url: string | null; published: string | null }[] | null; cards?: CardOrigin | CardOrigin[];
};
const RESEARCH = "id, scope, section_key, source_id, card_id, statement, quote, source_type, secondary, quote_status, quote_check, quote_checked_at, sources(title, url, published), cards(citation)";

/** A section's item is a copy of the piece's own: the same source or card, statement and quote are one fact. */
const factKey = (r: Pick<ResearchRow, "source_id" | "card_id" | "statement" | "quote">) => JSON.stringify([r.source_id, r.card_id, r.statement, r.quote]);

/** The approved research of a piece, one entry for each fact, with every copy of it. */
async function factsOf(db: SupabaseClient, pieceId: string) {
  const rows = must(await db.from("research_items").select(RESEARCH).eq("piece_id", pieceId).eq("status", "approved").order("created_at").order("id"), "Could not read the research") as unknown as ResearchRow[];
  const facts = new Map<string, { row: ResearchRow; ids: string[]; sections: string[] }>();
  // The piece's own item stands for the fact.
  for (const r of [...rows.filter((x) => x.scope === "piece"), ...rows.filter((x) => x.scope !== "piece")]) {
    const f = facts.get(factKey(r)) ?? { row: r, ids: [], sections: [] };
    f.ids.push(r.id);
    if (r.section_key) f.sections.push(r.section_key);
    facts.set(factKey(r), f);
  }
  return [...facts.values()];
}

/** A signed-off piece as a whole: its text, and every approved fact behind it once. */
export async function getFinishedPiece(db: SupabaseClient, named: string) {
  const piece = await findPiece(db, named);
  await mustBeSignedOff(db, piece, `This piece is not signed off yet (it is at ${piece.stage}). Use writ_get_piece.`);
  const [more, contract, rows, facts] = await Promise.all([
    db.from("pieces").select("final_text, review_due_at, last_reviewed_at, signed_off_at").eq("id", piece.id).maybeSingle(),
    db.from("piece_contracts").select("core_question, expectations").eq("piece_id", piece.id).maybeSingle(),
    sectionRows(db, piece.id, "id, heading, content"),
    factsOf(db, piece.id),
  ]);
  const p = must(more, "Could not read the piece") as { final_text: string | null; review_due_at: string | null; last_reviewed_at: string | null; signed_off_at: string | null };
  const sections = must(rows as { data: unknown; error: { message: string } | null }, "Could not read the sections") as unknown as Pick<SectionRow, "id" | "heading" | "content" | "level">[];
  return {
    code: piece.code, version: piece.version, title: piece.title, signed_off_at: p.signed_off_at, review_due_at: p.review_due_at, last_reviewed_at: p.last_reviewed_at,
    brief: { topic: piece.topic, goal: piece.goal, audience_notes: piece.audience_notes, primary_keyword: piece.primary_keyword },
    scope: contract.data ?? null,
    ...(p.final_text?.trim() ? { final_text: p.final_text, final_text_note: "This is the text that was signed off. The section text may be older." } : {}),
    sections: sections.map((s) => ({ id: s.id, heading: s.heading, level: s.level === 3 ? 3 : 2, text: s.content })),
    research: facts.map(({ row, sections: used }) => {
      const src = Array.isArray(row.sources) ? row.sources[0] : row.sources;
      const own = fromCard(row);
      return {
        id: row.id, statement: row.statement, quote: row.quote, type: row.source_type, secondary: row.secondary, quote_status: row.quote_status,
        ...(row.quote_check ? { quote_check: row.quote_check, quote_checked_at: row.quote_checked_at } : {}),
        source: src?.title ?? "", url: src?.url ?? "", published: src?.published ?? null, ...(own ? { internal: own.internal } : {}),
        used_in: sections.filter((s) => used.includes(s.id)).map((s) => s.heading),
      };
    }),
  };
}

/** Records that the writer says a piece is still accurate. The next review date comes from the company's interval. */
export async function confirmStillAccurate(db: SupabaseClient, named: string, note: string, approved: boolean) {
  if (!approved) throw new WritError(ASK_FIRST);
  if (note.trim().length > 1000) throw new WritError("The note has at most 1000 characters. Nothing was changed.");
  const piece = await findPiece(db, named);
  await mustBeSignedOff(db, piece, `This piece is not signed off yet (it is at ${piece.stage}). Use writ_get_piece.`);
  const newer = (await versionsOf(db, piece)).filter((v) => v.stage === "done" && v.version > piece.version).pop();
  if (newer) throw new WritError(`v${piece.version} was replaced by v${newer.version}. Confirm v${newer.version} instead.`);
  const r = await db.rpc("mark_reviewed", { target_piece: piece.id, note: note.trim() });
  if (r.error) throw new WritError(`Nothing was changed: ${r.error.message}.`);
  const after = must(await db.from("pieces").select("review_due_at").eq("id", piece.id).maybeSingle(), "The review is saved, but its next date could not be read") as { review_due_at: string | null };
  return { confirmed: true, code: piece.code, version: piece.version, next_review: after.review_due_at };
}

// --- A new version ---------------------------------------------------------------------------------------------------

export const REVISE_KINDS = ["correction", "full"] as const;
export interface Revision { kind: (typeof REVISE_KINDS)[number]; sections?: string[]; leave_out?: string[]; use_current_workflow?: boolean }

const idList = (ids: string[] | undefined, what: string) => {
  const list = [...new Set((ids ?? []).map((x) => x.trim().toLowerCase()))];
  for (const id of list) if (!UUID.test(id)) throw new WritError(`"${id}" is not ${what}. Nothing was changed.`);
  return list;
};
const quoted = (names: string[]) => names.map((n) => `"${n}"`).join(", ");

/** What has to be done, or done again, before the new version can be signed off. */
function stepsAgain(kind: Revision["kind"], recipe: Recipe) {
  const steps = kind === "full"
    ? [recipe.contract?.mode === "off" ? "" : "the scope", flagOn(recipe, "research.enabled") ? "the research" : "", isOneSection((recipe.outline?.mode ?? "free") as OutlineMode) && recipe.outline?.mode !== "beats" ? "" : "the outline", "every section"]
    : ["the sections that are opened"];
  return [...steps, flagOn(recipe, "checks.contract") ? "the final scope check" : "", flagOn(recipe, "checks.seo") || flagOn(recipe, "checks.geo") ? "the SEO and GEO checks" : "", flagOn(recipe, "checks.customer_approval") ? "the customer's approval" : "",
    recipe.image_prompts?.enabled ? "the image prompts" : "", "the sign-off"].filter(Boolean);
}

/** Says what a new version means. With the writer's yes, starts it. */
export async function revisePiece(db: SupabaseClient, named: string, a: Revision, approved: boolean) {
  const piece = await findPiece(db, named);
  const versions = await versionsOf(db, piece);
  const open = versions.find((v) => v.stage !== "done");
  if (open && versions.some((v) => v.stage === "done")) throw new WritError(`v${open.version} is in progress already. Finish it, or delete it in Writ. Nothing was changed.`);
  await mustBeSignedOff(db, piece, `This piece is not signed off yet (it is at ${piece.stage}), so it can still be changed as it is. Use writ_get_piece.`);
  const newest = versions[versions.length - 1];
  const correction = a.kind === "correction";
  if (correction && a.use_current_workflow) throw new WritError("A correction keeps the piece's own workflow. Leave out use_current_workflow, or choose kind full. Nothing was changed.");
  if (!correction && a.sections?.length) throw new WritError("sections is only for a correction: a full revision opens all of them. Nothing was changed.");
  if (a.use_current_workflow && !piece.format_id) throw new WritError("This piece has no format. Nothing was changed.");

  const [more, rows, facts, format, related] = await Promise.all([
    db.from("pieces").select("final_text").eq("id", piece.id).maybeSingle(),
    sectionRows(db, piece.id, "id, heading, points, brief"),
    factsOf(db, piece.id),
    a.use_current_workflow ? db.from("formats").select("recipe").eq("id", piece.format_id!).maybeSingle() : null,
    relatedPieces(db, versions.map((v) => v.id)),
  ]);
  const separate = Boolean((must(more, "Could not read the piece") as { final_text: string | null }).final_text?.trim());
  const sections = must(rows as { data: unknown; error: { message: string } | null }, "Could not read the sections") as unknown as Pick<SectionRow, "id" | "heading" | "points" | "brief">[];
  const one = sections.length === 1;
  const wanted = idList(a.sections, "a section id (use the ids from writ_get_finished_piece)");
  for (const id of wanted) if (!sections.some((s) => s.id === id)) throw new WritError(`Section ${id} is not in ${ref(piece)}. Nothing was changed.`);
  if (correction && !one && !wanted.length) throw new WritError("Name the sections to correct. Nothing was changed.");
  if (correction && !one && separate) throw new WritError("This piece was signed off with a separate final text. Start a full revision and compare the two. Nothing was changed.");
  const out = idList(a.leave_out, "a research item id (use the ids from writ_get_finished_piece)");
  for (const id of out) if (!facts.some((f) => f.ids.includes(id))) throw new WritError(`Research item ${id} is not an approved item of ${ref(piece)}. Nothing was changed.`);

  // Every copy of a fact goes with it, also the ones that the caller did not name.
  const dropped = facts.filter((f) => f.ids.some((id) => out.includes(id)));
  const gone = new Set(dropped.flatMap((f) => f.ids));
  const lost = sections.filter((s) => dropped.some((f) => f.sections.includes(s.id))
    || [...(s.points?.points ?? []), ...(s.brief ?? [])].some((p) => p.refs?.some((r) => gone.has(r)))).map((s) => s.heading);
  const recipe = (format ? (must(format, "Could not read the format") as { recipe: Recipe | null }).recipe : piece.recipe) ?? {};
  const opened = one ? sections : sections.filter((s) => wanted.includes(s.id));
  const about = {
    code: piece.code, from_version: piece.version, new_version: newest.version + 1, kind: a.kind,
    ...(newest.version > piece.version ? { newer_version: `v${newest.version} is newer than v${piece.version}. The new version will start from the text of v${piece.version}.` } : {}),
    kept: correction ? "The brief, the scope, the outline, the text and the talking points stay. Sections that are not opened stay marked as written." : "The brief, the scope, the outline and the text are copied, to be edited and confirmed again.",
    ...(correction ? { opened_sections: opened.map((s) => s.heading) } : {}),
    to_do: stepsAgain(a.kind, recipe),
    research_carried: facts.length - dropped.length, research_left_out: dropped.map((f) => f.row.statement),
    ...(lost.length ? { sections_that_used_it: lost } : {}),
    ...(separate ? { final_text: one ? "The new version starts from the separate final text that was signed off." : `v${piece.version} was signed off with a separate final text. Compare it with the sections before you write.` } : {}),
    ...(related.made_into.length ? { made_from_this_piece: related.made_into.map((p) => `${ref(p)} (${p.title})`) } : {}),
  };
  if (!approved) return { revised: false, ...about, note: `Nothing has changed yet. ${ref(piece)} stays signed off as it is. Tell the writer what the new version means, and ask. On their yes, call again with writer_approved true.` };

  // revise_piece is older than its present rules: ask for something that came with them, so that the old one never runs.
  if (!correction) {
    const there = await db.rpc("repurpose_plan_basis", { plan: "00000000-0000-0000-0000-000000000000" });
    if (there.error && notApplied(there.error)) throw new WritError(migrationHint);
  }
  const r = correction
    ? await db.rpc("correct_piece", { source_piece: piece.id, open_sections: wanted, leave_out: out })
    : await db.rpc("revise_piece", { source_piece: piece.id, use_current_recipe: a.use_current_workflow === true, carry: facts.filter((f) => !dropped.includes(f)).flatMap((f) => f.ids) });
  if (r.error) {
    if (notApplied(r.error)) throw new WritError(migrationHint);
    const busy = /^v(\d+) is in progress already/.exec(r.error.message);
    throw new WritError(busy ? `v${busy[1]} is in progress already. Finish it, or delete it in Writ. Nothing was changed.` : `Nothing was changed: ${r.error.message}.`);
  }
  return {
    revised: true, id: String(r.data), ...about,
    note: `${piece.code} v${about.new_version} is started. Read it (writ_get_piece) before you change anything. ${correction
      ? `Change ${quoted(about.opened_sections ?? [])} with the writer, then use the finish_piece workflow.` : "Go on with the new_piece workflow, from the step that it is at."}`,
  };
}

/** After a new version is signed off: what was made from the earlier ones. Never a reason for the sign-off itself to fail. */
export async function madeFromEarlier(db: SupabaseClient, piece: PieceRow): Promise<string | null> {
  if (!(piece.version > 1)) return null;
  try {
    const earlier = (await versionsOf(db, piece)).filter((v) => v.version < piece.version).map((v) => v.id);
    const codes = [...new Set((await relatedPieces(db, earlier)).made_into.map((p) => p.code))];
    return codes.length ? `Made from an earlier version: ${codes.join(", ")}. Offer to check them.` : null;
  } catch {
    return "Writ could not look up the pieces that were made from an earlier version. writ_get_piece shows them.";
  }
}

// --- Repurposing -----------------------------------------------------------------------------------------------------

export const SHAPES = ["split", "adapt", "combine"] as const;
export interface PlanInput {
  plan_id?: string; sources?: string[]; shape?: (typeof SHAPES)[number]; format?: string; instructions?: string;
  entries: { heading: string; angle?: string; notes?: string; research?: string[]; sections?: { heading: string; purpose?: string }[] }[];
  not_translated?: string[]; gaps?: string[];
}
type StoredEntry = { heading: string; angle: string; notes: string; item_ids: string[]; sections: { heading: string; purpose: string }[] };
type Plan = { id: string; company_id: string; shape: string; target_format_id: string; source_piece_ids: string[]; instructions: string; status: string; created_pieces: string[]; proposal: { entries?: StoredEntry[]; not_translated?: string[]; gaps?: string[] } | null };
const PLAN_COLUMNS = "id, company_id, shape, target_format_id, source_piece_ids, instructions, status, created_pieces, proposal";
const MAX_NEW = 10;

async function readPlan(db: SupabaseClient, id: string): Promise<Plan> {
  if (!UUID.test(id.trim())) throw new WritError("plan_id must be the id that writ_save_repurpose_plan gave.");
  const plan = must(await db.from("repurpose_plans").select(PLAN_COLUMNS).eq("id", id.trim()).maybeSingle(), "Plan") as unknown as Plan;
  if (plan.status === "created") {
    const made = must(await db.from("pieces").select("code").in("id", plan.created_pieces), "Could not read what the plan made") as { code: string }[];
    throw new WritError(`This plan was used already. It made ${made.map((p) => p.code).sort().join(", ") || "pieces that were deleted since"}.`);
  }
  return plan;
}

/** Saves a plan, or changes one that is not used yet. It makes no piece. It is stored as the web app stores its own. */
export async function saveRepurposePlan(db: SupabaseClient, a: PlanInput) {
  const no = (why: string) => new WritError(`${why} Nothing was saved.`);
  const old = a.plan_id ? await readPlan(db, a.plan_id) : null;
  if (old && (a.sources || a.shape || a.format)) throw no("The sources, shape and format of a saved plan cannot change. Leave them out, or save a new plan.");
  if (!old && !(a.sources?.length && a.shape && a.format)) throw no("Give sources, shape and format for a new plan.");
  const shape = old?.shape ?? a.shape!;
  const found: PieceRow[] = [];
  for (const s of old?.source_piece_ids ?? a.sources!) {
    const p = await findPiece(db, s);
    if (!found.some((x) => x.id === p.id)) found.push(p);
  }
  if (shape !== "combine" && found.length !== 1) throw no("Split and adapt take one source piece.");
  if (shape === "combine" && found.length < 2) throw no("Combine takes at least two source pieces.");
  for (const p of found) await mustBeSignedOff(db, p, `${ref(p)} is not signed off (it is at ${p.stage}). A plan uses signed-off pieces only. Nothing was saved.`);
  const away = found.find((p) => p.company_id !== found[0].company_id);
  if (away) throw no(`${ref(away)} belongs to another company than ${ref(found[0])}.`);
  const format = pickFormat(pickCompany(await getSetup(db), found[0].company_id), old?.target_format_id ?? a.format!);

  if (!a.entries.length) throw no("The plan has no pieces.");
  if (shape !== "split" && a.entries.length !== 1) throw no("Adapt and combine make exactly one piece.");
  if (a.entries.length > MAX_NEW) throw no(`One plan makes at most ${MAX_NEW} pieces.`);
  const facts = (await Promise.all(found.map((p) => factsOf(db, p.id)))).flat();
  const entries: StoredEntry[] = a.entries.map((e, i) => {
    const heading = e.heading.trim();
    if (!heading || heading.length > 200) throw no(`Entry ${i + 1}: the heading must be 1 to 200 characters.`);
    const sections = (e.sections ?? []).map((s) => ({ heading: s.heading.trim(), purpose: (s.purpose ?? "").trim() }));
    if (sections.length && isOneSection((format.workflow.outline ?? "free") as OutlineMode)) throw no(`${format.name} has no sections. Leave them out.`);
    if (sections.some((s) => !s.heading)) throw no(`Entry ${i + 1}: every section needs a heading.`);
    const item_ids = [...new Set((e.research ?? []).map((x) => x.trim().toLowerCase()))];
    for (const id of item_ids) if (!facts.some((f) => f.ids.includes(id))) throw no(`Entry ${i + 1}: ${id} is not an approved research item of a source piece.`);
    return { heading, angle: (e.angle ?? "").trim(), notes: (e.notes ?? "").trim(), item_ids, sections };
  });
  const lines = (list?: string[]) => (list ?? []).map((x) => x.trim()).filter(Boolean);
  // A list that is left out stays as it was saved. An empty one clears it.
  const proposal = { entries, not_translated: lines(a.not_translated ?? old?.proposal?.not_translated), gaps: lines(a.gaps ?? old?.proposal?.gaps) };

  // What a colleague wrote in the plan goes into the new pieces too, so the writer sees it.
  const instructions = (a.instructions ?? old?.instructions ?? "").trim();
  let id: string;
  if (old) {
    const r = must(await db.from("repurpose_plans").update({ proposal, instructions }).eq("id", old.id).eq("status", "draft").select("id"), "Could not save the plan") as { id: string }[];
    if (!r.length) throw no("This plan was used in the meantime.");
    id = old.id;
  } else {
    const who = await db.auth.getUser();
    if (!who.data.user) throw no("Writ could not tell who you are. Connect again.");
    id = (must(await db.from("repurpose_plans").insert({
      company_id: found[0].company_id, shape, target_format_id: format.id, source_piece_ids: found.map((p) => p.id), instructions, proposal, created_by: who.data.user.id,
    }).select("id").maybeSingle(), "Could not save the plan") as { id: string }).id;
  }
  const basis = await db.rpc("repurpose_plan_basis", { plan: id });
  if (basis.error) throw new WritError(notApplied(basis.error) ? `The plan is saved, but it cannot be used from here yet: migration ${FINISHED_MIGRATION} is not applied.` : `The plan is saved (${id}), but Writ could not confirm it: ${basis.error.message}.`);
  const newer: string[] = [];
  for (const p of found) {
    const v = (await versionsOf(db, p)).filter((x) => x.stage === "done" && x.version > p.version).pop();
    if (v) newer.push(`${ref(p)} has a newer signed-off version, v${v.version}. Tell the writer, and ask which one to use.`);
  }
  return {
    plan_id: id, basis: basis.data as string, shape, format: format.name, sources: found.map((p) => `${ref(p)} (${p.title})`),
    ...(newer.length ? { newer_versions: newer } : {}),
    plan: { ...(instructions ? { instructions } : {}), ...proposal, entries: entries.map(({ item_ids, ...e }) => ({ ...e, research: item_ids.map((x) => ({ id: x, statement: facts.find((f) => f.ids.includes(x))!.row.statement })) })) },
    note: "The plan is saved. No piece is made yet. Show the writer the whole plan, and on their yes call writ_create_from_plan with this plan_id and basis.",
  };
}

/** Makes the pieces of a saved plan: exactly the plan that the writer saw, and only once. */
export async function createFromPlan(db: SupabaseClient, planId: string, basis: string, approved: boolean) {
  if (!approved) throw new WritError(ASK_FIRST);
  const plan = await readPlan(db, planId);
  const entries = plan.proposal?.entries ?? [];
  if (!entries.length) throw new WritError("This plan has no pieces yet. Save them first with writ_save_repurpose_plan.");
  // The entries go along, and the database compares the basis with the plan as it is at that moment.
  const r = await db.rpc("create_from_plan", { plan: plan.id, entries, expected_basis: basis.trim() });
  if (r.error) {
    const m = r.error.message;
    if (notApplied(r.error)) throw new WritError(migrationHint);
    if (/changed after it was read/.test(m)) throw new WritError("The plan changed after you read it. Nothing was created. Save it again, show the writer, and ask again.");
    if (/no longer exists/.test(m)) throw new WritError("A source piece of this plan no longer exists. Nothing was created.");
    if (/already used/.test(m)) await readPlan(db, planId);
    throw new WritError(`Nothing was created: ${m}.`);
  }
  const ids = r.data as string[];
  const made = must(await db.from("pieces").select("id, code, title, stage").in("id", ids), "The pieces are made, but they could not be read") as { id: string; code: string; title: string; stage: string }[];
  return {
    created: ids.map((id) => made.find((p) => p.id === id)).filter((p) => p !== undefined).map((p) => ({ code: p.code, title: p.title, next_step: p.stage === "contract" ? "scope" : p.stage })),
    note: "Offer to go on with one of them, with the new_piece workflow. Do not start by yourself.",
  };
}
