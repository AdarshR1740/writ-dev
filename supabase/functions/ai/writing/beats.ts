// The beats of a post: what goes where, in order. Spec: docs/specs/post-beats.md.

import { UserError } from "../../_shared/cors.ts";
import { type OutlineRowDb, sectionTexts, contextFor, requireStep, setting, logEvent } from "../../_shared/context.ts";
import { type Prepared } from "../prepared.ts";
import { promptSet } from "../../_shared/prompt-overrides.ts";
import { type Beat, cleanBeats } from "../../_shared/outline.ts";
import { type AiBody } from "../../_shared/schemas.ts";
import { COMPANY_RULES_NOTE, str, obj, list, pieceFor, task } from "./common.ts";

export const BEATS_SYSTEM = `ROLE
You plan the order of one short post before it is written. You do not write the post.

WHAT YOU RECEIVE
- <brief>, <reader_contract>: the subject, the one point the post must land, and what it owes the reader.
- <approved_research>: numbered facts the post may use. It can be empty.
- <core_voice>, <format_profile>, <voice_memory> (sometimes): how the company writes and how its posts usually run.
- <beats>: the plan so far. A beat has a name and a line that says what goes there. A line can be empty.

STEPS
1. Find the one point. Everything in the post serves it.
2. Choose 3 to 6 beats in reading order, and never more than 8. Start from the names in <beats> and keep the lines the writer has filled in, unless the scope or the research contradicts them. Add, drop or rename a beat only when the post needs it.
3. For each beat write one line, at most 300 characters, saying what goes there for THIS post. Name the real subject, and the research number [n] it draws on, if any.

RULES
- Use only facts from the brief, the contract and the approved research. Never invent a figure, customer, quote or story. Where the post needs something only the writer knows, say what to add, for example "your own example of a late order".
- Cover every point of the contract somewhere in the beats.
- Describe the content. Do not write the post's sentences.
- A name is one to three words, such as Hook, Turn, Proof or Close.

OUTPUT
- beats: the list in order. Each has "name" and "line".`;

const beatsSchema = obj({ beats: list(obj({ name: str, line: str })) });

export async function prepareBeats(userId: string, body: AiBody): Promise<Prepared> {
  const piece = await pieceFor(userId, body);
  requireStep(piece, setting<string>(piece, "outline.mode") === "beats", "Beats");
  if (piece.stage !== "outline") throw new UserError("Beats are planned while the outline is open.");
  const { data: secs } = await sectionTexts<OutlineRowDb>(piece.id, "position, structure");
  const now = (Array.isArray(secs?.[0]?.structure) ? secs[0].structure : []) as Beat[];
  const context = await contextFor(piece, ["brief", "contract", "piece_items", "core_voice", "format_profile", "voice_memory"]);
  const user = `${context}\n\n<beats>\n${now.map((b, i) => `${i + 1}. ${b.name || "(no name)"}: ${b.note || "(empty)"}`).join("\n") || "(none yet)"}\n</beats>`;
  const system = `${(await promptSet(piece.company_id))("beats", BEATS_SYSTEM)}\n\n${COMPANY_RULES_NOTE}`;
  return task<{ beats: { name: string; line: string }[] }>("beats_suggest", "reason", piece, userId, system, user, beatsSchema, 1000,
    async (data, cost, model) => {
      const beats = cleanBeats(data.beats);
      await logEvent(piece, userId, "beats_suggested", { beats: beats.length });
      return { beats, cost_usd: cost, model };
    });
}
