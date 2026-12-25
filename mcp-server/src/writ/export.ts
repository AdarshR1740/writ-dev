import type { SupabaseClient } from "@supabase/supabase-js";
import { bodyHtml, fileName, markdown, type ExportPiece, type ExportSource } from "../export-text.js";
import { WritError, must, type PieceRow } from "./core.js";
import { findPiece, mustBeSignedOff, sectionRows } from "./read.js";

// ---------------------------------------------------------------------------------------------------------------------
// Export (docs/specs/mcp-export.md): the finished text as Markdown or HTML, or a WordPress draft. The text comes from the
// same rules as the web app's export (export-text.ts is generated from it).
// ---------------------------------------------------------------------------------------------------------------------

export type ExportOptions = { sources?: boolean; disclosure?: boolean };

/** A signed-off piece, ready to be written out, with what the writer can add to it. */
async function finished(db: SupabaseClient, ref: string, opts: ExportOptions) {
  const piece = await findPiece(db, ref);
  await mustBeSignedOff(db, piece, `Only a signed-off piece can be exported (this piece is at ${piece.stage}). Finish it first: writ_get_sign_off says what is missing.`);
  const [more, company, items, rows, target] = await Promise.all([
    db.from("pieces").select("seo_geo_final").eq("id", piece.id).maybeSingle(),
    db.from("companies").select("disclosure_line").eq("id", piece.company_id).maybeSingle(),
    db.from("research_items").select("sources(title, url, published)").eq("piece_id", piece.id).eq("status", "approved").not("source_id", "is", null).order("created_at").order("id"),
    sectionRows(db, piece.id, "heading, content"),
    db.from("publishing_targets").select("site_url").eq("company_id", piece.company_id).eq("kind", "wordpress").maybeSingle(),
  ]);
  const meta = (must(more, "Could not read the piece") as { seo_geo_final: { meta_title?: string; meta_description?: string } | null }).seo_geo_final;
  const line = (must(company, "Could not read the company") as { disclosure_line: string | null }).disclosure_line?.trim() ?? "";
  const sections = must(rows as { data: unknown; error: { message: string } | null }, "Could not read the sections") as unknown as { heading: string; content: string; level?: number }[];
  if (target.error) throw new WritError(`Could not read the WordPress connection: ${target.error.message}`);
  // One entry for each source, as in the web app: a section's copy of an item has the same source.
  const sources = new Map<string, ExportSource>();
  for (const row of must(items, "Could not read the sources") as unknown as { sources: ExportSource | ExportSource[] | null }[]) {
    const s = Array.isArray(row.sources) ? row.sources[0] : row.sources;
    const key = s?.url ?? s?.title;
    if (s && key && !sources.has(key)) sources.set(key, s);
  }
  const doc: ExportPiece = {
    title: piece.title, sections,
    sources: opts.sources ? [...sources.values()] : undefined,
    disclosure: opts.disclosure ? line : null,
    metaTitle: meta?.meta_title || null, metaDescription: meta?.meta_description || null,
  };
  return { piece, doc, sourceCount: sources.size, line, site: (target.data as { site_url: string } | null)?.site_url ?? null };
}

/** When this piece was last sent to WordPress, null when it never was, or "unknown" when Writ could not tell. */
async function lastSent(db: SupabaseClient, piece: Pick<PieceRow, "id">, site: string) {
  const r = await db.from("piece_events").select("created_at, detail").eq("piece_id", piece.id).eq("action", "exported").eq("detail->>kind", "wordpress").order("created_at", { ascending: false }).limit(1);
  if (r.error) return "unknown";
  const e = (r.data ?? [])[0] as { created_at: string; detail: { edit_url?: unknown } } | undefined;
  // Members can add details to a history entry, so an address counts only when it is on the connected site.
  const url = e?.detail.edit_url;
  return e ? { at: e.created_at, edit_url: typeof url === "string" && url.startsWith(`${site}/wp-admin/`) ? url : null } : null;
}

/** The finished piece as text. The export goes in the piece's history. "details" gives everything but the text, and is no export. */
export async function exportPiece(db: SupabaseClient, ref: string, format: "markdown" | "html" | "details", opts: ExportOptions = {}) {
  const { piece, doc, sourceCount, line, site } = await finished(db, ref, opts);
  const [sent, recorded] = await Promise.all([
    site ? lastSent(db, piece, site) : null,
    format === "details" ? { error: null } : db.rpc("record_export", { target_piece: piece.id, export_kind: format }),
  ]);
  return {
    code: piece.code, title: piece.title, format, ...(format === "details" ? {} : { file_name: fileName(piece.title, format === "html" ? "html" : "md") }),
    meta_title: doc.metaTitle ?? null, meta_description: doc.metaDescription ?? null,
    // Only what the writer can still add or choose.
    ...(opts.sources || !sourceCount ? {} : { can_add_sources: sourceCount }),
    ...(opts.disclosure || !line ? {} : { can_add_disclosure: line }),
    wordpress: site ? { site, sent_before: sent } : null,
    ...(recorded.error ? { warning: `The text is complete, but the export could not be saved in the piece's history: ${recorded.error.message}` } : {}),
    ...(format === "details" ? {} : { text: format === "html" ? bodyHtml(doc) : markdown(doc) }),
  };
}

/** Why sending failed. Writ's own answer says it. With no such answer, the draft may have been made before the answer was lost. */
async function whyNotSent(error: unknown): Promise<string> {
  const context = (error as { context?: unknown }).context;
  const body = context instanceof Response ? await context.json().catch(() => null) as { error?: string } | null : null;
  if (body?.error) return /may be there already/.test(body.error) ? body.error : `Not sent to WordPress: ${body.error}`;
  return "Writ got no answer about the WordPress draft, so it may or may not be there. Ask the writer to look in WordPress before you try again.";
}

/** Sends the finished piece to the company's WordPress site as a draft. `site` is the one that the writer agreed to. */
export async function sendToWordpress(db: SupabaseClient, ref: string, site: string, opts: ExportOptions = {}) {
  const { piece, doc, site: connected } = await finished(db, ref, opts);
  if (!connected) throw new WritError("No WordPress site is connected. An editor connects it in Writ, under Team & settings. Nothing was sent.");
  const same = (x: string) => x.trim().replace(/\/+$/, "").toLowerCase();
  if (same(site) !== same(connected)) throw new WritError(`The connected site is ${connected}, not ${site}. Nothing was sent. Tell the writer and ask again.`);
  const r = await db.functions.invoke("publish", { body: { action: "wordpress_draft", piece_id: piece.id, site_url: connected, title: doc.metaTitle || piece.title, html: bodyHtml(doc), excerpt: doc.metaDescription ?? "" } });
  if (r.error) throw new WritError(await whyNotSent(r.error));
  const answer = r.data as { edit_url: string; warnings?: { message: string }[] };
  return {
    sent: true, code: piece.code, site: connected, edit_url: answer.edit_url,
    note: "It is a draft. The writer opens it in WordPress to check and publish it.",
    ...(answer.warnings?.length ? { warnings: answer.warnings.map((w) => w.message) } : {}),
  };
}
