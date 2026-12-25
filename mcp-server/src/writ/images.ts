import type { SupabaseClient } from "@supabase/supabase-js";
import { WritError, must } from "./core.js";
import { findPiece } from "./read.js";
import { words } from "./setup.js";

// ---------------------------------------------------------------------------------------------------------------------
// Image prompts: an optional step after writing and before sign-off. Claude writes three tool-neutral prompts for an image
// generator; the writer reviews, edits and copies them in Writ. They are saved through Writ's save_image_prompts, which
// checks membership, refuses a signed-off piece, validates the list and keeps the "edited by the writer" flag honest.
// ---------------------------------------------------------------------------------------------------------------------

export const IMAGE_KINDS = ["literal", "metaphor", "graphic"] as const;
export type ImageKind = (typeof IMAGE_KINDS)[number];
export const IMAGE_FORMATS = ["4:5", "1:1"] as const;

export type SavedImagePrompts = {
  format?: string;
  variants?: { kind: string; shows: string; prompt: string; edited?: boolean }[];
  generated_at?: string;
  model?: string;
};

/** Used when the company has not written its Visual style document. Same text as Writ's own image prompt task. */
export const DEFAULT_VISUAL_STYLE = "Calm editorial look. Matte, soft even light, uncluttered, generous empty space. Cool off-white background or deep ink-blue background. One accent colour: blue. Everything else ink grey or white. No text, letters, numbers, logos or watermarks in the image. No glow, neon, shiny gradients, glossy 3D, robots, brains, circuit patterns or floating orbs. No faces.";

/** The caption: the text of the piece's sections, in order. */
async function captionOf(db: SupabaseClient, pieceId: string): Promise<string> {
  const rows = must(await db.from("piece_sections").select("content").eq("piece_id", pieceId).order("position"), "Could not read the caption") as { content: string | null }[];
  return rows.map((r) => (r.content ?? "").trim()).filter(Boolean).join("\n\n");
}

async function savedImagePrompts(db: SupabaseClient, pieceId: string): Promise<SavedImagePrompts | null> {
  const r = await db.from("pieces").select("image_prompts").eq("id", pieceId).maybeSingle();
  if (r.error) throw new WritError(`Could not read the image prompts: ${r.error.message}. Has the image prompts migration been applied to this Writ database?`);
  return ((r.data as { image_prompts?: SavedImagePrompts | null } | null)?.image_prompts) ?? null;
}

/** Everything needed to write a piece's image prompts: the caption, the idea, the visual style and what is already saved. */
export async function getImagePromptInput(db: SupabaseClient, ref: string) {
  const piece = await findPiece(db, ref);
  const [caption, contract, doc, saved] = await Promise.all([
    captionOf(db, piece.id),
    db.from("piece_contracts").select("core_question, expectations").eq("piece_id", piece.id).maybeSingle(),
    db.from("context_documents").select("content").eq("company_id", piece.company_id).eq("kind", "visual_style").is("format_id", null).maybeSingle(),
    savedImagePrompts(db, piece.id),
  ]);
  const style = ((doc.data as { content?: string } | null)?.content ?? "").trim();
  const enabled = piece.recipe?.image_prompts?.enabled === true;
  return {
    piece: piece.code,
    title: piece.title,
    stage: piece.stage,
    image_prompts_enabled: enabled,
    signed_off: piece.stage === "done",
    caption,
    caption_words: words(caption),
    brief: { topic: piece.topic, primary_keyword: piece.primary_keyword, goal: piece.goal, audience: piece.audience_notes },
    reader_contract: contract.data ?? null,
    visual_style: style,
    visual_style_source: style ? "The company's Visual style document" : "None written: use default_visual_style",
    default_visual_style: DEFAULT_VISUAL_STYLE,
    formats: [...IMAGE_FORMATS],
    saved: saved?.variants?.length ? { format: saved.format ?? "4:5", variants: saved.variants, generated_at: saved.generated_at ?? null, written_by: saved.model ?? null } : null,
    problem: !enabled ? "The Image prompts step is switched off for this piece's format. The writer switches it on in the format's workflow in Writ." : !caption ? "The caption is empty: it must be written first." : piece.stage === "done" ? "The piece is signed off, so its image prompts can no longer change." : null,
  };
}

/**
 * Saves the image prompts Claude wrote, as AI-written. All three kinds are needed the first time. Later, one or two kinds can
 * be sent to redo them; the others are kept as they are.
 */
export async function saveImagePrompts(db: SupabaseClient, ref: string, a: { format?: string; variants: { kind: string; shows: string; prompt: string }[] }) {
  const piece = await findPiece(db, ref);
  if (piece.recipe?.image_prompts?.enabled !== true) throw new WritError("The Image prompts step is switched off for this piece's format. The writer switches it on in the format's workflow in Writ.");
  if (piece.stage === "done") throw new WritError("This piece is signed off, so its image prompts can no longer change. Start a new version with writ_revise_piece first.");
  if (a.format !== undefined && !(IMAGE_FORMATS as readonly string[]).includes(a.format)) throw new WritError(`format must be one of ${IMAGE_FORMATS.join(", ")}.`);
  if (!a.variants.length || a.variants.length > 3) throw new WritError("Send 1 to 3 variants.");
  const seen = new Set<string>();
  const sent = a.variants.map((v) => {
    if (!(IMAGE_KINDS as readonly string[]).includes(v.kind)) throw new WritError(`kind must be one of ${IMAGE_KINDS.join(", ")}.`);
    if (seen.has(v.kind)) throw new WritError(`Each kind can appear only once (${v.kind} is repeated).`);
    seen.add(v.kind);
    const prompt = v.prompt.trim();
    const shows = v.shows.trim();
    if (!prompt) throw new WritError(`The ${v.kind} prompt is empty.`);
    if (prompt.length > 4000) throw new WritError(`The ${v.kind} prompt is too long (4000 characters at most).`);
    if (shows.length > 300) throw new WritError(`The "shows" text of ${v.kind} is too long: use a phrase of at most seven words.`);
    return { kind: v.kind, shows, prompt };
  });
  if (!(await captionOf(db, piece.id))) throw new WritError("The caption is empty: it must be written first.");
  const existing = await savedImagePrompts(db, piece.id);
  const old = existing?.variants ?? [];
  let merged = sent as { kind: string; shows: string; prompt: string }[];
  if (sent.length < 3) {
    if (!old.length) throw new WritError("Nothing is saved yet: send all three kinds (literal, metaphor and graphic) the first time.");
    merged = IMAGE_KINDS.flatMap((k) => {
      const next = sent.find((v) => v.kind === k) ?? old.find((v) => v.kind === k);
      return next ? [{ kind: k, shows: next.shows, prompt: next.prompt }] : [];
    });
  }
  const r = await db.rpc("save_image_prompts", { p_piece: piece.id, p_variants: merged, p_format: a.format ?? null, p_by_ai: true });
  if (r.error) {
    if (/function .*save_image_prompts|could not find the function/i.test(r.error.message)) {
      throw new WritError("Writ's database does not have the latest image prompts function yet. Apply the migration 20261207000000_image_prompts_by_ai.sql first.");
    }
    throw new WritError(`Could not save the image prompts: ${r.error.message}`);
  }
  const saved = r.data as SavedImagePrompts;
  return {
    saved: true,
    piece: piece.code,
    format: saved.format,
    kinds: (saved.variants ?? []).map((v) => v.kind),
    replaced_all: sent.length === 3,
    note: "Saved as AI-written. The writer reviews, edits and copies the prompts on the Image prompts step in Writ.",
  };
}
