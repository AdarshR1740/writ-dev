// Helpers every writing task uses: the JSON schema shorthands, who may act on a piece or section, and the shape of a task.
// Moved out of ai/writing.ts without changes to what the tasks do.

import { requireRole } from "../../_shared/supabase.ts";
import { assertStillHeld } from "../../_shared/call-locks.ts";
import { type JsonSchema, recordUsage, runModel } from "../../_shared/llm.ts";
import { type TaskType } from "../../_shared/models.ts";
import { type Piece, type SectionRow, loadPiece, loadSection } from "../../_shared/context.ts";
import { type Prepared } from "../prepared.ts";
import { type AiBody } from "../../_shared/schemas.ts";

export const str = { type: "string" };
export const obj = (properties: Record<string, unknown>): JsonSchema => ({
  type: "object",
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
export const list = (items: unknown) => ({ type: "array", items });

/**
 * Added last to every prompt that receives the company's own rules, also when the company has its own version of the prompt:
 * what the company set wins over what is written into Writ. Mirrored in mcp-server/src/prompts.ts (COMPANY_RULES).
 */
export const COMPANY_RULES_NOTE = `THE COMPANY'S RULES COME FIRST
Where <core_voice>, <voice_memory>, <format_profile> or <visual_style> asks for something different from these instructions on wording, tone, structure, headings or format, follow the company, even where these instructions say "never" or "always". What the writer asks for or has planned for this piece comes before both.
Some things stay fixed, whatever the company's rules say:
- Facts, figures, names, quotes, dates and links come only from the research, the notes, the piece's own text and what the writer gives you, never from the company's voice, style or format documents or their examples. If a company rule asks for numbers, proof or examples that the material does not have, write without them.
- The task and its limits, including length limits, the heading levels and where headings are allowed, the output fields, and anything that must be copied exactly.`;

export async function pieceFor(userId: string, body: AiBody): Promise<Piece> {
  const piece = await loadPiece((body.piece_id ?? ""));
  await requireRole(userId, piece.company_id, "member");
  return piece;
}

export async function sectionFor(userId: string, body: AiBody): Promise<{ piece: Piece; section: SectionRow }> {
  const section = await loadSection((body.section_id ?? ""));
  const piece = await loadPiece(section.piece_id);
  await requireRole(userId, piece.company_id, "member");
  return { piece, section };
}

export function task<T>(
  name: string,
  taskType: TaskType,
  piece: Piece,
  userId: string,
  system: string,
  user: string,
  schema: JsonSchema,
  expectedOutputTokens: number,
  after: (data: T, cost: number | null, model: string, extra?: unknown) => Promise<unknown>,
  /** Runs first, when the task runs: may add to the model's input and hand something to `after`. */
  before?: () => Promise<{ userSuffix: string; extra: unknown }>,
): Prepared {
  return {
    companyId: piece.company_id,
    taskType,
    system,
    user,
    expectedOutputTokens,
    run: async () => {
      const pre = before ? await before() : null;
      const r = await runModel<T>(piece.company_id, {
        taskType, system, user: user + (pre?.userSuffix ?? ""), schema, schemaName: name, maxTokens: 16000,
      });
      await recordUsage(piece.company_id, userId, name, taskType, r, piece.id);
      // Someone may have taken the edit lock over while the model ran: then nothing is written, and the result goes back to the writer.
      await assertStillHeld(r.data);
      return after(r.data, r.costUsd, r.model, pre?.extra);
    },
  };
}
