// Image prompts: three tool-neutral variations (literal, metaphor, graphic).
// Moved out of ai/writing.ts without changes to what the tasks do.

import { UserError } from "../../_shared/cors.ts";
import { admin } from "../../_shared/supabase.ts";
import { contextFor, logEvent } from "../../_shared/context.ts";
import { type Prepared } from "../prepared.ts";
import { promptSet } from "../../_shared/prompt-overrides.ts";
import { type AiBody } from "../../_shared/schemas.ts";
import { COMPANY_RULES_NOTE, str, obj, list, pieceFor, task } from "./common.ts";

// Image prompts: 3 tool-neutral variations (literal, metaphor, graphic)
// ---------------------------------------------------------------------------

export const IMAGE_PROMPTS_SYSTEM = `ROLE
You write tool-neutral image prompts for an image generator from a piece's idea, caption and visual style. Name no product.

WHAT YOU RECEIVE
- <brief>, <reader_contract>: the piece's subject, topic, core question and expectations.
- <caption>: the section text written for the piece.
- <visual_style> (optional): rules for how images should look.

APPROACHES
The three variants differ only in approach:
- literal: a concrete object or scene showing the idea directly.
- metaphor: a simple object standing for the idea.
- graphic: an abstract or diagram-like composition of shapes and lines, no scene.
All three keep the same style block.

STYLE BLOCK
Take the style block from <visual_style>. If <visual_style> is missing or empty, use this default:
"Calm editorial look. Matte, soft even light, uncluttered, generous empty space. Cool off-white background or deep ink-blue background. One accent colour: blue. Everything else ink grey or white. No text, letters, numbers, logos or watermarks in the image. No glow, neon, shiny gradients, glossy 3D, robots, brains, circuit patterns or floating orbs. No faces."

RULES
- Write tool-neutral prompts for any image generator. Name no product.
- Every prompt includes the aspect ratio and says "leave empty space where text will be added later".
- Depict the idea. Add no claims, numbers or names the piece did not state. Never ask for text inside the image or for the Writ logo.
- "shows" is a short phrase of at most seven words, for example "shows the idea directly".

OUTPUT
- variants: a list of variants. Each variant has "kind" ("literal", "metaphor" or "graphic"), "shows" (at most 7 words) and "prompt" (the full image prompt including the style block and aspect ratio).`;

const imagePromptsSchema = obj({
  variants: list(obj({
    kind: { type: "string", enum: ["literal", "metaphor", "graphic"] },
    shows: str,
    prompt: str,
  })),
});

type ImageVariant = { kind: string; shows: string; prompt: string; edited?: boolean };

/**
 * Checks what the model returned and builds the list to save. Redoing one kind keeps the others as they were
 * (and the writer's own edits to them); a full run replaces all three.
 */
export function buildImageVariants(
  returned: { kind: "literal" | "metaphor" | "graphic"; shows: string; prompt: string }[],
  only: "literal" | "metaphor" | "graphic" | null,
  existing: { variants?: ImageVariant[] } | null,
): { kind: string; shows: string; prompt: string; edited: boolean }[] {
  const kinds = returned.map((v) => v.kind);
  if (only) {
    if (!existing?.variants?.length) throw new UserError("Generate all three image prompts first, then redo one.");
    if (!kinds.includes(only)) throw new UserError("The AI did not return that image prompt. Try again.");
  } else if (returned.length !== 3 || !(["literal", "metaphor", "graphic"] as const).every((k) => kinds.includes(k))) {
    throw new UserError("The AI did not return all three image prompts. Try again.");
  }

  let variants: { kind: string; shows: string; prompt: string; edited: boolean }[];
  if (only && existing?.variants?.length) {
    const replacement = returned.find((v) => v.kind === only) ?? returned[0];
    variants = existing.variants.map((v) => {
      if (v.kind === only && replacement) {
        return { kind: only, shows: replacement.shows.trim(), prompt: replacement.prompt.trim(), edited: false };
      }
      return { kind: v.kind, shows: v.shows, prompt: v.prompt, edited: Boolean(v.edited) };
    });
    if (!variants.some((v) => v.kind === only) && replacement) {
      variants.push({ kind: only, shows: replacement.shows.trim(), prompt: replacement.prompt.trim(), edited: false });
    }
  } else {
    variants = returned.map((v) => ({
      kind: v.kind,
      shows: v.shows.trim(),
      prompt: v.prompt.trim(),
      edited: false,
    }));
  }
  return variants;
}

export async function prepareImagePrompts(userId: string, body: AiBody): Promise<Prepared> {
  const piece = await pieceFor(userId, body);
  if (piece.stage === "done") throw new UserError("This piece is signed off. Revise it to change image prompts.");
  const { data: secs } = await admin.from("piece_sections").select("content").eq("piece_id", piece.id).order("position");
  const caption = (secs ?? []).map((s) => (s.content ?? "").trim()).filter(Boolean).join("\n\n");
  if (!caption) throw new UserError("Write the caption first.");

  const format = body.format === "1:1" ? "1:1" : "4:5";
  const only = body.only === "literal" || body.only === "metaphor" || body.only === "graphic" ? body.only : null;

  const context = await contextFor(piece, ["brief", "contract", "visual_style"]);
  const user = `${context}\n\n<caption>\n${caption}\n</caption>\n\nAspect ratio: ${format}${only ? `\n\nGenerate ONLY the "${only}" variant (exactly 1 variant in the list).` : "\n\nGenerate exactly 3 variants: literal, metaphor and graphic in that order."}`;
  const system = (await promptSet(piece.company_id))("image_prompts", IMAGE_PROMPTS_SYSTEM) + `\n\n${COMPANY_RULES_NOTE}`;

  return task<{ variants: { kind: "literal" | "metaphor" | "graphic"; shows: string; prompt: string }[] }>(
    "image_prompts", "write", piece, userId, system, user, imagePromptsSchema, 3000,
    async (data, cost, model) => {
      const { data: existingPiece } = await admin.from("pieces").select("image_prompts").eq("id", piece.id).single();
      const existing = existingPiece?.image_prompts as { format?: string; variants?: { kind: string; shows: string; prompt: string; edited?: boolean }[] } | null;

      const variants = buildImageVariants(data.variants, only, existing);

      const saved = {
        format: only && existing?.format ? existing.format : format,
        variants,
        generated_at: new Date().toISOString(),
        model,
        cost_usd: cost ?? 0,
      };

      const { error } = await admin.from("pieces").update({ image_prompts: saved }).eq("id", piece.id);
      if (error) throw error;
      await logEvent(piece, userId, "image_prompts_generated", { format, only });
      return { ...saved, cost_usd: cost, model };
    },
  );
}
