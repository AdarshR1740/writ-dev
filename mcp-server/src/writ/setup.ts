import type { SupabaseClient } from "@supabase/supabase-js";
import { FORMAT_PRESETS } from "../format-presets.js";
import { WritError, must } from "./core.js";

// ---------------------------------------------------------------------------------------------------------------------
// Starting a piece and setting its scope (the "contract" stage). Pieces are created and confirmed through Writ's own
// functions (create_piece, confirm_contract), which check membership, write the editorial record and move the stage.
// Clients cannot insert pieces directly, and must not write the stage themselves.
// ---------------------------------------------------------------------------------------------------------------------

/** The parts of a workflow recipe that the chat flow needs to know about. */
export type Recipe = {
  brief?: Record<string, boolean>;
  contract?: { mode?: string };
  research?: { web_search?: boolean; cards?: boolean; library?: boolean; max_searches?: number; review?: boolean; serp?: boolean };
  outline?: { mode?: string; template?: string[] };
  sections?: { timing?: string; research?: boolean };
  writing?: { ai_draft?: boolean };
  image_prompts?: { enabled?: boolean };
  checks?: { grammar?: boolean; fact?: boolean; prose?: boolean; contract?: boolean; seo?: boolean; geo?: boolean };
};

/**
 * What a format's recipe means for the conversation. Every step is offered for every format; this says how heavy each is
 * and what the format has already settled (a fixed outline's sections exist before anything is written).
 */
export function workflowOf(recipe: Recipe | null | undefined) {
  const r = recipe ?? {};
  const askFor = Object.entries(r.brief ?? {}).filter(([, on]) => on).map(([k]) => k);
  return {
    scope: r.contract?.mode ?? "full",
    research: { web_search: r.research?.web_search ?? true, cards: r.research?.cards ?? !recipe, library: r.research?.library ?? !recipe, review: r.research?.review ?? true, serp: r.research?.serp === true, max_searches: r.research?.max_searches ?? 6 },
    outline: r.outline?.mode ?? "free",
    section_research: r.sections?.research === true,
    checks: {
      grammar: r.checks?.grammar === true, fact: r.checks?.fact === true,
      // A workflow saved before this check existed has no switch for it, which counts as on (as in the web app).
      prose: r.checks?.prose !== false,
      contract: r.checks?.contract === true && r.contract?.mode !== "off", seo: r.checks?.seo === true, geo: r.checks?.geo === true,
      customer_approval: (r.checks as { customer_approval?: boolean } | undefined)?.customer_approval === true,
    },
    ...(r.outline?.mode === "fixed" && r.outline.template?.length ? { fixed_sections: r.outline.template } : {}),
    ...(r.outline?.mode === "beats" ? { beat_names: r.outline.template ?? [] } : {}),
    brief_asks_for: askFor,
    ai_drafts: r.writing?.ai_draft !== false,
    image_prompts: r.image_prompts?.enabled === true,
  };
}

/** The company-level documents Writ writes every piece against (the "house file"). A format's style profile is a document of its own. */
export const HOUSE_KINDS = ["icp", "core_voice", "positioning", "strategy_notes", "visual_style"] as const;
export type HouseKind = (typeof HOUSE_KINDS)[number];
/** The first three are needed for good drafts; strategy notes and the visual style are optional (as in the web app). */
export const REQUIRED_HOUSE_KINDS: HouseKind[] = ["icp", "core_voice", "positioning"];

export const words = (t: string) => (t.trim() ? t.trim().split(/\s+/).length : 0);

/**
 * Where the writer stands: the companies they belong to, each with its formats, how much of the house file is filled,
 * and how many pieces it has. With no companies, the writer is new and needs to create one.
 */
export async function getSetup(db: SupabaseClient) {
  const companies = must(await db.from("companies").select("id, name").order("name"), "Could not read your companies") as { id: string; name: string }[];
  const formats = must(await db.from("formats").select("id, company_id, name, description, template_key, recipe").order("name"), "Could not read the formats") as
    { id: string; company_id: string; name: string; description: string; template_key?: string | null; recipe?: Recipe | null }[];
  const docs = must(await db.from("context_documents").select("company_id, kind, format_id, content"), "Could not read the company documents") as
    { company_id: string; kind: string; format_id: string | null; content: string }[];
  const pieces = must(await db.from("pieces").select("company_id"), "Could not count the pieces") as { company_id: string }[];
  return companies.map((c) => {
    const mine = docs.filter((d) => d.company_id === c.id);
    const house = Object.fromEntries(HOUSE_KINDS.map((k) => {
      const d = mine.find((x) => x.kind === k && !x.format_id);
      return [k, { exists: Boolean(d), filled: Boolean(d?.content.trim()), words: words(d?.content ?? "") }];
    }));
    return {
      company: c.name,
      company_id: c.id,
      house_file: house,
      house_file_ready: REQUIRED_HOUSE_KINDS.every((k) => house[k].filled),
      pieces: pieces.filter((p) => p.company_id === c.id).length,
      formats: formats.filter((f) => f.company_id === c.id).map((f) => ({
        id: f.id, name: f.name, description: f.description, template_key: f.template_key ?? null,
        style_profile_filled: Boolean(mine.find((d) => d.format_id === f.id)?.content.trim()),
        workflow: workflowOf(f.recipe),
      })),
    };
  });
}

type Setup = Awaited<ReturnType<typeof getSetup>>;

/** The company a request is about: the one named (by name or id), or the only one the writer has. */
export function pickCompany(setup: Setup, want?: string) {
  if (!setup.length) throw new WritError("You are not a member of any company in Writ yet. Create one first.");
  const w = want?.trim().toLowerCase();
  const fits = w ? setup.filter((c) => c.company_id === w || c.company.toLowerCase() === w) : setup;
  if (fits.length === 1) return fits[0];
  // Two companies can have the same name. Only the id tells them apart, so it is shown for those.
  const twice = (c: Setup[number]) => setup.some((x) => x !== c && x.company.toLowerCase() === c.company.toLowerCase());
  throw new WritError(`Say which company this is for: ${(fits.length ? fits : setup).map((c) => (twice(c) ? `${c.company} (id ${c.company_id}, ${c.pieces} pieces)` : c.company)).join(", ")}.`);
}

/** One of the company's formats, by name or id. */
export function pickFormat(co: Setup[number], want: string) {
  const f = want.trim().toLowerCase();
  if (!f) throw new WritError("The format is blank. Name one, or leave it out to use the default workflow.");
  const hits = co.formats.filter((x) => x.id === f || x.name.toLowerCase() === f);
  if (!hits.length) throw new WritError(`That format does not exist for ${co.company}. Formats: ${co.formats.map((x) => x.name).join(", ") || "none"}.`);
  if (hits.length > 1) throw new WritError(`More than one format is called "${want.trim()}" for ${co.company}. Use the id from writ_get_setup.`);
  return hits[0];
}

/** Creates the writer's company through Writ's create_company (they become its owner, and its empty house-file documents are made; only a client owner, or an owner or editor of a company, may add one). */
export async function createCompany(db: SupabaseClient, name: string) {
  const n = name.trim();
  if (n.length < 2 || n.length > 120) throw new WritError("The company name must be 2 to 120 characters.");
  const existing = await getSetup(db);
  if (existing.some((c) => c.company.toLowerCase() === n.toLowerCase())) throw new WritError(`You already have a company called "${n}".`);
  const r = await db.rpc("create_company", { company_name: n });
  if (r.error) throw new WritError(`Could not create the company: ${r.error.message}`);
  return { created: true, company: n, company_id: String(r.data), next: "Fill in the house file: ICP, core voice and positioning." };
}

/**
 * Switches on the standard formats for a company: every template Writ offers (or just the named ones), each with its
 * workflow recipe. Formats the company already has (same template or same name) are left alone. A new format's style
 * profile starts empty: it is saved with saveContextDocument.
 */
export async function addFormats(db: SupabaseClient, a: { company?: string; templates?: string[] }) {
  const co = pickCompany(await getSetup(db), a.company);
  let chosen = FORMAT_PRESETS;
  if (a.templates?.length) {
    const want = new Set(a.templates.map((t) => t.trim().toLowerCase()));
    chosen = FORMAT_PRESETS.filter((p) => want.has(p.key) || want.has(p.name.toLowerCase()));
    const found = new Set(chosen.flatMap((p) => [p.key, p.name.toLowerCase()]));
    const unknown = [...want].filter((w) => !found.has(w));
    if (unknown.length) throw new WritError(`Unknown formats: ${unknown.join(", ")}. Available: ${FORMAT_PRESETS.map((p) => p.key).join(", ")}.`);
  }
  const have = (p: { key: string; name: string }) =>
    co.formats.some((f) => f.template_key === p.key || f.name.toLowerCase() === p.name.toLowerCase());
  const toAdd = chosen.filter((p) => !have(p));
  const skipped = chosen.filter(have).map((p) => p.name);
  if (toAdd.length) {
    const rows = toAdd.map((p) => ({ company_id: co.company_id, name: p.name, description: p.description, template_key: p.key, recipe: p.recipe }));
    const r = await db.from("formats").insert(rows).select("id");
    // Only editors may add formats. A member's insert is refused by row-level security (code 42501).
    if (r.error && (r.error.code === "42501" || /row-level security/i.test(r.error.message))) {
      throw new WritError("Only an editor can add formats. Ask an editor of this company to do it.");
    }
    if (r.error) throw new WritError(`Could not add the formats: ${r.error.message}`);
  }
  return {
    company: co.company, added: toAdd.map((p) => p.name), already_there: skipped,
    note: toAdd.length ? "Each new format's style profile is empty until one is saved (writ_save_context_document, kind format_profile). Pieces work without one." : "Nothing to add: the company already has these formats.",
  };
}

/** The company's house-file documents with their text, so they can be shown, improved or replaced, and which style profiles there are. */
export async function getContextDocuments(db: SupabaseClient, company?: string, format?: string) {
  const co = pickCompany(await getSetup(db), company);
  const wanted = format === undefined ? null : pickFormat(co, format);
  const profiles = must(await db.from("context_documents").select("format_id, content").eq("company_id", co.company_id).eq("kind", "format_profile"), "Could not read the style profiles") as { format_id: string; content: string }[];
  const rows = must(await db.from("context_documents").select("kind, content, version, updated_at").eq("company_id", co.company_id).is("format_id", null), "Could not read the documents") as
    { kind: string; content: string; version: number; updated_at: string }[];
  return {
    company: co.company,
    documents: HOUSE_KINDS.map((k) => {
      const d = rows.find((r) => r.kind === k);
      return { kind: k, exists: Boolean(d), filled: Boolean(d?.content.trim()), words: words(d?.content ?? ""), version: d?.version ?? null, content: d?.content ?? "" };
    }),
    // The text only of the one that was asked for: a company can have many formats.
    format_profiles: co.formats.map((f) => {
      const text = profiles.find((d) => d.format_id === f.id)?.content ?? "";
      return { name: f.name, id: f.id, filled: Boolean(text.trim()), words: words(text), ...(wanted?.id === f.id ? { content: text } : {}) };
    }),
  };
}

/**
 * Saves one house-file document as Markdown. The rows are made when the company is created, so this only updates one.
 * It never replaces text that is already there unless told to: the writer decides that.
 */
export async function saveContextDocument(db: SupabaseClient, a: { kind: string; content: string; company?: string; replace?: boolean; format?: string }) {
  const profile = a.kind === "format_profile";
  if (!profile && !(HOUSE_KINDS as readonly string[]).includes(a.kind)) throw new WritError(`kind must be one of ${[...HOUSE_KINDS, "format_profile"].join(", ")}.`);
  if (profile && !a.format?.trim()) throw new WritError("Name the format this style profile is for.");
  if (!profile && a.format !== undefined) throw new WritError("format is only for kind format_profile. Nothing was saved.");
  const text = a.content.trim();
  if (!text) throw new WritError("The document is empty.");
  if (text.length > 60000) throw new WritError("The document is too long (60,000 characters at most).");
  const co = pickCompany(await getSetup(db), a.company);
  const format = profile ? pickFormat(co, a.format!) : null;
  const doc = db.from("context_documents").select("id, content, version").eq("company_id", co.company_id).eq("kind", a.kind);
  const row = must(await (format ? doc.eq("format_id", format.id) : doc.is("format_id", null)).maybeSingle(),
    format ? `The style profile of ${format.name}` : `The ${a.kind} document of ${co.company}`) as { id: string; content: string; version: number };
  if (row.content.trim() && !a.replace) {
    throw new WritError(`This document already has ${words(row.content)} words. Show the writer what is there and ask whether to replace it; only then save with replace set to true.`);
  }
  // The web app lets AI propose changes to a document for the writer to review. Saving here raises the document's version,
  // which would make such a proposal impossible to accept, so leave the document alone while one is waiting.
  const pending = await db.from("document_proposals").select("id").eq("document_id", row.id).eq("status", "pending");
  if (pending.error) throw new WritError(`Could not check for changes waiting for review: ${pending.error.message}`);
  if (pending.data?.length) throw new WritError("This document has changes waiting for the writer's review in Writ. Ask them to accept or reject those in Writ first, then try again.");
  const who = await db.auth.getUser();
  const patch: Record<string, unknown> = { content: text };
  if (who.data.user?.id) patch.updated_by = who.data.user.id;
  // Keyed on the version that was read, so an edit made in between is never overwritten.
  const r = await db.from("context_documents").update(patch).eq("id", row.id).eq("version", row.version).select("id");
  must(r, "Could not save the document");
  if (!r.data?.length) throw new WritError("The document changed while you were working on it, or you no longer have access. Read it again with writ_get_context_documents and check with the writer before saving.");
  return { saved: true, company: co.company, kind: a.kind, ...(format ? { format: format.name } : {}), words: words(text), replaced: Boolean(row.content.trim()) };
}
