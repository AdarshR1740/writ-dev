import type { SupabaseClient } from "@supabase/supabase-js";
import { CLIENT_ID } from "../client-id.js";
import { UUID, WritError, must, type PieceRow } from "./core.js";
import { lockedResearchOf, noteReadPiece, withLock } from "./locks.js";
import { findPiece } from "./read.js";
import { addResearch, type Finding } from "./research.js";

// ---------------------------------------------------------------------------------------------------------------------
// Planning without gaps: quotes checked against their page, going back a step, and changing the brief. The rules are in Writ's own
// functions (docs/specs/mcp-planning.md); this file asks for them and puts the answers in words for the writer.
// ---------------------------------------------------------------------------------------------------------------------

export const PLANNING_MIGRATION = "20261230000000_planning.sql";
type DbError = { code?: string; message: string };
const notApplied = (e: DbError) => e.code === "PGRST202" || /could not find the function/i.test(e.message);
const migrationHint = `This needs one database change in Writ that is not applied yet (migration ${PLANNING_MIGRATION}). Ask whoever runs Writ's database to apply it. Nothing was changed.`;
const plain = (message: string) => message.replace(/^edit_locked: /, "");
const SIGNED_OFF = "This piece is signed off. To change it, start a new version with writ_revise_piece.";

// --- Quotes ----------------------------------------------------------------------------------------------------------

const PAGES_PER_CALL = 5;
const ITEMS_PER_CALL = 20;
/** What the function gets, and when this server stops waiting for it. */
const CHECK_SECONDS = 35;
const WAIT_MS = 40_000;

type CheckResult = { item: string; result: string; reason?: string };
type QuoteRow = { id: string; statement: string; quote: string; source_type: string; quote_status: string; quote_check?: string | null; sources: { url: string | null } | { url: string | null }[] | null };
const QUOTE_COLUMNS = "id, statement, quote, source_type, quote_status, quote_check, sources(url)";
const urlOf = (r: QuoteRow) => (Array.isArray(r.sources) ? r.sources[0] : r.sources)?.url ?? "";

/** Asks Writ to look for these quotes on their pages. An item without an answer in time comes back as not_checked. */
async function askForChecks(db: SupabaseClient, pieceId: string, rows: QuoteRow[]): Promise<Map<string, CheckResult>> {
  const byPage = new Map<string, string[]>();
  for (const r of rows) byPage.set(urlOf(r), [...(byPage.get(urlOf(r)) ?? []), r.id]);
  const pages = [...byPage.values()];
  const calls: string[][] = [];
  for (let i = 0; i < pages.length; i += PAGES_PER_CALL) {
    const ids = pages.slice(i, i + PAGES_PER_CALL).flat();
    for (let j = 0; j < ids.length; j += ITEMS_PER_CALL) calls.push(ids.slice(j, j + ITEMS_PER_CALL));
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), WAIT_MS); });
  try {
    const answers = await Promise.all(calls.map((items) => Promise.race([late,
      db.functions.invoke("check-quotes", { body: { piece_id: pieceId, items, seconds: CHECK_SECONDS } })])));
    const found = new Map<string, CheckResult>();
    for (const a of answers) {
      if (!a) continue;
      if (a.error) {
        const context = (a.error as { context?: unknown }).context;
        if (context instanceof Response && context.status === 404) throw new WritError("Writ's check-quotes function is not there yet, or cannot see this piece. Ask whoever runs Writ to deploy its functions.");
        const body = context instanceof Response ? await context.json().catch(() => null) as { error?: string } | null : null;
        throw new WritError(body?.error ?? "Writ could not check the quotes.");
      }
      for (const r of (a.data as { results: CheckResult[] }).results) found.set(r.item, r);
    }
    return found;
  } finally {
    clearTimeout(timer);
  }
}

const SAY: Record<string, string> = {
  found: "found on the page",
  not_found: "NOT found on the page",
  page_unread: "Writ could not read the page",
  not_checked: "not checked in time",
  no_quote: "no quote",
  other_way: "this quote was checked in another way already",
  unknown: "item not found in this piece",
};

function report(rows: { id: string; statement: string }[], results: Map<string, CheckResult>) {
  const list = rows.map((r) => {
    const x = results.get(r.id) ?? { item: r.id, result: "not_checked" };
    return { item: r.id, statement: r.statement, quote_check: x.result, says: x.reason ? `${SAY[x.result]}: ${x.reason}` : SAY[x.result] ?? x.result };
  });
  const count = (what: string) => list.filter((x) => x.quote_check === what).length;
  const many = (n: number, was: string) => `${n} quote${n === 1 ? "" : "s"} ${n === 1 ? was : was.replace(/^was/, "were")}`;
  const notes = [
    count("not_found") ? `${many(count("not_found"), "was not found")}: read the page again and send the exact words with writ_check_quotes. If the page does not have them, tell the writer and suggest to drop the item.` : "",
    count("page_unread") ? `${many(count("page_unread"), "was not checked")}, because Writ could not read the page. Tell the writer. When the format uses the library, they can paste the text: save it with writ_save_source, add the finding again with its source_id, and reject this item. A quote that was found earlier keeps that result.` : "",
    count("not_checked") ? `${many(count("not_checked"), "was not checked in time")}. Call writ_check_quotes for ${count("not_checked") === 1 ? "it" : "them"}.` : "",
    count("found") ? "Found means that the words are on the page. It does not prove that the statement is right." : "",
  ].filter(Boolean);
  return { quotes: list, quotes_note: notes.join(" ") };
}

/** Saves findings, and then looks for the quotes of those with a link on their pages. */
export async function addCheckedResearch(db: SupabaseClient, ref: string, findings: Finding[], sectionId?: string, auto = false, gap?: string, approved = false) {
  const out = await addResearch(db, ref, findings, sectionId, auto, gap, approved);
  const links = new Set(findings.map((f) => f.url?.trim()).filter(Boolean));
  const ids = (out as { item_ids?: string[] }).item_ids ?? [];
  if (!links.size || !ids.length) return out;
  try {
    const piece = await findPiece(db, ref);
    const rows = (must(await db.from("research_items").select(QUOTE_COLUMNS).in("id", ids), "Could not read the new items") as unknown as QuoteRow[])
      .filter((r) => r.source_type !== "card" && links.has(urlOf(r)));
    if (!rows.length) return out;
    const results = await askForChecks(db, piece.id, rows.filter((r) => r.quote.trim()));
    for (const r of rows) if (!r.quote.trim()) results.set(r.id, { item: r.id, result: "no_quote" });
    return { ...out, ...report(rows, results) };
  } catch (e) {
    return { ...out, quotes_note: `The findings are saved, but Writ could not check their quotes. Try writ_check_quotes later. (${e instanceof WritError ? e.message : "Writ did not answer."})` };
  }
}

export interface QuoteInput { items?: string[]; corrections?: { item: string; quote: string }[]; writer_approved?: boolean }

/** Checks quotes again, or puts the right words in place of a quote that was not found and checks those. */
export async function checkQuotes(db: SupabaseClient, ref: string, a: QuoteInput, clientId: string = CLIENT_ID) {
  const piece = await findPiece(db, ref);
  const signed = piece.stage === "done";
  if (signed && a.corrections?.length) throw new WritError("This piece is signed off. Its quotes cannot change. Nothing was checked.");
  const corrections = (a.corrections ?? []).map((c) => ({ item: c.item.trim().toLowerCase(), quote: c.quote.trim() }));
  const ids = [...new Set([...(a.items ?? []).map((x) => x.trim().toLowerCase()), ...corrections.map((c) => c.item)])];
  if (ids.length > ITEMS_PER_CALL) throw new WritError(`Check at most ${ITEMS_PER_CALL} items at a time.`);
  for (const id of ids) if (!UUID.test(id)) throw new WritError(`"${id}" is not a research item id (use the ids from writ_get_research).`);

  const base = db.from("research_items").select(QUOTE_COLUMNS).eq("piece_id", piece.id);
  // A signed-off piece is checked as a whole, also what was found before: its pages may have changed since.
  const r = await (ids.length ? base.in("id", ids) : signed ? base.eq("status", "approved").order("quote_checked_at", { ascending: true, nullsFirst: true }) : base.eq("quote_status", "unverified").order("quote_checked_at", { ascending: true, nullsFirst: true }));
  if (r.error && /quote_check/.test(r.error.message)) throw new WritError(migrationHint);
  let rows = must(r, "Could not read the research") as unknown as QuoteRow[];
  let left = 0;
  if (!ids.length) {
    // A copy in a section has the same quote: the result goes to both, so one check is enough.
    const seen = new Set<string>();
    rows = rows.filter((x) => {
      const key = `${urlOf(x)}\n${x.quote}`;
      if (x.source_type === "card" || !urlOf(x) || !x.quote.trim() || seen.has(key) || (x.quote_status !== "unverified" && !x.quote_check)) return false;
      seen.add(key);
      return true;
    });
    left = Math.max(0, rows.length - ITEMS_PER_CALL);
    rows = rows.slice(0, ITEMS_PER_CALL);
    if (!rows.length) return { code: piece.code, quotes: [], quotes_note: "There is no quote to check: each one was found, or was checked in another way." };
  }
  const missing = ids.filter((id) => !rows.some((x) => x.id === id));
  if (missing.length) throw new WritError(`Not found in ${piece.code}: ${missing.join(", ")}. Nothing was checked. Use the ids from writ_get_research.`);

  if (signed) {
    const { quotes } = report(rows, await askForChecks(db, piece.id, rows));
    return { code: piece.code, version: piece.version, quotes, quotes_note: "This piece is signed off, so the results were not saved. Found means that the words are on the page. It does not prove that the statement is right.",
      ...(left ? { not_checked_yet: `${left} more quote${left === 1 ? "" : "s"}. Send their ids (writ_get_finished_piece) to check them.` } : {}) };
  }

  if (corrections.length) {
    await lockedResearchOf(db, { items: corrections.map((c) => c.item) }, async () => {
      let done = 0;
      for (const c of corrections) {
        const fixed = await db.rpc("correct_quote", { item: c.item, new_quote: c.quote, writer_approved: a.writer_approved === true });
        if (!fixed.error) { done += 1; continue; }
        if (notApplied(fixed.error)) throw new WritError(migrationHint);
        const why = /item is approved/i.test(fixed.error.message) ? "This item is approved. Show the writer the corrected quote, and on their yes call again with writer_approved true."
          : /was rejected/i.test(fixed.error.message) ? "The writer rejected this item, so its quote stays as it is."
          : /another way/i.test(fixed.error.message) ? "This quote was checked in another way already."
          : `${plain(fixed.error.message)}.`;
        throw new WritError(`Stopped at item ${c.item}: ${why}${done ? ` ${done} earlier correction${done === 1 ? " was" : "s were"} saved, and not checked yet.` : " Nothing was changed."}`);
      }
    }, clientId);
  }
  return { code: piece.code, ...(corrections.length ? { corrected: corrections.length } : {}), ...report(rows, await askForChecks(db, piece.id, rows)) };
}

// --- Going back a step -----------------------------------------------------------------------------------------------

export const REOPEN_STEPS = ["scope", "research", "outline"] as const;
export type ReopenStep = (typeof REOPEN_STEPS)[number];
const STAGES = ["contract", "research", "outline", "writing"];
const wordOf = (stage: string) => (stage === "contract" ? "scope" : stage);
const stageOf = (step: ReopenStep) => (step === "scope" ? "contract" : step);

/** The steps that this format has. */
const stepsOf = (piece: Pick<PieceRow, "recipe">): ReopenStep[] => REOPEN_STEPS.filter((s) =>
  s === "scope" ? piece.recipe?.contract?.mode !== "off"
    : s === "research" ? (piece.recipe?.research as { enabled?: boolean } | undefined)?.enabled !== false
    : (piece.recipe?.outline?.mode ?? "free") !== "off");

const HAS_TEXT = "This piece has text, and its format has no outline to go back to. To change the scope or research, the writer first clears the text in Writ.";

/** Why this step cannot be opened again, or null. The database has the same rules; this says it before the writer is asked. */
function whyNot(piece: PieceRow, step: ReopenStep, withText: number): string | null {
  if (piece.stage === "done") return SIGNED_OFF;
  if (!stepsOf(piece).includes(step)) return `This format has no ${step} step.`;
  if (piece.stage === stageOf(step)) return `The ${step} is open already.`;
  if (STAGES.indexOf(piece.stage) < STAGES.indexOf(stageOf(step))) return `This piece is still at the ${wordOf(piece.stage)}.`;
  if (withText && !stepsOf(piece).includes("outline")) return HAS_TEXT;
  return null;
}

/** Says what going back to a step affects, and with the writer's yes opens that step and every step after it. */
export async function reopenStep(db: SupabaseClient, ref: string, step: ReopenStep, approved: boolean, clientId: string = CLIENT_ID) {
  // The answer below is what the writer decides on, so it counts as reading. Noted first: a change after it is then seen.
  if (!approved) await noteReadPiece(db, clientId, ref, ["scope", "research", "outline"]);
  const piece = await findPiece(db, ref);
  const sections = must(await db.from("piece_sections").select("heading, status, content").eq("piece_id", piece.id), "Could not read the sections") as { heading: string; status: string; content: string }[];
  const withText = sections.filter((s) => s.content.trim()).length;
  const no = whyNot(piece, step, withText);
  if (no) throw new WritError(`${no} Nothing was changed.`);
  const again = stepsOf(piece).filter((s) => STAGES.indexOf(stageOf(s)) >= STAGES.indexOf(stageOf(step)) && STAGES.indexOf(stageOf(s)) < STAGES.indexOf(piece.stage));
  const affects = {
    confirm_again: again, sections_with_text: withText, sections_marked_written: sections.filter((s) => s.status === "written").length,
    kept: "Nothing is deleted: the scope, research and text stay.",
  };
  if (!approved) {
    return { code: piece.code, stage: wordOf(piece.stage), reopened: false, ...affects,
      note: `Nothing has changed yet. Tell the writer what this affects, and ask. On their yes, call again with writer_approved true.` };
  }
  const r = await withLock(db, piece.id, "scope", null, () => withLock(db, piece.id, "research", null, () => withLock(db, piece.id, "outline", null,
    async () => db.rpc("reopen_step", { target_piece: piece.id, step }), clientId), clientId), clientId);
  if (r.error) throw new WritError(notApplied(r.error) ? migrationHint : `Nothing was changed: ${plain(r.error.message)}.`);
  return { code: piece.code, stage: wordOf(String(r.data)), reopened: true, ...affects,
    note: `The ${step} is open again. Read the piece again (writ_get_piece) before you change anything. When you save the outline again, keep the ids of its sections.` };
}

// --- The brief -------------------------------------------------------------------------------------------------------

export const BRIEF_FIELDS = ["title", "topic", "goal", "audience", "keyword", "customer", "approval_contact", "offer", "cta"] as const;
export type BriefChanges = Partial<Record<(typeof BRIEF_FIELDS)[number], string>>;

/** Changes the fields of the brief that are sent, and says what was made for the old one. */
export async function updateBrief(db: SupabaseClient, ref: string, a: BriefChanges, clientId: string = CLIENT_ID) {
  const changes = Object.fromEntries(BRIEF_FIELDS.filter((k) => a[k] !== undefined).map((k) => [k, a[k]!.trim()])) as BriefChanges;
  const names = Object.keys(changes);
  if (!names.length) throw new WritError("Send at least one field to change.");
  for (const k of ["title", "topic"] as const) if (changes[k] === "") throw new WritError(`The ${k} cannot be empty.`);
  if ((changes.title?.length ?? 0) > 200) throw new WritError("The title must be 1 to 200 characters.");
  for (const k of ["customer", "approval_contact", "offer", "cta"] as const) if ((changes[k]?.length ?? 0) > 500) throw new WritError(`${k} has at most 500 characters.`);
  const piece = await findPiece(db, ref);
  if (piece.stage === "done") throw new WritError(SIGNED_OFF);

  const outlineWork = names.some((k) => k === "title" || k === "keyword");
  const scopeWork = names.some((k) => k !== "title" && k !== "keyword");
  const save = async () => db.rpc("update_brief", { target_piece: piece.id, changes });
  const inOutline = () => (outlineWork ? withLock(db, piece.id, "outline", null, save, clientId) : save());
  const r = await (scopeWork ? withLock(db, piece.id, "scope", null, inOutline, clientId) : inOutline());
  if (r.error) {
    if (notApplied(r.error)) throw new WritError(migrationHint);
    if (/outline is confirmed/i.test(r.error.message)) throw new WritError("The outline is confirmed. Reopen it first with writ_reopen_step, on the writer's yes. Nothing was changed.");
    throw new WritError(`Nothing was changed: ${plain(r.error.message)}.`);
  }
  const changed = r.data as string[];
  if (!changed.length) return { code: piece.code, changed, note: "Nothing changed." };

  const [scope, research, sections] = await Promise.all([
    db.from("piece_contracts").select("confirmed_at").eq("piece_id", piece.id).maybeSingle(),
    db.from("research_items").select("id").eq("piece_id", piece.id).eq("scope", "piece").eq("status", "approved"),
    db.from("piece_sections").select("content").eq("piece_id", piece.id),
  ]);
  const rows = (sections.data ?? []) as { content: string }[];
  const old = {
    scope_confirmed: Boolean((scope.data as { confirmed_at?: string | null } | null)?.confirmed_at),
    approved_research: (research.data ?? []).length, sections: rows.length, sections_with_text: rows.filter((s) => s.content.trim()).length,
  };
  const any = old.scope_confirmed || old.approved_research > 0 || old.sections > 0;
  return { code: piece.code, changed, ...(any ? { made_for_the_old_brief: old } : {}),
    note: any ? "The brief is changed. What is in made_for_the_old_brief was made before that, and stays as it is. Tell the writer, say whether it still fits, and offer to go back a step (writ_reopen_step) when it does not." : "The brief is changed." };
}
