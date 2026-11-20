// Image prompts step: tab availability, status and types.
// Kept pure and self-contained for tests and MCP compatibility.

import type { ImagePromptKind, ImagePromptVariant, ImagePromptsData } from "./types";

export type { ImagePromptKind, ImagePromptVariant, ImagePromptsData };

export const IMAGE_PROMPT_KINDS: readonly ImagePromptKind[] = ["literal", "metaphor", "graphic"] as const;

export const KIND_LABELS: Record<ImagePromptKind, string> = {
  literal: "Literal",
  metaphor: "Metaphor",
  graphic: "Graphic",
};

export interface ImagePromptsStepStatus {
  enabled: boolean;
  locked: boolean;
  readOnly: boolean;
}

/** Whether the Image prompts tab is enabled in this piece's recipe. */
export function isImagePromptsEnabled(recipe: { image_prompts?: { enabled?: boolean } } | null | undefined): boolean {
  return Boolean(recipe?.image_prompts?.enabled);
}

/** Whether the Image prompts step is locked (needs some section text first). */
export function isImagePromptsLocked(sections: { content?: string | null }[] | null | undefined): boolean {
  if (!sections || sections.length === 0) return true;
  return !sections.some((s) => (s.content ?? "").trim().length > 0);
}

/** Whether the Image prompts step is read-only (piece is signed off). */
export function isImagePromptsReadOnly(stage: string): boolean {
  return stage === "done";
}

/** Combined tab availability and state for the Image prompts step. */
export function imagePromptsStatus(
  recipe: { image_prompts?: { enabled?: boolean } } | null | undefined,
  stage: string,
  sections: { content?: string | null }[] | null | undefined,
): ImagePromptsStepStatus {
  return {
    enabled: isImagePromptsEnabled(recipe),
    locked: isImagePromptsLocked(sections),
    readOnly: isImagePromptsReadOnly(stage),
  };
}
