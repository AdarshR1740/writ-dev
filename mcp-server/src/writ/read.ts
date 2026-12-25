import type { SupabaseClient } from "@supabase/supabase-js";
import { UUID, WritError, must, type PieceRow, type SectionRow } from "./core.js";
import { workflowOf } from "./setup.js";
import { isOneSection, type OutlineMode } from "../step-views.js";
import type { SavedImagePrompts } from "./images.js";

const LIST_COLUMNS = "id, code, version, title, stage, primary_keyword, review_due_at, updated_at, companies(name)";
type VersionRow = { id: string; company_id: string; code: string; version: number; stage: string };

/** Every row of a query. One answer of the database has at most 1000 rows, and says nothing about the rest. */
async function everyRow<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>, what: string): Promise<T[]> {
  const rows: T[] = [];
  for (let at = 0; ; at += 1000) {
    const part = must(await page(at, at + 999), what) as T[];
    rows.push(...part);
    if (part.length < 1000) return rows;
  }
}

/** The signed-off pieces among these that have a newer signed-off version. An unfinished new version replaces nothing yet. */
async function replacedIds(db: SupabaseClient, rows: { id: string; code: string; version: number }[]): Promise<Set<string>> {
  if (!rows.length) return new Set();
  const codes = [...new Set(rows.map((r) => r.code))];
  const all: VersionRow[] = [];
  for (let i = 0; i < codes.length; i += 100) {
    all.push(...await everyRow<VersionRow>((from, to) => db.from("pieces").select("id, company_id, code, version, stage").in("code", codes.slice(i, i + 100)).eq("stage", "done").order("id").range(from, to), "Could not read the versions"));
  }
  return new Set(all.filter((r) => all.some((x) => x.company_id === r.company_id && x.code === r.code && x.version > r.version)).map((r) => r.id));
}

export async function listPieces(db: SupabaseClient, opts: { stage?: string; limit?: number; reviewDue?: boolean }) {
  const limit = Math.min(opts.limit ?? 20, 50);
  type Listed = { id: string; code: string; version: number; companies?: { name: string } | { name: string }[] | null } & Record<string, unknown>;
  let rows: Listed[];
  if (opts.reviewDue) {
    if (opts.stage && opts.stage !== "done") throw new WritError("Only signed-off pieces come up for review. Leave out the stage.");
    // Not limited in the query: replaced versions are taken out after it, and must not push out a piece that is due.
    const today = new Date().toISOString().slice(0, 10);
    rows = await everyRow<Listed>((from, to) => db.from("pieces").select(LIST_COLUMNS).eq("stage", "done").lte("review_due_at", today).order("review_due_at").order("id").range(from, to), "Could not list pieces");
  } else {
    let q = db.from("pieces").select(LIST_COLUMNS).order("updated_at", { ascending: false }).limit(limit);
    if (opts.stage) q = q.eq("stage", opts.stage);
    rows = must(await q, "Could not list pieces") as unknown as Listed[];
  }
  const replaced = await replacedIds(db, rows);
  return (opts.reviewDue ? rows.filter((r) => !replaced.has(r.id)).slice(0, limit) : rows).map(({ companies, ...r }) => ({
    ...r, company: (Array.isArray(companies) ? companies[0] : companies)?.name ?? "", replaced: replaced.has(r.id),
  }));
}

const PIECE_COLUMNS = "id, code, version, title, topic, primary_keyword, goal, audience_notes, stage, company_id, format_id, outline_confirmed_at, recipe, updated_at";

/** A piece is named by its code (SI-0012, its newest version), by its code and version (SI-0012 v2), or by its id. */
export async function findPiece(db: SupabaseClient, ref: string): Promise<PieceRow> {
  const key = ref.trim();
  if (!key) throw new WritError("Name the piece by its code (for example SI-0012).");
  if (UUID.test(key)) return must(await db.from("pieces").select(PIECE_COLUMNS).eq("id", key).maybeSingle() as { data: PieceRow | null; error: { message: string } | null }, `Piece ${key}`);
  // A star would stand for any text in the search below.
  if (key.includes("*")) throw new WritError(`Piece ${key}: not found (or you don't have access).`);
  const [, code, version] = /^(.*?)(?:\s+v(\d+))?$/i.exec(key)!;
  const found = must(await db.from("pieces").select(PIECE_COLUMNS).ilike("code", code.replace(/[\\%_]/g, "\\$&")) as unknown as { data: PieceRow[] | null; error: { message: string } | null }, `Piece ${key}`);
  if (!found.length) throw new WritError(`Piece ${key}: not found (or you don't have access).`);
  const rows = [...found].sort((a, b) => a.version - b.version);
  const name = rows[0].code;
  const companies = [...new Set(rows.map((r) => r.company_id))];
  // Two companies can use the same code. The version alone may still tell them apart, but a guess could change the wrong piece.
  if (companies.length > 1) {
    const names = must(await db.from("companies").select("id, name").in("id", companies), "Could not read your companies") as { id: string; name: string }[];
    const each = companies.map((c) => {
      const mine = rows.filter((r) => r.company_id === c);
      const one = (version && mine.find((r) => r.version === Number(version))) || mine[mine.length - 1];
      return `${names.find((n) => n.id === c)?.name ?? "a company"} (id ${one.id})`;
    });
    throw new WritError(`${name} exists in more than one company: ${each.join(", ")}. Use the piece id.`);
  }
  if (!version) return rows[rows.length - 1];
  const hit = rows.find((r) => r.version === Number(version));
  if (!hit) throw new WritError(`${name} has no v${Number(version)}. Versions: ${rows.map((r) => `v${r.version}`).join(", ")}.`);
  return hit;
}

/** Every version of a piece, the oldest first. */
export async function versionsOf(db: SupabaseClient, piece: Pick<PieceRow, "company_id" | "code">) {
  const rows = must(await db.from("pieces").select("id, version, stage").eq("company_id", piece.company_id).eq("code", piece.code), "Could not read the versions") as { id: string; version: number; stage: string }[];
  return [...rows].sort((a, b) => a.version - b.version);
}

/** The newest signed-off version, when this one is not signed off itself. */
export async function signedOffVersion(db: SupabaseClient, piece: Pick<PieceRow, "company_id" | "code" | "stage">) {
  if (piece.stage === "done") return null;
  return (await versionsOf(db, piece)).filter((v) => v.stage === "done").pop() ?? null;
}

/** For a tool that needs a signed-off piece: the refusal names the version that would work. */
export async function mustBeSignedOff(db: SupabaseClient, piece: PieceRow, otherwise: string) {
  if (piece.stage === "done") return;
  const older = await signedOffVersion(db, piece);
  throw new WritError(older ? `${piece.code} v${piece.version} is not signed off yet (it is at ${piece.stage}). The signed-off version is ${piece.code} v${older.version}: name it to use that one.` : otherwise);
}

type Linked = { id: string; code: string; version: number; title: string; stage: string; company_id: string };

/** What a piece was made from and what was made from it, over all its versions: a link belongs to the version it was made with. A source with a newer signed-off version says so. */
export async function relatedPieces(db: SupabaseClient, versionIds: string[]) {
  const [into, from] = await Promise.all([
    db.from("piece_links").select("from_piece, to_piece, kind").in("from_piece", versionIds),
    db.from("piece_links").select("from_piece, to_piece, kind").in("to_piece", versionIds),
  ]);
  type Link = { from_piece: string; to_piece: string; kind: string };
  const made = (must(into, "Could not read the linked pieces") as Link[]).filter((l) => l.kind !== "revision");
  const came = (must(from, "Could not read the linked pieces") as Link[]).filter((l) => l.kind !== "revision");
  const ids = [...new Set([...made.map((l) => l.to_piece), ...came.map((l) => l.from_piece)])];
  if (!ids.length) return { made_from: [], made_into: [] };
  const pieces = must(await db.from("pieces").select("id, code, version, title, stage, company_id").in("id", ids), "Could not read the linked pieces") as Linked[];
  const sources = pieces.filter((p) => came.some((l) => l.from_piece === p.id));
  const newer = sources.length ? must(await db.from("pieces").select("id, company_id, code, version, stage").in("code", sources.map((s) => s.code)).eq("stage", "done"), "Could not read the versions") as VersionRow[] : [];
  const once = (links: Link[], end: "from_piece" | "to_piece") => links.filter((l, i) => links.findIndex((x) => x[end] === l[end] && x.kind === l.kind) === i);
  const show = (id: string, kind: string) => {
    const p = pieces.find((x) => x.id === id);
    return p ? [{ code: p.code, version: p.version, title: p.title, kind, id: p.id }] : [];
  };
  return {
    made_from: once(came, "from_piece").flatMap((l) => show(l.from_piece, l.kind).map((s) => {
      const src = pieces.find((p) => p.id === s.id)!;
      const latest = Math.max(0, ...newer.filter((n) => n.company_id === src.company_id && n.code === src.code && n.version > src.version).map((n) => n.version));
      return latest ? { ...s, newer_version: latest } : s;
    })),
    made_into: once(made, "to_piece").flatMap((l) => show(l.to_piece, l.kind)),
  };
}

/**
 * A piece's sections with their heading level and depth. A Writ database that predates sub-headings has no such columns;
 * its sections are all main headings, so the read is repeated without them.
 */
export async function sectionRows(db: SupabaseClient, pieceId: string, columns: string) {
  const r = await db.from("piece_sections").select(`${columns}, level, depth`).eq("piece_id", pieceId).order("position");
  if (r.error && /\b(level|depth)\b/i.test(r.error.message)) return db.from("piece_sections").select(columns).eq("piece_id", pieceId).order("position");
  return r;
}

/** The main heading a row sits under: the nearest level 2 row before it. Empty for a main heading. */
function parentOf<T extends { level?: number; heading: string }>(rows: T[], index: number): string {
  if (rows[index].level !== 3) return "";
  for (let i = index - 1; i >= 0; i -= 1) if (rows[i].level !== 3) return rows[i].heading;
  return "";
}

/** A post's beats as the tools give them: a name, and a line that says what goes there. */
const beatsOf = (structure: SectionRow["structure"] | undefined) =>
  (structure ?? []).filter((b) => b.type === "beat").map((b) => ({ name: b.name ?? "", line: b.note ?? "" }));

export async function getPiece(db: SupabaseClient, ref: string) {
  const piece = await findPiece(db, ref);
  const [contract, sections] = await Promise.all([
    db.from("piece_contracts").select("core_question, expectations, confirmed_at").eq("piece_id", piece.id).maybeSingle(),
    sectionRows(db, piece.id, "id, position, heading, purpose, status, expectation_ids, content, ai_draft, points, structure"),
  ]);
  const rows = must(sections as { data: unknown; error: { message: string } | null }, "Could not read the outline") as unknown as Pick<SectionRow, "id" | "position" | "level" | "depth" | "heading" | "purpose" | "status" | "expectation_ids" | "content" | "ai_draft" | "points" | "structure">[];
  const versions = await versionsOf(db, piece);
  const [ip, dates, related] = await Promise.all([
    db.from("pieces").select("image_prompts").eq("id", piece.id).maybeSingle(),
    db.from("pieces").select("review_due_at, last_reviewed_at").eq("id", piece.id).maybeSingle(),
    relatedPieces(db, versions.map((v) => v.id)),
  ]);
  const review = must(dates, "Could not read the review dates") as { review_due_at?: string | null; last_reviewed_at?: string | null };
  const signed = piece.stage === "done" ? null : versions.filter((v) => v.stage === "done").pop();
  const savedPrompts = (ip.error ? null : (ip.data as { image_prompts?: SavedImagePrompts | null } | null)?.image_prompts) ?? null;
  return {
    code: piece.code,
    version: piece.version,
    ...(signed ? { version_note: `v${piece.version} is in progress. v${signed.version} is the signed-off version.` } : {}),
    title: piece.title,
    stage: piece.stage,
    versions,
    review_due_at: review.review_due_at ?? null,
    last_reviewed_at: review.last_reviewed_at ?? null,
    ...related,
    topic: piece.topic,
    primary_keyword: piece.primary_keyword,
    goal: piece.goal,
    audience_notes: piece.audience_notes,
    outline_confirmed: Boolean(piece.outline_confirmed_at),
    ai_drafts_allowed: piece.recipe?.writing?.ai_draft === true,
    image_prompts: { enabled: piece.recipe?.image_prompts?.enabled === true, written: Boolean(savedPrompts?.variants?.length) },
    workflow: workflowOf(piece.recipe),
    reader_contract: contract.data ?? null,
    ...(piece.recipe?.outline?.mode === "beats" ? { beats: beatsOf(rows[0]?.structure) } : {}),
    sections: rows.map((s, i) => ({
      id: s.id,
      position: s.position,
      level: s.level === 3 ? 3 : 2,
      depth: s.depth ?? "standard",
      parent: parentOf(rows, i) || undefined,
      heading: s.heading,
      purpose: s.purpose,
      status: s.status,
      prepared: Boolean(s.points?.points?.length),
      words: s.content.trim() ? s.content.trim().split(/\s+/).length : 0,
      has_ai_draft: Boolean(s.ai_draft),
    })),
  };
}

/**
 * The same numbered, linkable research the web app hands its own drafting step: all of the piece's when the piece is one section
 * (a post, a caption), or else the section's own items, which are copied in from the piece with writ_use_research.
 */
export const researchForDraft = (db: SupabaseClient, piece: Pick<PieceRow, "id" | "recipe">, sectionId: string) =>
  approvedResearch(db, piece.id, oneSection(piece) ? null : sectionId);

/** The research that the checks compare with, as in the web app: also all of the piece's when its sections have no research step. */
export const researchForChecks = (db: SupabaseClient, piece: Pick<PieceRow, "id" | "recipe">, sectionId: string) =>
  approvedResearch(db, piece.id, oneSection(piece) || piece.recipe?.sections?.research !== true ? null : sectionId);

const oneSection = (piece: Pick<PieceRow, "recipe">) => isOneSection((piece.recipe?.outline?.mode ?? "free") as OutlineMode);

export type CardOrigin = { citation: string; source_who?: string; source_where?: string } | null;
/** An item that comes from a card is internal unless the card says public. One whose card cannot be read counts as internal. */
export const fromCard = (row: { source_type: string; cards?: CardOrigin | CardOrigin[] }) => {
  if (row.source_type !== "card") return null;
  const card = (Array.isArray(row.cards) ? row.cards[0] : row.cards) ?? null;
  return { internal: card?.citation !== "public", card };
};

/** The approved items of one section, or of the piece itself. */
async function approvedResearch(db: SupabaseClient, pieceId: string, sectionId: string | null) {
  const items = db.from("research_items").select("id, statement, quote, quote_status, source_type, sources(title, url), cards(citation, source_who, source_where)").eq("piece_id", pieceId).eq("status", "approved").eq("scope", sectionId ? "section" : "piece");
  const r = await (sectionId ? items.eq("section_key", sectionId) : items).order("created_at").order("id");
  return must(r, "Could not read the research").map((row, i) => {
    const src = Array.isArray(row.sources) ? row.sources[0] : row.sources;
    const own = fromCard(row as unknown as Parameters<typeof fromCard>[0]);
    // Who said it is given only for a public card: an internal one is never named in the text.
    const said = own && !own.internal ? [own.card?.source_who, own.card?.source_where].filter(Boolean).join(", ") : "";
    return { n: i + 1, id: row.id as string, statement: row.statement as string, type: row.source_type as string,
      source: (src?.title as string) || (src?.url as string) || said, url: (src?.url as string) || "",
      // A card's specifics are in its detail, not in the statement.
      ...(own ? { ...(row.quote ? { detail: row.quote as string } : {}), internal: own.internal }
        // The page's own words are given only when somebody saw them there: only these may be quoted in the text.
        : row.quote && (row.quote_status === "verified" || row.quote_status === "cited") ? { quote: row.quote as string } : {}) };
  });
}

/** Brand context the writer's company keeps in Writ: how it writes, and the rules learned from past edits. */
export async function getVoice(db: SupabaseClient, ref: string) {
  const piece = await findPiece(db, ref);
  const [docs, memory, format] = await Promise.all([
    db.from("context_documents").select("kind, format_id, content").eq("company_id", piece.company_id).in("kind", ["core_voice", "format_profile", "icp", "positioning"]),
    db.from("voice_memory").select("rule").eq("company_id", piece.company_id).order("created_at"),
    piece.format_id ? db.from("formats").select("name, description").eq("id", piece.format_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ]);
  const rows = must(docs, "Could not read the company's voice") as { kind: string; format_id: string | null; content: string }[];
  const text = (kind: string, formatId?: string | null) => rows.find((d) => d.kind === kind && (formatId === undefined || d.format_id === formatId))?.content.trim() ?? "";
  return {
    core_voice: text("core_voice"),
    format: format.data ?? null,
    format_profile: piece.format_id ? text("format_profile", piece.format_id) : "",
    audience_icp: text("icp"),
    positioning: text("positioning"),
    voice_rules: (must(memory, "Could not read the voice rules") as { rule: string }[]).map((m) => m.rule),
  };
}

export async function getSection(db: SupabaseClient, sectionId: string) {
  if (!UUID.test(sectionId.trim())) throw new WritError("section_id must be the id shown by writ_get_piece.");
  const s = must(await db.from("piece_sections").select("*").eq("id", sectionId.trim()).maybeSingle(), "Section") as SectionRow;
  const pieceRow = must(await db.from("pieces").select("code, title, topic, primary_keyword, goal, audience_notes, company_id, format_id, recipe").eq("id", s.piece_id).maybeSingle(), "Piece") as
    Pick<PieceRow, "code" | "title" | "topic" | "primary_keyword" | "goal" | "audience_notes" | "company_id" | "format_id" | "recipe">;
  const [outline, research, contract] = await Promise.all([
    sectionRows(db, s.piece_id, "id, position, heading, purpose"),
    researchForDraft(db, { id: s.piece_id, recipe: pieceRow.recipe }, s.id),
    db.from("piece_contracts").select("core_question, expectations").eq("piece_id", s.piece_id).maybeSingle(),
  ]);
  const cite = (id: string) => research.find((r) => r.id === id)?.n;
  const points = s.points?.points ?? [];
  const beats = pieceRow.recipe?.outline?.mode === "beats";
  const outlineRows = must(outline as { data: unknown; error: { message: string } | null }, "Could not read the outline") as unknown as { id: string; position: number; level?: number; heading: string; purpose: string }[];
  const at = outlineRows.findIndex((r) => r.id === s.id);
  return {
    piece: { code: pieceRow.code, title: pieceRow.title, topic: pieceRow.topic, primary_keyword: pieceRow.primary_keyword, goal: pieceRow.goal, audience_notes: pieceRow.audience_notes },
    reader_question: contract.data?.core_question ?? "",
    outline: outlineRows.map((r) => ({ position: r.position, level: r.level === 3 ? 3 : 2, heading: r.heading, purpose: r.purpose })),
    section: { id: s.id, position: s.position, level: s.level === 3 ? 3 : 2, depth: s.depth ?? "standard", parent: (at >= 0 ? parentOf(outlineRows, at) : "") || undefined, heading: s.heading, purpose: s.purpose, status: s.status, planned_structure: beats ? [] : s.structure ?? [] },
    // A post is planned as beats, in order. Their names are labels: they never appear in the text.
    ...(beats ? { beats: beatsOf(s.structure) } : {}),
    // The piece is this one section under its title, so its own headings start at ##. A post with beats has no headings at all.
    one_section: isOneSection((pieceRow.recipe?.outline?.mode ?? "free") as OutlineMode),
    talking_points: points.length
      ? points.map((p, i) => ({
        n: i + 1, point: p.point, direction: p.direction || undefined, for: p.sub_section || undefined,
        evidence: p.evidence ? p.evidence : "no evidence: the writer's own view, add no facts",
        cite: p.refs.map(cite).filter((n): n is number => n !== undefined),
      }))
      : (s.brief ?? []).map((b, i) => ({ n: i + 1, point: b.text, evidence: b.refs.length ? "see research" : "no evidence: the writer's own view, add no facts", cite: b.refs.map(cite).filter((n): n is number => n !== undefined) })),
    approved_research: research.map(({ id: _id, ...rest }) => rest),
    current_text: s.content,
    existing_ai_draft: s.ai_draft,
    ai_drafts_allowed: pieceRow.recipe?.writing?.ai_draft === true,
  };
}

/**
 * Save a draft the way Writ's own AI drafting does: as the section's AI draft, and as its text when the writer hasn't
 * written any yet. The writer then reviews and edits it in Writ. The section is marked as started from an AI draft, which
 * is what the sign-off record uses to say so. Nothing is saved over text the writer has already written, unless they said yes to it
 * (`replaceText`).
 */
export async function saveSectionDraft(db: SupabaseClient, sectionId: string, text: string, replaceText = false) {
  const body = text.trim();
  if (!body) throw new WritError("The draft is empty.");
  if (body.length > 60000) throw new WritError("The draft is too long for one section.");
  const s = must(await db.from("piece_sections").select("*").eq("id", sectionId.trim()).maybeSingle(), "Section") as
    Pick<SectionRow, "id" | "piece_id" | "level" | "status" | "content" | "heading" | "ai_draft">;
  // A sub-heading's own heading is added when the piece is put together, and anything inside it is #### at most.
  if (s.level === 3 && /^#{1,3}\s/m.test(body)) throw new WritError("This section is a sub-heading (H3): its own heading is added separately, so use #### for anything inside it.");
  if (s.status === "written") throw new WritError("This section is already marked as written. Open it again with writ_mark_sections first (status writing), after the writer's yes.");
  if (s.status === "research") throw new WritError("This section isn't prepared yet. Prepare it in Writ (research, then talking points or a brief) first.");
  const piece = must(await db.from("pieces").select("recipe").eq("id", s.piece_id).maybeSingle(), "Piece") as Pick<PieceRow, "recipe">;
  if (piece.recipe?.writing?.ai_draft !== true) throw new WritError("AI drafts are switched off for this piece's recipe in Writ.");
  if (piece.recipe?.outline?.mode === "beats" && /^#{1,6}\s/m.test(body)) throw new WritError("A post has no headings. Remove the # lines.");
  if (/^#\s/m.test(body)) throw new WritError("Remove any # heading: the title is added separately.");
  if (!isOneSection((piece.recipe?.outline?.mode ?? "free") as OutlineMode) && /^##\s/m.test(body)) throw new WritError("Remove any ## headings: the section's own heading is added separately. Use ### and ####.");
  // The section text is replaced when it is empty, or when it is still exactly the last AI draft (the writer has not touched
  // it), so a revision made in chat lands in the editor. Anything the writer has changed is never overwritten.
  const untouched = Boolean(s.ai_draft?.trim()) && s.content.trim() === s.ai_draft!.trim();
  let replaced = !s.content.trim() || untouched || replaceText;
  // Replacing the text is conditional on it still being what was read, so text the writer types in Writ in the meantime is never lost.
  let r = replaced
    ? await db.from("piece_sections").update({ ai_draft: body, content: body }).eq("id", s.id).eq("content", s.content).select("id")
    : await db.from("piece_sections").update({ ai_draft: body }).eq("id", s.id).select("id");
  must(r, "Could not save the draft");
  if (replaceText && !r.data?.length) throw new WritError("The text changed in Writ while you were saving, so nothing was saved. Read the section again and ask the writer.");
  if (replaced && !r.data?.length) {
    replaced = false;
    r = await db.from("piece_sections").update({ ai_draft: body }).eq("id", s.id).select("id");
    must(r, "Could not save the draft");
  }
  if (!r.data?.length) throw new WritError("Could not save the draft: no access to this section.");
  return {
    saved: true,
    section: s.heading,
    became_section_text: replaced,
    note: replaced
      ? "Saved as the section's text and its AI draft. The writer reviews and edits it in Writ."
      : "The writer already has text here, so it was kept. Your draft is saved as the AI draft beside it. To put it in place of their text, ask them first, then save it again with replace_text true.",
  };
}
