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
